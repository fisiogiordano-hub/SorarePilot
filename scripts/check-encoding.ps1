$ErrorActionPreference = "Stop"
$pattern = '\xC3[\x80-\xBF]|\xC2[\x80-\xBF]|\xE2\x80|\xF0\x9F|\uFFFD|\?\?\?+'
$files = Get-ChildItem -Path .\src -Recurse -File -Include *.ts,*.tsx,*.js,*.jsx,*.css,*.html,*.json
$hits = @()

foreach ($f in $files) {
  $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
  $text = [System.Text.Encoding]::UTF8.GetString($bytes)
  $lines = $text -split "\r?\n"
  for ($i = 0; $i -lt $lines.Length; $i++) {
    if ($lines[$i] -match $pattern) {
      $hits += [PSCustomObject]@{
        Path = $f.FullName
        Line = $i + 1
        Text = $lines[$i].Trim()
      }
    }
  }
}

if ($hits.Count -gt 0) {
  Write-Host "Trovati caratteri corrotti o ???:" -ForegroundColor Red
  $hits | ForEach-Object { Write-Host "$($_.Path):$($_.Line) -> $($_.Text)" }
  exit 1
}

Write-Host "Encoding OK: nessun carattere corrotto in .\src" -ForegroundColor Green