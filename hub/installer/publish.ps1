# Releases a new BSSU version: builds and signs the installer, saves the code to GitHub and publishes it.
# Everyone with BSSU open then gets the update prompt within about 5 minutes.
#   powershell -ExecutionPolicy Bypass -File E:\GameServers\hub\installer\publish.ps1 -Notes "What changed"
# Versions count up by themselves from the last one on GitHub: 1.0, 1.01, 1.02 ... 1.99. -Major starts the next big one (2.0).
# -BuildOnly stops after signing (nothing goes online).
param([Parameter(Mandatory = $true)][string]$Notes, [switch]$Major, [switch]$BuildOnly)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$hub  = Split-Path -Parent $here
$root = Split-Path -Parent $hub
$dist = Join-Path $root 'dist'
function Invoke-Tool { $exe = $args[0]; $rest = @($args | Select-Object -Skip 1); & $exe @rest; if ($LASTEXITCODE) { throw "$(Split-Path -Leaf $exe) failed ($LASTEXITCODE)" } }

$tags = git -C $root ls-remote --tags origin
if ($LASTEXITCODE) { throw "Couldn't read the published versions from GitHub." }
$last = @($tags | ForEach-Object { if ($_ -match 'refs/tags/v(\d{1,3})\.(\d{1,2})$') { [int]$Matches[1] * 100 + [int]$Matches[2] } } | Sort-Object)[-1]
if ($null -eq $last) { $next = 100 } elseif ($Major) { $next = ([math]::Floor($last / 100) + 1) * 100 } else { $next = $last + 1 }
if ($null -ne $last -and -not $Major -and $next % 100 -eq 0) { throw "The last version was $([math]::Floor($last / 100)).99. Use -Major to release $($next / 100).0." }
$version = if ($next % 100) { '{0}.{1:00}' -f [math]::Floor($next / 100), ($next % 100) } else { "$($next / 100).0" }

& (Join-Path $here 'build-installer.ps1') -Version $version
$build = [IO.File]::ReadAllText((Join-Path $dist 'build.txt')).Trim()
$notesFile = Join-Path $dist 'notes.txt'
[IO.File]::WriteAllText($notesFile, $Notes, (New-Object Text.UTF8Encoding $false))
$node = Join-Path $root 'tools\node-dist\node.exe'
Invoke-Tool $node (Join-Path $here 'sign-update.js') (Join-Path $dist 'BSSU-Setup.exe') $build $notesFile $version
if ($BuildOnly) { return }

$tag = "v$version"
[IO.File]::WriteAllText((Join-Path $hub 'version.txt'), $version)
Push-Location $root
try {
  Invoke-Tool git add -A
  git diff --cached --quiet
  if ($LASTEXITCODE) { Invoke-Tool git commit -q -m "BSSU $tag" }
  Invoke-Tool git push -q origin HEAD
  Invoke-Tool $node (Join-Path $here 'github.js') release $tag $notesFile (Join-Path $dist 'BSSU-Setup.exe') (Join-Path $dist 'update.json') (Join-Path $dist 'update.json.sig')
} finally { Pop-Location }
"Published $tag"
