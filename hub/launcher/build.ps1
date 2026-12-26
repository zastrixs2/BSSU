# Builds E:\GameServers\hub\app\BSSU.exe (and its icon) from GameServerHub.cs.
# Needs only what ships with Windows (.NET Framework csc.exe) plus the WebView2 SDK in tools\webview2-sdk.
$ErrorActionPreference = 'Stop'
$hub = Split-Path $PSScriptRoot -Parent
$root = Split-Path $hub -Parent
$sdk = Join-Path $root 'tools\webview2-sdk'
$app = Join-Path $hub 'app'
New-Item -ItemType Directory -Force $app | Out-Null

if (-not (Test-Path "$sdk\lib\net462\Microsoft.Web.WebView2.Core.dll")) {
  New-Item -ItemType Directory -Force $sdk | Out-Null
  Invoke-WebRequest 'https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2' -OutFile "$sdk\pkg.zip"
  tar -xf "$sdk\pkg.zip" -C $sdk
}

# Icon: brand.jpg (the BSSU picture) centre-cropped to a square with rounded corners, multi-size .ico + public/brand.png
Add-Type -AssemblyName System.Drawing
$ico = Join-Path $PSScriptRoot 'hub.ico'
$src = [System.Drawing.Image]::FromFile((Join-Path $PSScriptRoot 'brand.jpg'))
$side = [Math]::Min($src.Width, $src.Height); $sx = ($src.Width - $side) / 2; $sy = ($src.Height - $side) / 2
function New-BrandBitmap([int]$s) {
  $bmp = New-Object System.Drawing.Bitmap $s, $s
  $g = [System.Drawing.Graphics]::FromImage($bmp); $g.SmoothingMode = 'AntiAlias'; $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'; $g.Clear([System.Drawing.Color]::Transparent)
  $r = [int]($s * 0.22); $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc(0, 0, $r, $r, 180, 90); $path.AddArc($s - $r - 1, 0, $r, $r, 270, 90); $path.AddArc($s - $r - 1, $s - $r - 1, $r, $r, 0, 90); $path.AddArc(0, $s - $r - 1, $r, $r, 90, 90); $path.CloseFigure()
  $g.SetClip($path)
  $g.DrawImage($src, (New-Object System.Drawing.Rectangle 0, 0, $s, $s), (New-Object System.Drawing.Rectangle ([int]$sx), ([int]$sy), $side, $side), [System.Drawing.GraphicsUnit]::Pixel)
  $g.Dispose(); return $bmp
}
$pngs = @()
foreach ($s in 256, 128, 64, 48, 32, 24, 16) { $bmp = New-BrandBitmap $s; $ms = New-Object IO.MemoryStream; $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $pngs += , @($s, $ms.ToArray()); if ($s -eq 256) { $bmp.Save((Join-Path $hub 'public\brand.png'), [System.Drawing.Imaging.ImageFormat]::Png) }; $bmp.Dispose() }
$src.Dispose()
$fs = [IO.File]::Create($ico); $bw = New-Object IO.BinaryWriter $fs
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$pngs.Count); $off = 6 + 16 * $pngs.Count
foreach ($p in $pngs) { $s = $p[0]; $b = if ($s -ge 256) { 0 } else { $s }; $bw.Write([byte]$b); $bw.Write([byte]$b); $bw.Write([byte]0); $bw.Write([byte]0); $bw.Write([uint16]1); $bw.Write([uint16]32); $bw.Write([uint32]$p[1].Length); $bw.Write([uint32]$off); $off += $p[1].Length }
foreach ($p in $pngs) { $bw.Write($p[1]) }; $bw.Close()
Copy-Item $ico (Join-Path $hub 'public\favicon.ico') -Force

foreach ($f in "$sdk\lib\net462\Microsoft.Web.WebView2.Core.dll", "$sdk\lib\net462\Microsoft.Web.WebView2.WinForms.dll", "$sdk\runtimes\win-x64\native\WebView2Loader.dll") {
  $to = Join-Path $app (Split-Path $f -Leaf) # only when changed: an open BSSU holds these files
  if (-not (Test-Path $to) -or (Get-FileHash $f).Hash -ne (Get-FileHash $to).Hash) { Copy-Item $f $to -Force }
}
# BSSU may be open: Windows lets a running program be moved, not overwritten. The open window keeps working; the next start is the new one.
$old = Join-Path $hub 'data\BSSU-old.exe'
Remove-Item $old -Force -ErrorAction SilentlyContinue
if (Test-Path "$app\BSSU.exe") { Move-Item "$app\BSSU.exe" $old -Force }
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /optimize "/win32icon:$ico" "/win32manifest:$PSScriptRoot\app.manifest" "/out:$app\BSSU.exe" `
  /r:System.Windows.Forms.dll /r:System.Drawing.dll "/r:$app\Microsoft.Web.WebView2.Core.dll" "/r:$app\Microsoft.Web.WebView2.WinForms.dll" "$PSScriptRoot\GameServerHub.cs"
if ($LASTEXITCODE -ne 0) { if (Test-Path $old) { Move-Item $old "$app\BSSU.exe" -Force }; throw "Build failed" }
"Built $app\BSSU.exe"
