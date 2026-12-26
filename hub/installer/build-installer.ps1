# Builds  E:\GameServers\dist\BSSU-Setup.exe  - a single file you can send to friends.
# It packs the hub (code + UI + desktop app), README/HANDOFF and a portable Node.js into payload.zip,
# then compiles Setup.cs with that zip embedded. No user data (hub\data), servers or worlds are included.
param([string]$Version)   # set by publish.ps1; without it the installer carries the last published number
$ErrorActionPreference = 'Stop'
$here  = Split-Path -Parent $MyInvocation.MyCommand.Path      # hub\installer
$hub   = Split-Path -Parent $here                              # hub
$root  = Split-Path -Parent $hub                               # GameServers
$node  = Join-Path $root 'tools\node-dist\node.exe'            # portable node.exe (see HANDOFF.md §11)
$dist  = Join-Path $root 'dist'
$stage = Join-Path $env:TEMP "gsh-payload-$(Get-Random)"
if (-not (Test-Path $node)) { throw "Missing $node - download node-vXX-win-x64.zip from nodejs.org and put node.exe there." }
if (-not (Test-Path (Join-Path $hub 'app\BSSU.exe'))) { & (Join-Path $hub 'launcher\build.ps1') }

New-Item -ItemType Directory -Force "$stage\hub", "$stage\tools\node", $dist | Out-Null
foreach ($f in 'server.js', 'start-hub.vbs', 'update.json') { Copy-Item (Join-Path $hub $f) "$stage\hub\" }
foreach ($d in 'lib', 'games', 'public', 'app', 'launcher', 'installer') { Copy-Item (Join-Path $hub $d) "$stage\hub\$d" -Recurse }
Remove-Item "$stage\hub\installer\payload.zip" -ErrorAction SilentlyContinue
Copy-Item $node "$stage\tools\node\node.exe"
Copy-Item (Join-Path (Split-Path $node) 'LICENSE') "$stage\tools\node\LICENSE" -ErrorAction SilentlyContinue
foreach ($f in 'README.md', 'HANDOFF.md') { Copy-Item (Join-Path $root $f) $stage }
# Build time, so the installer can tell an update from a downgrade.
$build = (Get-Date).ToUniversalTime().ToString('yyyyMMddHHmmss')
[IO.File]::WriteAllText("$stage\hub\build.txt", $build)
[IO.File]::WriteAllText("$dist\build.txt", $build)
if (-not $Version -and (Test-Path (Join-Path $hub 'version.txt'))) { $Version = [IO.File]::ReadAllText((Join-Path $hub 'version.txt')).Trim() }
if ($Version) { [IO.File]::WriteAllText("$stage\hub\version.txt", $Version) }

$zip = Join-Path $here 'payload.zip'
Remove-Item $zip -ErrorAction SilentlyContinue
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($stage, $zip, [IO.Compression.CompressionLevel]::Optimal, $false)
Remove-Item $stage -Recurse -Force

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$out = Join-Path $dist 'BSSU-Setup.exe'
$fw  = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
& $csc /nologo /target:winexe /optimize+ /platform:anycpu "/out:$out" "/win32icon:$(Join-Path $hub 'launcher\hub.ico')" "/win32manifest:$(Join-Path $here 'setup.manifest')" `
  "/resource:$zip,payload.zip" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.IO.Compression.dll `
  "/r:$fw\System.IO.Compression.FileSystem.dll" "/r:$fw\System.Web.Extensions.dll" (Join-Path $here 'Setup.cs')
if ($LASTEXITCODE) { throw "csc failed ($LASTEXITCODE)" }
Remove-Item $zip
"Built $out  ($([math]::Round((Get-Item $out).Length / 1MB, 1)) MB)"
