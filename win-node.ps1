# No Node.js (or too old): download official Node.js 22 portable zip from nodejs.org, verify SHA256, put it in %LOCALAPPDATA%\lumao-node (no admin needed)
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$dir = Join-Path $env:LOCALAPPDATA 'lumao-node'
if (Test-Path (Join-Path $dir 'node.exe')) { exit 0 }
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
$base = 'https://nodejs.org/dist/latest-v22.x'
$sums = (Invoke-WebRequest "$base/SHASUMS256.txt" -UseBasicParsing).Content
$line = ($sums -split "`n" | Where-Object { $_ -match "win-$arch\.zip\s*$" } | Select-Object -First 1).Trim()
$sum, $file = $line -split '\s+'
Write-Host "Downloading $file ..."
$zip = Join-Path $env:TEMP $file
Invoke-WebRequest "$base/$file" -OutFile $zip -UseBasicParsing
if ((Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() -ne $sum.ToLower()) { Remove-Item $zip -Force; Write-Host 'Node.js checksum mismatch, stopped'; exit 1 }
$tmp = Join-Path $env:TEMP 'lumao-node-x'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
Expand-Archive -Path $zip -DestinationPath $tmp -Force
if (Test-Path $dir) { Remove-Item $dir -Recurse -Force }
Move-Item -Path (Get-ChildItem $tmp | Select-Object -First 1).FullName -Destination $dir
Remove-Item $zip -Force; Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
exit 0
