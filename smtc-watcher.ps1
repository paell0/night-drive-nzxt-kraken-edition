# Persistent Windows SMTC (System Media Transport Controls) watcher for Spotify
# Outputs one UTF-8 JSON line per state change (or heartbeat) to stdout.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'

Add-Type -AssemblyName System.Runtime.WindowsRuntime

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class IdleHelper {
    [StructLayout(LayoutKind.Sequential)]
    struct LASTINPUTINFO {
        public uint cbSize;
        public uint dwTime;
    }
    [DllImport("user32.dll")]
    static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

    public static int GetIdleSeconds() {
        LASTINPUTINFO lii = new LASTINPUTINFO();
        lii.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
        if (!GetLastInputInfo(ref lii)) return 0;
        uint tick = unchecked((uint)Environment.TickCount);
        uint elapsedMs = unchecked(tick - lii.dwTime);
        return (int)(elapsedMs / 1000);
    }
}
"@ -ErrorAction SilentlyContinue | Out-Null

function Get-SystemActivity {
    $idleSec = 0
    try { $idleSec = [IdleHelper]::GetIdleSeconds() } catch {}
    $locked = $false
    try { $locked = $null -ne (Get-Process -Name "LogonUI" -ErrorAction SilentlyContinue | Select-Object -First 1) } catch {}
    return @{ idleSec = $idleSec; isLocked = $locked }
}

$opName = "IAsyncOperation" + [char]96 + "1"
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq "AsTask" -and
    $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq $opName
})[0]

Function Await($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    return $netTask.Result
}

[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null

$asStreamMethod = [System.IO.WindowsRuntimeStreamExtensions].GetMethod(
    "AsStream",
    [type[]]@([Windows.Storage.Streams.IRandomAccessStream])
)

$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])

$lastKey = ""
$lastThumbKey = ""
$lastAfkState = ""
$tickCount = 0

function Detect-ImageContentType([byte[]]$bytes) {
    if ($bytes.Length -ge 4 -and $bytes[0] -eq 137 -and $bytes[1] -eq 80 -and $bytes[2] -eq 78 -and $bytes[3] -eq 71) {
        return "image/png"
    }
    if ($bytes.Length -ge 3 -and $bytes[0] -eq 255 -and $bytes[1] -eq 216 -and $bytes[2] -eq 255) {
        return "image/jpeg"
    }
    if ($bytes.Length -ge 12 -and $bytes[0] -eq 82 -and $bytes[1] -eq 73 -and $bytes[2] -eq 70 -and $bytes[3] -eq 70) {
        return "image/webp"
    }
    return "image/jpeg"
}

function Read-ThumbnailBase64($thumbRef) {
    if ($null -eq $thumbRef) { return $null }
    try {
        $winrtStream = Await ($thumbRef.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
        if ($null -eq $winrtStream) { return $null }
        $netStream = $asStreamMethod.Invoke($null, @($winrtStream))
        $ms = New-Object System.IO.MemoryStream
        $netStream.CopyTo($ms)
        $bytes = $ms.ToArray()
        $ms.Dispose()
        $netStream.Dispose()
        if ($bytes.Length -eq 0) { return $null }
        return @{
            contentType = Detect-ImageContentType $bytes
            base64      = [Convert]::ToBase64String($bytes)
        }
    } catch {
        return $null
    }
}

$ownerProcess = [System.Diagnostics.Process]::GetProcessById([int]$env:KRAKEN_OWNER)
while ($ownerProcess -and !$ownerProcess.HasExited) {
    try {
        $tickCount++
        $act = Get-SystemActivity
        $idleSec = $act.idleSec
        $isLocked = $act.isLocked
        $isAfk = ($idleSec -ge 300)
        $afkState = "$isLocked|$isAfk"
        $afkChanged = ($afkState -ne $lastAfkState)
        $heartbeat = (($tickCount % 5) -eq 0)

        $sessions = $mgr.GetSessions()
        $target = $null
        $anyPlayer = ($env:KRAKEN_ANY_PLAYER -eq "1")
        $playingStatus = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus]::Playing
        $musicAppPattern = "Spotify|AppleMusic|AppleInc\.AppleMusic|TIDAL|Deezer|AmazonMusic|Qobuz|iTunes|MusicBee|foobar2000|AIMP|Winamp|Cider|YouTubeMusic|SoundCloud|YandexMusic|Plexamp"
        $browserPattern = "chrome|msedge|firefox|brave|opera|vivaldi|waterfox|librewolf|zen\.exe|arc\.exe"

        if ($anyPlayer) {
            # Multi-player mode: prefer playing Spotify, then any playing dedicated music app, then any playing session
            $musicPlaying = $null
            $anyPlaying = $null
            foreach ($s in $sessions) {
                $info = $s.GetPlaybackInfo()
                if ($info.PlaybackStatus -eq $playingStatus) {
                    $appId = $s.SourceAppUserModelId
                    if ($appId -match "Spotify") { $target = $s; break }
                    if ($null -eq $musicPlaying -and $appId -match $musicAppPattern) { $musicPlaying = $s }
                    if ($null -eq $anyPlaying) { $anyPlaying = $s }
                }
            }
            if ($null -eq $target) { $target = $musicPlaying }
            if ($null -eq $target) { $target = $anyPlaying }
            if ($null -eq $target) { $target = $mgr.GetCurrentSession() }
        } else {
            # Music-apps mode (default): Spotify + dedicated music apps only; ignores browser videos (YouTube, Twitch, X, etc.)
            $musicFallback = $null
            foreach ($s in $sessions) {
                $appId = $s.SourceAppUserModelId
                if ($appId -match $browserPattern) { continue }
                if ($appId -match $musicAppPattern) {
                    $info = $s.GetPlaybackInfo()
                    if ($info.PlaybackStatus -eq $playingStatus) {
                        if ($appId -match "Spotify") { $target = $s; break }
                        if ($null -eq $target) { $target = $s }
                    }
                    if ($null -eq $musicFallback -or $appId -match "Spotify") {
                        $musicFallback = $s
                    }
                }
            }
            if ($null -eq $target) { $target = $musicFallback }
        }

        if ($null -eq $target) {
            $key = "NONE"
            if ($key -ne $lastKey -or $afkChanged -or $heartbeat) {
                $lastKey = $key
                $lastAfkState = $afkState
                $lastThumbKey = ""
                $payload = [ordered]@{
                    playing  = $false
                    status   = "Stopped"
                    source   = ""
                    title    = ""
                    artist   = ""
                    album    = ""
                    idleSec  = $idleSec
                    isLocked = $isLocked
                } | ConvertTo-Json -Compress
                [Console]::Out.WriteLine($payload)
                [Console]::Out.Flush()
            }
        } else {
            $info = $target.GetPlaybackInfo()
            $status = $info.PlaybackStatus.ToString()
            $isPlaying = ($status -eq "Playing")
            $props = Await ($target.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])

            $title  = if ($props.Title) { $props.Title } else { "" }
            $artist = if ($props.Artist) { $props.Artist } else { "" }
            $album  = if ($props.AlbumTitle) { $props.AlbumTitle } else { "" }
            $source = $target.SourceAppUserModelId

            $posSec = 0.0
            $durSec = 0.0
            $tlUpdatedMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            try {
                $tl = $target.GetTimelineProperties()
                if ($null -ne $tl) {
                    $posSec = [math]::Max(0.0, [math]::Round($tl.Position.TotalSeconds, 2))
                    $durSec = [math]::Max(0.0, [math]::Round($tl.EndTime.TotalSeconds, 2))
                    if ($tl.LastUpdatedTime.Year -gt 2000) {
                        $tlUpdatedMs = $tl.LastUpdatedTime.ToUnixTimeMilliseconds()
                    }
                }
            } catch {}

            $thumbKey = "$title|$artist|$album"
            $key = "$status|$thumbKey"
            $shouldEmit = ($key -ne $lastKey) -or $isPlaying -or $afkChanged -or $heartbeat

            if ($shouldEmit) {
                $lastKey = $key
                $lastAfkState = $afkState
                $obj = [ordered]@{
                    playing           = $isPlaying
                    status            = $status
                    source            = $source
                    title             = $title
                    artist            = $artist
                    album             = $album
                    positionSec       = $posSec
                    durationSec       = $durSec
                    timelineUpdatedAt = $tlUpdatedMs
                    idleSec           = $idleSec
                    isLocked          = $isLocked
                }

                if ($thumbKey -ne $lastThumbKey -and $title -ne "") {
                    $thumbData = Read-ThumbnailBase64 $props.Thumbnail
                    if ($null -ne $thumbData) {
                        $lastThumbKey = $thumbKey
                        $obj.coverContentType = $thumbData.contentType
                        $obj.coverBase64 = $thumbData.base64
                    } else {
                        $obj.coverClear = $true
                    }
                }

                $json = $obj | ConvertTo-Json -Compress
                [Console]::Out.WriteLine($json)
                [Console]::Out.Flush()
            }
        }
    } catch {
        # Ignore transient WinRT race conditions during track switches
    }

    Start-Sleep -Milliseconds 1000
}
