param(
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string] $SdkPath
)
$ErrorActionPreference = "Stop"
$expected = "28C7CC54278BA8ABC7DB288F222CC487AAB19B23AB993222DD3E29AB09BC26A8"
$target = Join-Path $PSScriptRoot "MusicBeeInterface.cs"
$source = (Resolve-Path -LiteralPath $SdkPath).ProviderPath
if ((Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash -ne $expected) {
    throw "This file does not match the pinned official MusicBee SDK. Verify the official download before updating the pin."
}
if (Test-Path -LiteralPath $target) {
    if ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -eq $expected) { exit 0 }
    throw "Existing SDK does not match the verified hash. Move it aside before retrying."
}
$temp = Join-Path $PSScriptRoot ("MusicBeeInterface." + [Guid]::NewGuid().ToString("N") + ".tmp")
try {
    Copy-Item -LiteralPath $source -Destination $temp
    if ((Get-FileHash -LiteralPath $temp -Algorithm SHA256).Hash -ne $expected) {
        throw "Copied file no longer matches the pinned SDK."
    }
    Move-Item -LiteralPath $temp -Destination $target
} finally {
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp }
}
