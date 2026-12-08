$ErrorActionPreference = "Stop"
$uri = "https://www.getmusicbee.com/download/plugins/MusicBeeInterface.cs"
$expected = "28C7CC54278BA8ABC7DB288F222CC487AAB19B23AB993222DD3E29AB09BC26A8"
$dir = $PSScriptRoot
$target = Join-Path $dir "MusicBeeInterface.cs"
if (Test-Path $target) {
    if ((Get-FileHash $target -Algorithm SHA256).Hash -eq $expected) { exit 0 }
    throw "Existing SDK does not match the verified hash. Move it aside before retrying."
}
$temp = Join-Path $dir ("MusicBeeInterface." + [Guid]::NewGuid().ToString("N") + ".tmp")
try {
    Invoke-WebRequest -UseBasicParsing -Uri $uri -OutFile $temp
    if ((Get-FileHash $temp -Algorithm SHA256).Hash -ne $expected) {
        throw "Official SDK changed; review the new signatures and update the pinned checksum."
    }
    Move-Item -LiteralPath $temp -Destination $target
} finally {
    if (Test-Path $temp) { Remove-Item -LiteralPath $temp }
}
