# Releases a new BSSU version: builds and signs the installer, saves the code to GitHub and publishes it.
# Everyone with BSSU open then gets the update prompt within about 5 minutes.
#   powershell -ExecutionPolicy Bypass -File E:\GameServers\hub\installer\publish.ps1 -Notes "What changed"
# -BuildOnly stops after signing (nothing goes online).
param([Parameter(Mandatory = $true)][string]$Notes, [switch]$BuildOnly)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$hub  = Split-Path -Parent $here
$root = Split-Path -Parent $hub
$dist = Join-Path $root 'dist'
function Invoke-Tool { $exe = $args[0]; $rest = @($args | Select-Object -Skip 1); & $exe @rest; if ($LASTEXITCODE) { throw "$(Split-Path -Leaf $exe) failed ($LASTEXITCODE)" } }

& (Join-Path $here 'build-installer.ps1')
$build = [IO.File]::ReadAllText((Join-Path $dist 'build.txt')).Trim()
$notesFile = Join-Path $dist 'notes.txt'
[IO.File]::WriteAllText($notesFile, $Notes, (New-Object Text.UTF8Encoding $false))
$node = Join-Path $root 'tools\node-dist\node.exe'
Invoke-Tool $node (Join-Path $here 'sign-update.js') (Join-Path $dist 'BSSU-Setup.exe') $build $notesFile
if ($BuildOnly) { return }

$tag = 'v' + $build.Substring(0, 4) + '.' + $build.Substring(4, 2) + '.' + $build.Substring(6, 2) + '.' + $build.Substring(8, 4)
Push-Location $root
try {
  Invoke-Tool git add -A
  git diff --cached --quiet
  if ($LASTEXITCODE) { Invoke-Tool git commit -q -m "BSSU $tag" }
  Invoke-Tool git push -q origin HEAD
  Invoke-Tool $node (Join-Path $here 'github.js') release $tag $notesFile (Join-Path $dist 'BSSU-Setup.exe') (Join-Path $dist 'update.json') (Join-Path $dist 'update.json.sig')
} finally { Pop-Location }
"Published $tag"
