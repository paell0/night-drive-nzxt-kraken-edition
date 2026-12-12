param([switch]$AtLogin,[switch]$BuildOnly,[switch]$RemoveLogin)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$shortcut=Join-Path ([Environment]::GetFolderPath('Startup')) 'Night Drive Kraken.lnk'
if($RemoveLogin){
    if(Test-Path -LiteralPath $shortcut){Remove-Item -LiteralPath $shortcut}
    return
}
$node=(Get-Command node.exe -ErrorAction Stop).Source
if([int](& $node -p 'parseInt(process.versions.node)') -lt 22){throw 'Install Node.js 22 or newer from nodejs.org'}
$compiler=Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
foreach($name in 'SessionSignal','Spectrum'){
    if(!(Test-Path "$name.exe") -or (Get-Item "$name.cs").LastWriteTime -gt (Get-Item "$name.exe").LastWriteTime){
        & $compiler /nologo /target:exe /optimize+ /reference:System.Windows.Forms.dll "/out:$name.exe" "$name.cs"
        if($LASTEXITCODE){throw "Compilation failed for $name"}
    }
}
if($BuildOnly){return}
if($AtLogin){
    $link=(New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
    $link.TargetPath=$node
    $link.Arguments='"'+(Join-Path $PSScriptRoot 'supervisor.js')+'"'
    $link.WorkingDirectory=$PSScriptRoot
    $link.WindowStyle=7
    $link.Save()
}
Start-Process -FilePath $node -ArgumentList ('"'+(Join-Path $PSScriptRoot 'supervisor.js')+'"') -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
for($i=0;$i -lt 35;$i++){
    try{
        $health=Invoke-RestMethod 'http://127.0.0.1:8766/health' -TimeoutSec 1
        if($health.app -eq 'night-drive'){
            Start-Process 'http://127.0.0.1:8766/'
            return
        }
    }catch{}
    Start-Sleep -Milliseconds 400
}
throw 'Night Drive did not start. Check port 8766 and startup.log.'
