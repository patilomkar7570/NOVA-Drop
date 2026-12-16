Add-Type -AssemblyName System.Drawing
$path = Join-Path $PSScriptRoot "..\client\public\logo.png"
$bmp = [System.Drawing.Bitmap]::FromFile($path)
Write-Host "Width: $($bmp.Width), Height: $($bmp.Height)"
$corner = $bmp.GetPixel(5, 5)
Write-Host "Corner: R=$($corner.R), G=$($corner.G), B=$($corner.B), A=$($corner.A)"
$bmp.Dispose()
