$ErrorActionPreference = "Stop"
$pattern = 'Ã.|â€|âœ|ðŸ|\uFFFD|\?\?\?+'
$hits = Get-ChildItem -Path .\src -Recurse -File -Include *.ts,*.tsx,*.js,*.jsx,*.css,*.html,*.json |
  Select-String -Pattern $pattern

if ($hits) {
  Write-Host "Trovati caratteri corrotti o ???:" -ForegroundColor Red
  $hits | ForEach-Object { Write-Host "$($_.Path):$($_.LineNumber) -> $($_.Line.Trim())" }
  exit 1
}

Write-Host "Encoding OK: nessun carattere corrotto in .\src" -ForegroundColor Green