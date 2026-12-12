# Stop this checkout's supervisor. The server exits when its IPC channel closes.
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath($PSScriptRoot)
$pidFile=Join-Path $root 'supervisor.pid'
if(Test-Path -LiteralPath $pidFile){
    $owner=[int](Get-Content -LiteralPath $pidFile -Raw)
    $proc=Get-CimInstance Win32_Process -Filter "Name='node.exe' AND ProcessId=$owner"
    if($proc -and $proc.CommandLine.Contains((Join-Path $root 'supervisor.js'))){
        Stop-Process -Id $owner
    }
    Remove-Item -LiteralPath $pidFile
}
