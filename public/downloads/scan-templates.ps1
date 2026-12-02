<#
  SiteForge deep scan (Windows PowerShell 5.1+ / PowerShell 7).

  Looks INSIDE every ZIP (also zips inside zips, 3 levels) and decides for each file:
    - template kit, new                  -> upload
    - template kit, already in SiteForge -> skip (already in Cloudflare)
    - theme / package with Elementor pages (demo content XML or loose JSON)
                                         -> can be CONVERTED into a small kit
    - HTML template                      -> keep for later (layout converter)
    - everything else                    -> rejected, with the reason
  Sizes are reported, with the total to upload against the 10 GB free storage.

  SAFE BY DEFAULT: only reads, writes a report into -Out.
    -Convert   also builds the small kit ZIPs (into -Out\upload\) together with the new kits
    -Recycle   moves REJECTED files to the Recycle Bin (restorable). Never touches kits,
               converted sources or HTML templates. Add -RecycleKnownKits to also recycle
               local copies of kits that are already in SiteForge.

  Example:
    powershell -ExecutionPolicy Bypass -File scan-templates.ps1 -Source "C:\Templates" -Out "C:\SiteForge-scan" -Existing "$HOME\Downloads\existing-kits.txt"
#>
param(
  [Parameter(Mandatory = $true)][string]$Source,
  [Parameter(Mandatory = $true)][string]$Out,
  [string]$Existing = '',
  [switch]$Convert,
  [switch]$Recycle,
  [switch]$RecycleKnownKits,
  # -Convert: leave template kits out (copy those with sort-templates.ps1 -Only new-kits.txt)
  [switch]$NoKits,
  # -Convert: also convert "partial" themes (25-60% theme-only widgets)
  [switch]$IncludePartial,
  # Most pages kept per converted theme (headers/footers first, same titles once)
  [int]$MaxPages = 40
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName Microsoft.VisualBasic

if (-not (Test-Path -LiteralPath $Source)) { Write-Host "Folder not found: $Source" -ForegroundColor Red; exit 1 }
$Source = (Resolve-Path -LiteralPath $Source).Path
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$UploadDir = Join-Path $Out 'upload'
$TempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('sfscan_' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $TempRoot | Out-Null

# ---------- helpers ----------
function Get-Key([string]$name) {
  # "Auren - Beauty Product Kit" -> "auren"; package names lose their date suffix first
  $n = $name.ToLower() -replace '-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-utc.*$', ''
  $n = ($n -split '\s[-|]|\s*\|')[0]
  return ($n -replace '[^a-z0-9]', '')
}
function Get-PackageKey([string]$file) {
  # "luxury-villa-property-...-2024-03-18-14-43-56-utc.zip" -> "luxury"
  $base = [System.IO.Path]::GetFileNameWithoutExtension($file).ToLower() -replace '-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-utc.*$', ''
  return (($base -split '[-_ ]')[0] -replace '[^a-z0-9]', '')
}
function Get-CleanName([string]$file) {
  $base = [System.IO.Path]::GetFileNameWithoutExtension($file) -replace '-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-utc.*$', ''
  return (Get-Culture).TextInfo.ToTitleCase(($base -replace '[-_]+', ' ').Trim())
}
function Read-Text($entry, [long]$max = 2000000) {
  if ($entry.Length -gt $max) { return $null }
  $s = $entry.Open()
  try { return (New-Object System.IO.StreamReader($s)).ReadToEnd() } finally { $s.Dispose() }
}
function Json-Str([string]$s) {
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.Append('"')
  foreach ($ch in $s.ToCharArray()) {
    $c = [int]$ch
    if ($ch -eq '"') { [void]$sb.Append('\"') } elseif ($ch -eq '\') { [void]$sb.Append('\\') }
    elseif ($c -lt 32) { [void]$sb.Append(('\u{0:x4}' -f $c)) } else { [void]$sb.Append($ch) }
  }
  [void]$sb.Append('"')
  return $sb.ToString()
}
$norm = { param($e) $e.FullName -replace '\\', '/' }

# Widgets that work without a theme's own plugin: Elementor (free + Pro) and common free add-ons.
$CoreWidgets = @('heading','text-editor','image','button','icon','icon-box','image-box','icon-list','counter','progress','testimonial','tabs','accordion','toggle','social-icons','alert','spacer','divider','google_maps','video','image-carousel','image-gallery','basic-gallery','star-rating','html','shortcode','menu-anchor','sidebar','read-more','text-path','lottie','nav-menu','form','slides','posts','portfolio','gallery','flip-box','call-to-action','price-table','price-list','countdown','share-buttons','animated-headline','blockquote','media-carousel','testimonial-carousel','reviews','table-of-contents','hotspot','loop-grid','loop-carousel','nested-tabs','nested-accordion','search-form','login','sitemap','post-info','post-navigation','author-box','post-comments','archive-posts','template','global','audio','image-hotspot','mega-menu','off-canvas','link-in-bio','progress-tracker','code-highlight','paypal-button','stripe-button','container')
$KnownPrefixes = '^(theme-|wp-widget-|woocommerce-|wc-|ekit|elementskit|jkit|mf-|metform|hfe|uael|premium-|eael-|tp-|rkit|rtm|rometheme|qi|pp-|ha-|happy|bdt-|prime-slider|wpforms|contact-form-7|mc4wp|sticky|skb|gum|tf-|themesflat|ultimate|powerpack|element-pack|envato)'

function Test-ThemeWidget([string]$w) { return -not ($CoreWidgets -contains $w -or $w -match $KnownPrefixes) }

# Scan one zip (and zips inside it) and fill $acc.
function Scan-Zip([string]$path, $acc, [int]$depth) {
  try { $zip = [System.IO.Compression.ZipFile]::OpenRead($path) } catch { $acc.Errors++; return }
  try {
    foreach ($e in $zip.Entries) {
      $n = & $norm $e
      $low = $n.ToLower()
      if ($low -match '(^|/)(__macosx|documentation|docs?|help)/') { continue }
      if ($low -match '(^|/)manifest\.json$' -and $depth -le 1) {
        $t = Read-Text $e
        if ($t -and $t -match '"templates"\s*:') {
          try { $mj = $t | ConvertFrom-Json; if ($mj.title) { $acc.KitTitle = [string]$mj.title } } catch { if ($t -match '"title"\s*:\s*"([^"]*)"') { $acc.KitTitle = $Matches[1] } }
        }
      }
      elseif ($low -match '(^|/)style\.css$') { $t = Read-Text $e 200000; if ($t -and $t -match 'Theme Name:\s*([^\r\n]+)') { $acc.Theme = $Matches[1].Trim() } }
      elseif ($low -match '(^|/)layout/theme\.liquid$') { $acc.Shopify = $true }
      elseif ($low -match '\.php$' -and -not $acc.Plugin -and $low -notmatch '/') { $t = Read-Text $e 200000; if ($t -and $t -match 'Plugin Name:\s*([^\r\n]+)') { $acc.Plugin = $Matches[1].Trim() } }
      elseif ($low -match '\.php$' -and -not $acc.Plugin -and $low -match '^[^/]+/[^/]+\.php$') { $t = Read-Text $e 200000; if ($t -and $t -match 'Plugin Name:\s*([^\r\n]+)') { $acc.Plugin = $Matches[1].Trim() } }
      elseif ($low -match '\.(psd|fig|sketch|xd|ai)$') { $acc.Design++ }
      elseif ($low -match '\.html?$') { $acc.Html++ }
      elseif ($low -match '\.xml$' -and $e.Length -lt 120MB) {
        $t = Read-Text $e 120MB
        if ($t -and $t.Contains('_elementor_data')) { $acc.Xml.Add(@{ Text = $t; Name = $n }) }
        elseif ($t -and $t -match '\[vc_row') { $acc.WPBakery = $true }
      }
      elseif ($low -match '\.json$' -and $e.Length -lt 20MB -and $low -notmatch 'manifest\.json$') {
        $t = Read-Text $e 20MB
        if ($t -and $t.Contains('"elType"') -and $t -match '"content"\s*:\s*\[') { $acc.Json.Add(@{ Text = $t; Name = $n }) }
      }
      elseif ($low -match '\.zip$' -and $depth -lt 3 -and $e.Length -lt 600MB) {
        $tmp = Join-Path $TempRoot ([guid]::NewGuid().ToString('N') + '.zip')
        $s = $e.Open(); $fs = [System.IO.File]::Create($tmp)
        try { $s.CopyTo($fs) } finally { $fs.Dispose(); $s.Dispose() }
        Scan-Zip $tmp $acc ($depth + 1)
        Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
      }
    }
  } finally { $zip.Dispose() }
}

# Elementor pages from demo content (WordPress export XML).
function Get-XmlPages([string]$text) {
  $pages = New-Object System.Collections.Generic.List[object]
  try { $doc = New-Object System.Xml.XmlDocument; $doc.XmlResolver = $null; $doc.LoadXml($text) } catch { return $pages }
  foreach ($item in $doc.SelectNodes("//*[local-name()='item']")) {
    $type = $item.SelectSingleNode("*[local-name()='post_type']").InnerText
    if ($type -notin @('page', 'elementor_library', 'elementskit_template', 'elementor-hf', 'jkit-header', 'jkit-footer')) { continue }
    $data = $null; $ttype = ''
    foreach ($m in $item.SelectNodes("*[local-name()='postmeta']")) {
      $k = $m.SelectSingleNode("*[local-name()='meta_key']").InnerText
      $v = $m.SelectSingleNode("*[local-name()='meta_value']").InnerText
      if ($k -eq '_elementor_data') { $data = $v } elseif ($k -eq '_elementor_template_type') { $ttype = $v }
    }
    if (-not $data -or $data.Length -lt 50 -or -not $data.TrimStart().StartsWith('[')) { continue }
    if ($ttype -eq 'kit') { continue }
    $title = $item.SelectSingleNode("*[local-name()='title']").InnerText
    if (-not $title) { $title = 'Page' }
    if (-not $ttype) { $ttype = if ($title -match 'header') { 'header' } elseif ($title -match 'footer') { 'footer' } else { 'page' } }
    $pages.Add(@{ Title = $title; Type = $ttype; Content = $data })
  }
  return $pages
}

function Get-JsonPage($j) {
  $t = $j.Text
  $title = if ($t -match '"title"\s*:\s*"([^"]{1,120})"') { $Matches[1] } else { [System.IO.Path]::GetFileNameWithoutExtension($j.Name) }
  $type = if ($t -match '"type"\s*:\s*"([a-z\-]{2,30})"') { $Matches[1] } else { 'page' }
  return @{ Title = $title; Type = $type; Raw = $t }
}

function Count-Widgets([string]$text, $counts) {
  foreach ($m in [regex]::Matches($text, 'widgetType\\*"\s*:\s*\\*"([A-Za-z0-9_\-]+)')) { $w = $m.Groups[1].Value; $counts[$w] = 1 + [int]$counts[$w] }
}

# ---------- existing library ----------
$known = @{}
if ($Existing -and -not (Test-Path -LiteralPath $Existing)) { Write-Host "List not found: $Existing" -ForegroundColor Red; exit 1 }
if ($Existing -and (Test-Path -LiteralPath $Existing)) { Get-Content -LiteralPath $Existing | ForEach-Object { $k = ($_ -replace '[^a-zA-Z0-9]', '').ToLower(); if ($k) { $known[$k] = $true } } }
else { Write-Host 'No -Existing list given: cannot mark kits that are already in SiteForge.' -ForegroundColor Yellow }

# ---------- scan ----------
$files = Get-ChildItem -LiteralPath $Source -Recurse -File | Where-Object { $_.FullName -notlike "$Out*" }
$rows = New-Object System.Collections.Generic.List[object]
$seenKits = @{}
$i = 0
foreach ($f in $files) {
  $i++
  Write-Progress -Activity 'Scanning' -Status "$i / $($files.Count): $($f.Name)" -PercentComplete (100 * $i / [math]::Max(1, $files.Count))
  $rel = $f.FullName.Substring($Source.Length).TrimStart('\', '/')
  $row = [ordered]@{ File = $rel; SizeMB = [math]::Round($f.Length / 1MB, 1); Decision = ''; Reason = ''; Name = ''; ElementorPages = 0; HtmlPages = 0; ThemeWidgetShare = ''; ThemeWidgets = ''; UploadMB = 0; Recycle = 'no' }
  if ($f.Extension -ne '.zip') {
    $row.Decision = 'rejected'; $row.Reason = 'Not a ZIP (loose file) - left alone, could be your own file.'; $row.Recycle = 'no'
    $rows.Add([pscustomobject]$row); continue
  }
  $acc = @{ KitTitle = ''; Theme = ''; Plugin = ''; Shopify = $false; WPBakery = $false; Html = 0; Design = 0; Errors = 0; Xml = (New-Object System.Collections.Generic.List[object]); Json = (New-Object System.Collections.Generic.List[object]) }
  Scan-Zip $f.FullName $acc 0

  if ($acc.KitTitle) {
    $row.Name = $acc.KitTitle
    $k = Get-Key $acc.KitTitle
    if ($known[$k]) { $row.Decision = 'skip'; $row.Reason = 'Template kit already in SiteForge (copy is in Cloudflare).'; $row.Recycle = if ($RecycleKnownKits) { 'yes' } else { 'no' } }
    elseif ($seenKits[$k]) { $row.Decision = 'skip'; $row.Reason = "Duplicate of $($seenKits[$k])."; $row.Recycle = 'yes' }
    else { $row.Decision = 'upload'; $row.Reason = 'New template kit.'; $row.UploadMB = $row.SizeMB; $seenKits[$k] = $rel; $row['Path'] = $f.FullName }
    $rows.Add([pscustomobject]$row); continue
  }
  if ($acc.Shopify) { $row.Decision = 'rejected'; $row.Reason = 'Shopify theme: different platform, not WordPress/Elementor.'; $row.Recycle = 'yes'; $rows.Add([pscustomobject]$row); continue }
  if ($acc.Plugin -and -not $acc.Theme -and $acc.Xml.Count -eq 0 -and $acc.Json.Count -eq 0) { $row.Name = $acc.Plugin; $row.Decision = 'rejected'; $row.Reason = 'WordPress plugin, not page designs (you keep your own copy).'; $row.Recycle = 'yes'; $rows.Add([pscustomobject]$row); continue }

  # Elementor pages
  $pages = New-Object System.Collections.Generic.List[object]
  foreach ($x in $acc.Xml) { foreach ($p in (Get-XmlPages $x.Text)) { $pages.Add($p) } }
  foreach ($j in $acc.Json) { $pages.Add((Get-JsonPage $j)) }
  # Same title once; skip Elementor's own leftovers; headers/footers first; at most -MaxPages.
  $seenT = @{}
  $pages = @($pages | Where-Object { $_.Title -notmatch '^(elementor[- ]#?\d+|default kit|auto draft)$' } | Where-Object { $t = $_.Title.Trim().ToLower(); if ($seenT[$t]) { $false } else { $seenT[$t] = $true; $true } } |
    Sort-Object @{ Expression = { if ($_.Type -in @('header', 'footer')) { 0 } elseif ($_.Type -eq 'page') { 1 } else { 2 } } } | Select-Object -First $MaxPages)
  $counts = @{}
  foreach ($p in $pages) { if ($p.Content) { Count-Widgets $p.Content $counts } else { Count-Widgets $p.Raw $counts } }
  $total = ($counts.Values | Measure-Object -Sum).Sum
  $themeOnly = 0; $themeNames = @{}
  foreach ($w in $counts.Keys) { if (Test-ThemeWidget $w) { $themeOnly += $counts[$w]; $themeNames[$w] = $counts[$w] } }
  $share = if ($total) { [math]::Round(100 * $themeOnly / $total) } else { 0 }
  $row.ElementorPages = @($pages).Count; $row.HtmlPages = $acc.Html
  $row.Name = if ($acc.Theme) { $acc.Theme } else { Get-CleanName $f.Name }
  $row.ThemeWidgetShare = if ($total) { "$share%" } else { '' }
  $row.ThemeWidgets = (($themeNames.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 5 | ForEach-Object { $_.Key }) -join ', ')
  $pk = Get-PackageKey $f.Name

  if (@($pages).Count -gt 0) {
    if ($known[(Get-Key $row.Name)] -or $known[$pk]) { $row.Decision = 'skip'; $row.Reason = 'A kit with this name is already in SiteForge.'; $row.Recycle = 'no' }
    elseif ($share -le 25) { $row.Decision = 'convert'; $row.Reason = "$($pages.Count) Elementor pages; works with Elementor and common add-ons." }
    elseif ($share -le 60) { $row.Decision = 'convert (partial)'; $row.Reason = "$($pages.Count) Elementor pages, but $share% of the widgets come from the theme's own plugin: those parts show empty unless that theme is installed." }
    else { $row.Decision = 'rejected'; $row.Reason = "Elementor pages depend on the theme's own widgets ($share%): they would mostly show empty."; $row.Recycle = 'no' }
    $row['Pages'] = $pages
  }
  elseif ($acc.WPBakery) { $row.Decision = 'rejected'; $row.Reason = 'Built with WPBakery, not Elementor.'; $row.Recycle = 'no' }
  elseif ($acc.Html -gt 0 -and -not $acc.Theme) { $row.Decision = 'keep (HTML)'; $row.Reason = "HTML template ($($acc.Html) pages): not Elementor; can be brought in later as layouts with the layout converter." }
  elseif ($acc.Theme) { $row.Decision = 'rejected'; $row.Reason = 'Theme files only: no Elementor page designs inside (no demo content).'; $row.Recycle = 'no' }
  elseif ($acc.Design -gt 0) { $row.Decision = 'rejected'; $row.Reason = 'Design files (PSD/Figma/XD): not a website.'; $row.Recycle = 'yes' }
  else { $row.Decision = 'rejected'; $row.Reason = if ($acc.Errors) { 'Could not be opened (damaged or not a real ZIP).' } else { 'Nothing usable found inside.' }; $row.Recycle = 'yes' }
  $rows.Add([pscustomobject]$row)
}
Write-Progress -Activity 'Scanning' -Completed

# ---------- convert ----------
function Write-Kit($row) {
  $slug = (($row.Name -replace '[^A-Za-z0-9 ]', '').Trim() -replace '\s+', '-').ToLower()
  if (-not $slug) { $slug = 'theme-' + [guid]::NewGuid().ToString('N').Substring(0, 6) }
  $target = Join-Path $UploadDir ("$slug-converted.zip")
  if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Force }
  $fs = [System.IO.File]::Open($target, 'Create')
  $zip = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create)
  try {
    $list = New-Object System.Collections.Generic.List[string]
    $n = 0
    foreach ($p in $row.Pages) {
      $n++
      $file = ('templates/{0:000}.json' -f $n)
      $body = if ($p.Content) { '{"version":"0.4","title":' + (Json-Str $p.Title) + ',"type":' + (Json-Str $p.Type) + ',"content":' + $p.Content + '}' } else { $p.Raw }
      $w = New-Object System.IO.StreamWriter($zip.CreateEntry($file).Open(), (New-Object System.Text.UTF8Encoding($false)))
      $w.Write($body); $w.Dispose()
      $list.Add('{"name":' + (Json-Str $p.Title) + ',"source":"' + $file + '","metadata":{"template_type":' + (Json-Str $p.Type) + '}}')
    }
    $manifest = '{"manifest_version":"1.0","title":' + (Json-Str ($row.Name + ' (from theme)')) + ',"page_builder":"elementor","converted_from":' + (Json-Str $row.File) + ',"templates":[' + ($list -join ',') + ']}'
    $w = New-Object System.IO.StreamWriter($zip.CreateEntry('manifest.json').Open(), (New-Object System.Text.UTF8Encoding($false)))
    $w.Write($manifest); $w.Dispose()
  } finally { $zip.Dispose(); $fs.Dispose() }
  return [math]::Round((Get-Item -LiteralPath $target).Length / 1MB, 2)
}

foreach ($r in $rows) {
  if ($r.Decision -like 'convert*') {
    # size estimate without writing: text size of the pages
    $bytes = 0; foreach ($p in $r.Pages) { $bytes += if ($p.Content) { $p.Content.Length } else { $p.Raw.Length } }
    $r.UploadMB = [math]::Round($bytes / 1MB / 4, 2)   # zipped JSON is ~4x smaller
  }
}
if ($Convert) {
  New-Item -ItemType Directory -Force -Path $UploadDir | Out-Null
  $doneNames = @{}
  foreach ($r in $rows) {
    if ($r.Decision -like 'convert*') {
      if ($r.Decision -eq 'convert (partial)' -and -not $IncludePartial) { continue }
      $nk = $r.Name.ToLower()
      if ($doneNames[$nk]) { $r.Decision = 'skip'; $r.Reason = 'Same theme as another file (converted once).'; continue }
      $doneNames[$nk] = $true
      $r.UploadMB = Write-Kit $r
    }
    elseif ($r.Decision -eq 'upload' -and -not $NoKits) { Copy-Item -LiteralPath $r.Path -Destination (Join-Path $UploadDir ([System.IO.Path]::GetFileName($r.Path))) -Force }
  }
}

# ---------- report ----------
$rows | Select-Object File, SizeMB, Decision, Reason, Name, ElementorPages, HtmlPages, ThemeWidgetShare, ThemeWidgets, UploadMB, Recycle | Export-Csv -Path (Join-Path $Out 'scan-report.csv') -NoTypeInformation -Encoding UTF8
$L = @()
$L += "SiteForge deep scan - $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
$L += "Folder: $Source   Files: $($rows.Count)   Total: $([math]::Round(($rows | Measure-Object SizeMB -Sum).Sum / 1024, 2)) GB"
$L += ''
$L += 'Decision                 Files     Size now    To upload'
foreach ($g in ($rows | Group-Object Decision | Sort-Object Name)) {
  $L += ('{0,-22} {1,6} {2,10} MB {3,10} MB' -f $g.Name, $g.Count, [math]::Round(($g.Group | Measure-Object SizeMB -Sum).Sum), [math]::Round(($g.Group | Measure-Object UploadMB -Sum).Sum, 1))
}
$up = [math]::Round(($rows | Measure-Object UploadMB -Sum).Sum / 1024, 2)
$L += ''
$L += "Total to upload to Cloudflare: $up GB (free storage: 10 GB, part already used by the existing kits)"
$L += "Could go to the Recycle Bin: $(($rows | Where-Object { $_.Recycle -eq 'yes' }).Count) files, $([math]::Round((($rows | Where-Object { $_.Recycle -eq 'yes' }) | Measure-Object SizeMB -Sum).Sum / 1024, 2)) GB"
$L += ''
$L += 'Rejected - reasons:'
foreach ($g in ($rows | Where-Object { $_.Decision -eq 'rejected' } | Group-Object Reason | Sort-Object Count -Descending)) { $L += ('  {0,4} x  {1}' -f $g.Count, $g.Name) }
$L += ''
$L += 'Best themes to convert (most Elementor pages, fewest theme-only widgets):'
foreach ($r in ($rows | Where-Object { $_.Decision -eq 'convert' } | Sort-Object ElementorPages -Descending | Select-Object -First 25)) { $L += ('  {0,-40} {1,3} pages  theme-only widgets {2}' -f $r.Name, $r.ElementorPages, $r.ThemeWidgetShare) }
$L | Set-Content -Path (Join-Path $Out 'scan-summary.txt') -Encoding UTF8
$L | ForEach-Object { Write-Host $_ }

# ---------- recycle ----------
if ($Recycle) {
  $del = $rows | Where-Object { $_.Recycle -eq 'yes' }
  Write-Host "`nMoving $($del.Count) rejected files to the Recycle Bin..." -ForegroundColor Yellow
  foreach ($r in $del) {
    $p = Join-Path $Source $r.File
    try { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } catch { Write-Host "  could not recycle $($r.File): $($_.Exception.Message)" -ForegroundColor Red }
  }
}
Remove-Item -LiteralPath $TempRoot -Recurse -Force -ErrorAction SilentlyContinue
Write-Host "`nReport: $Out\scan-summary.txt and scan-report.csv" -ForegroundColor Green
if (-not $Convert) { Write-Host 'Nothing was converted or copied (add -Convert). Nothing was deleted (add -Recycle).' -ForegroundColor Green }
