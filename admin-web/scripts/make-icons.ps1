# Produces the PWA icons from `public/gabfix-logo.png`.
# Run from admin-web: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/make-icons.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$source = [System.Drawing.Image]::FromFile((Join-Path $root 'public/gabfix-logo.png'))
$brand = [System.Drawing.ColorTranslator]::FromHtml('#1C411E')

function New-Icon {
    param([int]$Size, [double]$Scale, [string]$Name)
    $bitmap = New-Object System.Drawing.Bitmap($Size, $Size)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.Clear($brand)

    $inner = [int]($Size * $Scale)
    $offset = [int](($Size - $inner) / 2)
    $graphics.DrawImage($source, $offset, $offset, $inner, $inner)
    $graphics.Dispose()

    $target = Join-Path $root ("public/" + $Name)
    $bitmap.Save($target, [System.Drawing.Imaging.ImageFormat]::Png)
    $bitmap.Dispose()
    Write-Host "wrote public/$Name ($Size x $Size)"
}

New-Icon -Size 192 -Scale 0.82 -Name 'icon-192.png'
New-Icon -Size 512 -Scale 0.82 -Name 'icon-512.png'
New-Icon -Size 512 -Scale 0.68 -Name 'icon-maskable-512.png'
New-Icon -Size 180 -Scale 0.82 -Name 'apple-touch-icon.png'

$source.Dispose()
