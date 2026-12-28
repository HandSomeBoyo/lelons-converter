# Builds VaultAudio-Installer.exe on Windows (the release and the test both use this). Run it from the repository's folder.
$ErrorActionPreference = 'Stop'
$v = (Select-String -Path apps/audio/app/Cargo.toml -Pattern '^version = "(.+)"').Matches[0].Groups[1].Value
$hub = (Select-String -Path src/vaultaudio.py -Pattern '^VERSION = "(.+?)"').Matches[0].Groups[1].Value
if ($v -ne $hub) { "VaultAudio is $v in Cargo.toml but $hub in src/vaultaudio.py"; exit 1 }

Push-Location apps/audio/app
cargo build --release --locked --bins --examples
if ($LASTEXITCODE) { exit 1 }
Pop-Location

# VB-CABLE, unchanged, straight from VB-Audio. If they put out a new one: look at it and test it before changing this line.
$want = 'B950E39F01AF1D04EA623C8F6D8EB9B6EA5C477C637295FABF20631C85116BFB'
New-Item -ItemType Directory -Force dl | Out-Null
curl.exe -fsSL --retry 3 -o dl/cable.zip https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack45.zip
if ($LASTEXITCODE) { exit 1 }
if ((Get-FileHash dl/cable.zip).Hash -ne $want) { 'VB-CABLE is not the one that was tested'; exit 1 }
Expand-Archive -Force dl/cable.zip dl/vb-cable

if (-not (Test-Path 'C:\Program Files (x86)\NSIS\makensis.exe')) { choco install nsis -y --no-progress | Select-Object -Last 3 }
& 'C:\Program Files (x86)\NSIS\makensis.exe' /V2 "/DVERSION=$v" "/DEXE=$pwd\apps\audio\app\target\release\VaultAudio.exe" "/DCABLE=$pwd\dl\vb-cable" "/DOUTFILE=$pwd\VaultAudio-Installer.exe" apps\audio\installer\vaultaudio.nsi
if ($LASTEXITCODE) { exit 1 }
Get-Item VaultAudio-Installer.exe | Select-Object Name, Length
exit 0
