param(
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string] $SdkPath
)
$ErrorActionPreference = "Stop"
if ($PSVersionTable.PSEdition -ne "Desktop") {
    throw "Run this check with Windows PowerShell (powershell.exe), not pwsh."
}
& (Join-Path $PSScriptRoot "Get-MusicBeeSdk.ps1") -SdkPath $SdkPath
dotnet build (Join-Path $PSScriptRoot "MusicBee.Bridge.csproj") -c Release
if ($LASTEXITCODE -ne 0) { throw "The MusicBee plugin failed to compile." }

$dll = (Resolve-Path (Join-Path $PSScriptRoot "bin/Release/net48/MB_Bridge.dll")).ProviderPath
$assembly = [Reflection.Assembly]::ReflectionOnlyLoadFrom($dll)
if ($assembly.GetName().Name -ne "MB_Bridge") { throw "Unexpected assembly name." }
$entry = $assembly.GetType("MusicBeePlugin.Plugin", $true)
if (-not $entry.IsPublic) { throw "The MusicBee entry type is not public." }
foreach ($method in "Initialise", "ReceiveNotification", "Close") {
    if ($null -eq $entry.GetMethod($method)) { throw "Missing MusicBee lifecycle method: $method" }
}
Write-Output "Verified the Windows DLL and its entry points. MusicBee was not started."
