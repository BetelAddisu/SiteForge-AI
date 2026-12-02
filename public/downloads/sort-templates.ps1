<#
  SiteForge - sort a folder of downloaded template files (Windows PowerShell 5.1+ or PowerShell 7).

  SAFE BY DEFAULT: it only READS your files and writes a report into a NEW folder.
  Nothing is deleted, moved or changed. Copying only happens when you add -Copy.

  Step 1 (report only):
    powershell -ExecutionPolicy Bypass -File sort-templates.ps1 -Source "D:\My Templates"

  Step 2 (after you checked the report): copy the usable kits into one folder, ready to upload:
    powershell -ExecutionPolicy Bypass -File sort-templates.ps1 -Source "D:\My Templates" -Copy

  Output (inside the Source folder):  _siteforge_sorted\
      summary.txt   - short overview (send this to Claude)
      report.csv    - one line per file (opens in Excel)
      kits\         - only with -Copy: the newest copy of every usable Elementor template kit
#>
param(
  [Parameter(Mandatory = $true)][string]$Source,
  [switch]$Copy,
  # Where to write the report (and kits with -Copy). Default: inside Source. Use a folder outside OneDrive to avoid syncing copies.
  [string]$Out = '',
  # Optional: a text file with kit names (one per line); -Copy then copies only these kits.
  [string]$Only = ''
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

if (-not (Test-Path -LiteralPath $Source)) { Write-Host "Folder not found: $Source" -ForegroundColor Red; exit 1 }
$Source = (Resolve-Path -LiteralPath $Source).Path
$OutDir = if ($Out) { $Out } else { Join-Path $Source '_siteforge_sorted' }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$TempDir = Join-Path ([System.IO.Path]::GetTempPath()) ('siteforge_' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $TempDir | Out-Null

function Read-EntryText($entry, [int]$maxBytes = 2000000) {
  if ($entry.Length -gt $maxBytes) { return $null }
  $stream = $entry.Open()
  try { $reader = New-Object System.IO.StreamReader($stream); return $reader.ReadToEnd() } finally { $stream.Dispose() }
}

# Look inside one ZIP and say what it is.
function Inspect-Zip([string]$path, [int]$depth = 0) {
  $info = [ordered]@{ Kind = 'other'; Name = ''; Version = ''; Plugins = ''; Templates = 0; Inner = '' }
  try { $zip = [System.IO.Compression.ZipFile]::OpenRead($path) } catch { $info.Kind = 'unreadable'; return $info }
  try {
    $entries = @($zip.Entries)
    $norm = { param($e) $e.FullName -replace '\\', '/' }   # some Windows zips use backslashes
    # 1. Elementor template kit: manifest.json with a "templates" list (top level or one folder down)
    $manifest = $entries | Where-Object { (& $norm $_) -match '^([^/]+/)?manifest\.json$' } | Select-Object -First 1
    if ($manifest) {
      $text = Read-EntryText $manifest
      if ($text) {
        try { $m = $text | ConvertFrom-Json } catch { $m = $null }
        if ($m -and $m.templates) {
          $info.Kind = 'template-kit'
          $info.Name = [string]$m.title
          $info.Version = [string]$m.kit_version
          $info.Templates = @($m.templates).Count
          if ($m.required_plugins) { $info.Plugins = (@($m.required_plugins) | ForEach-Object { $_.name }) -join '; ' }
          return $info
        }
      }
    }
    # 2. WordPress plugin: a PHP file with "Plugin Name:" near the top
    foreach ($e in ($entries | Where-Object { (& $norm $_) -match '^([^/]+/)?[^/]+\.php$' } | Select-Object -First 25)) {
      $t = Read-EntryText $e 300000
      if ($t -and $t -match 'Plugin Name:\s*(.+)') { $info.Kind = 'wordpress-plugin'; $info.Name = $Matches[1].Trim(); if ($t -match 'Version:\s*([^\r\n]+)') { $info.Version = $Matches[1].Trim() }; return $info }
    }
    # 3. WordPress theme: style.css with "Theme Name:"
    $style = $entries | Where-Object { (& $norm $_) -match '^([^/]+/)?style\.css$' } | Select-Object -First 1
    if ($style) { $t = Read-EntryText $style 300000; if ($t -and $t -match 'Theme Name:\s*(.+)') { $info.Kind = 'wordpress-theme'; $info.Name = $Matches[1].Trim(); return $info } }
    # 4. ZIP inside the ZIP (marketplace downloads often wrap the kit + documentation): look inside, one level
    if ($depth -eq 0) {
      foreach ($inner in ($entries | Where-Object { $_.FullName -match '\.zip$' -and $_.Length -lt 500MB })) {
        $tmp = Join-Path $TempDir ([guid]::NewGuid().ToString('N') + '.zip')
        $s = $inner.Open(); $fs = [System.IO.File]::Create($tmp)
        try { $s.CopyTo($fs) } finally { $fs.Dispose(); $s.Dispose() }
        $sub = Inspect-Zip $tmp 1
        if ($sub.Kind -eq 'template-kit') { $sub.Inner = $inner.FullName; $sub.Kind = 'template-kit (inside another zip)'; $sub['TempPath'] = $tmp; return $sub }
        Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
      }
    }
    # 5. Loose Elementor template JSON files
    if (($entries | Where-Object { $_.FullName -match '\.json$' }).Count -gt 0) { $info.Kind = 'json-files (not a kit)' }
    return $info
  } finally { $zip.Dispose() }
}

Write-Host "Scanning $Source ..." -ForegroundColor Cyan
$files = Get-ChildItem -LiteralPath $Source -Recurse -File | Where-Object { $_.FullName -notlike "$OutDir*" }
$rows = New-Object System.Collections.Generic.List[object]
$i = 0
foreach ($f in $files) {
  $i++
  if ($i % 25 -eq 0) { Write-Host "  $i / $($files.Count)" }
  $row = [ordered]@{ File = $f.FullName.Substring($Source.Length).TrimStart('\', '/'); SizeMB = [math]::Round($f.Length / 1MB, 2); Modified = $f.LastWriteTime.ToString('yyyy-MM-dd'); Kind = ''; Name = ''; Version = ''; Templates = ''; Plugins = ''; Inner = ''; Keep = '' ; TempPath = '' }
  if ($f.Extension -ieq '.zip') {
    $info = Inspect-Zip $f.FullName
    foreach ($k in $info.Keys) { $row[$k] = $info[$k] }
  } elseif ($f.Extension -match '^\.(jpe?g|png|gif|webp|psd|ai|fig|xd|sketch)$') { $row.Kind = 'image/design file' }
  elseif ($f.Extension -match '^\.(pdf|txt|html?|docx?|md|url)$') { $row.Kind = 'document' }
  elseif ($f.Extension -ieq '.json') { $row.Kind = 'json file' }
  else { $row.Kind = 'other' }
  $rows.Add([pscustomobject]$row)
}

# Duplicates: same kit name -> keep the highest version, then the newest file.
$kits = $rows | Where-Object { $_.Kind -like 'template-kit*' }
foreach ($g in ($kits | Group-Object { ($_.Name -replace '\s+', ' ').Trim().ToLower() })) {
  $best = $g.Group | Sort-Object @{ Expression = { try { [version]((($_.Version -replace '[^0-9.]', '') + '.0').Trim('.')) } catch { [version]'0.0' } }; Descending = $true }, @{ Expression = 'Modified'; Descending = $true } | Select-Object -First 1
  foreach ($r in $g.Group) { $r.Keep = if ($r -eq $best) { 'yes' } else { 'no (older copy)' } }
}

$rows | Select-Object File, SizeMB, Modified, Kind, Name, Version, Templates, Plugins, Inner, Keep | Export-Csv -Path (Join-Path $OutDir 'report.csv') -NoTypeInformation -Encoding UTF8

# Summary
$keep = $rows | Where-Object { $_.Keep -eq 'yes' }
$lines = @()
$lines += "SiteForge template sort - $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
$lines += "Folder: $Source"
$lines += "Files scanned: $($rows.Count)  (total $([math]::Round(($rows | Measure-Object SizeMB -Sum).Sum / 1024, 2)) GB)"
$lines += ''
$lines += 'By kind:'
foreach ($g in ($rows | Group-Object Kind | Sort-Object Count -Descending)) { $lines += ('  {0,-36} {1,5} files  {2,8} MB' -f $g.Name, $g.Count, [math]::Round(($g.Group | Measure-Object SizeMB -Sum).Sum, 0)) }
$lines += ''
$lines += "Usable template kits (newest copy of each): $($keep.Count)  - $([math]::Round(($keep | Measure-Object SizeMB -Sum).Sum / 1024, 2)) GB"
$lines += "Older duplicate copies: $(($rows | Where-Object { $_.Keep -like 'no*' }).Count)"
$lines += ''
$lines += 'Plugins the kits ask for (number of kits):'
$plug = @{}
foreach ($r in $keep) { foreach ($p in ($r.Plugins -split ';\s*' | Where-Object { $_ })) { $plug[$p] = 1 + [int]$plug[$p] } }
foreach ($p in ($plug.GetEnumerator() | Sort-Object Value -Descending)) { $lines += ('  {0,-40} {1,5}' -f $p.Key, $p.Value) }
$lines += ''
$lines += 'WordPress plugins found in the folder:'
foreach ($r in ($rows | Where-Object { $_.Kind -eq 'wordpress-plugin' } | Sort-Object Name -Unique)) { $lines += "  $($r.Name) $($r.Version)" }
$lines | Set-Content -Path (Join-Path $OutDir 'summary.txt') -Encoding UTF8
$lines | ForEach-Object { Write-Host $_ }

if ($Only) {
  if (-not (Test-Path -LiteralPath $Only)) { Write-Host "List not found: $Only" -ForegroundColor Red; exit 1 }
  $wanted = @{}
  Get-Content -LiteralPath $Only | ForEach-Object { $n = ($_ -replace '\s+', ' ').Trim().ToLower(); if ($n) { $wanted[$n] = $true } }
  $keep = @($keep | Where-Object { $wanted.ContainsKey((($_.Name -replace '\s+', ' ').Trim().ToLower())) })
  Write-Host "Only the $($keep.Count) kits listed in $Only will be copied." -ForegroundColor Cyan
}

if ($Copy) {
  $kitDir = Join-Path $OutDir 'kits'
  New-Item -ItemType Directory -Force -Path $kitDir | Out-Null
  Write-Host "`nCopying $($keep.Count) kits to $kitDir ..." -ForegroundColor Cyan
  foreach ($r in $keep) {
    $safe = (($r.Name -replace '[^\w\- ]', '').Trim() -replace '\s+', '-').ToLower()
    if (-not $safe) { $safe = [System.IO.Path]::GetFileNameWithoutExtension($r.File) }
    $target = Join-Path $kitDir ($safe + '.zip')
    if ($r.TempPath -and (Test-Path -LiteralPath $r.TempPath)) { Copy-Item -LiteralPath $r.TempPath -Destination $target -Force }   # the kit from inside a wrapper zip
    else { Copy-Item -LiteralPath (Join-Path $Source $r.File) -Destination $target -Force }
  }
  Write-Host "Done. Upload the files in $kitDir to Cloudflare R2." -ForegroundColor Green
} else {
  Write-Host "`nReport written to $OutDir. Nothing was copied (add -Copy to copy the usable kits)." -ForegroundColor Green
}
Remove-Item -LiteralPath $TempDir -Recurse -Force -ErrorAction SilentlyContinue
