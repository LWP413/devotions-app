# Imports devotions from the Squarespace blog into app\data.
#
#   import-devotions.ps1          fetches only what is new since the last run
#   import-devotions.ps1 -Full    rebuilds the whole library
#
# Output: app\data\index.json        one small record per devotion (lists and search)
#         app\data\posts\<id>.json   the full text of one devotion
param(
  [switch]$Full,
  [string]$CacheDir   # optional: keep raw pages here, and reuse them if present
)

. (Join-Path $PSScriptRoot 'blog.ps1')
$DataDir = Join-Path (Split-Path $PSScriptRoot -Parent) 'app\data'
$PostDir = Join-Path $DataDir 'posts'
$IndexFile = Join-Path $DataDir 'index.json'
New-Item -ItemType Directory -Force $PostDir | Out-Null
if ($CacheDir) { New-Item -ItemType Directory -Force $CacheDir | Out-Null }

# Same theme spelled two ways on the blog -> one theme in the app.
$ThemeAliases = @{ 'Quite Time' = 'Quiet Time'; 'Missions' = 'Mission' }

function ConvertTo-Devotion($p) {
  $body = [string]$p.body
  $decoded = [Net.WebUtility]::HtmlDecode($body)
  $image = [string]$p.assetUrl
  if ($image -notmatch '\.(jpe?g|png|webp|gif)(\?|$)') { $image = '' }
  $themes = @($p.tags | Where-Object { $_ } | ForEach-Object {
      $t = Format-Label $_
      if ($ThemeAliases[$t]) { $ThemeAliases[$t] } else { $t } } | Select-Object -Unique)
  $meta = [ordered]@{
    id      = $p.id
    title   = (Format-Label $p.title)
    date    = [DateTimeOffset]::FromUnixTimeMilliseconds($p.publishOn).UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ssZ')
    series  = @($p.categories | Where-Object { $_ -and $_ -ne 'Daily Devotions' } | ForEach-Object { Format-Label $_ })
    themes  = $themes
    excerpt = Get-PlainText ([string]$p.excerpt)
    image   = $image
    video   = [regex]::Match($decoded, '(?:youtu\.be/|youtube(?:-nocookie)?\.com/(?:embed/|watch\?v=|shorts/|live/))([\w-]{11})').Groups[1].Value
    audio   = [regex]::Match($decoded, '(?i)https?://[^\s"<>\\]+?\.(?:mp3|m4a)').Value
  }
  @{ meta = $meta; html = (Get-PostHtml $body) }
}

$known = [ordered]@{}
if (-not $Full -and (Test-Path $IndexFile)) {
  foreach ($d in ([IO.File]::ReadAllText($IndexFile) | ConvertFrom-Json).devotions) { $known[$d.id] = $d }
}
$before = $known.Count
$offset = ''; $pages = 0; $skipped = 0
while ($true) {
  $page = Get-Page 'daily-devotions' $offset
  $pages++; $fresh = 0
  foreach ($p in $page.items) {
    # Supporters' extras are short teasers for a paid Patreon post, so they stay out of the app.
    if ($p.title -match '^Supporter' -or [string]$p.body -match 'patreon\.com/posts') { $skipped++; continue }
    if (-not $known.Contains($p.id)) { $fresh++ }
    $d = ConvertTo-Devotion $p
    $known[$p.id] = [pscustomobject]$d.meta
    [IO.File]::WriteAllText((Join-Path $PostDir "$($p.id).json"), (ConvertTo-Json @{ html = $d.html; url = $Site + $p.fullUrl } -Compress), $Utf8)
  }
  if ($pages % 20 -eq 0) { "  $pages pages, $($known.Count) devotions" }
  if (-not $page.pagination.nextPage) { break }
  if ($before -gt 0 -and $fresh -eq 0) { break }
  $offset = [string]$page.pagination.nextPageOffset
}

# A full rebuild that finds far fewer devotions means the website answered badly, so keep what we have.
if ($Full -and (Test-Path $IndexFile)) {
  $had = @(([IO.File]::ReadAllText($IndexFile) | ConvertFrom-Json).devotions).Count
  if ($known.Count -lt 0.9 * $had) { throw "Only found $($known.Count) devotions, but had $had. Nothing was changed." }
}

$sorted = @($known.Values | Sort-Object { $_.date } -Descending)
$json = ConvertTo-Json @{ devotions = $sorted } -Depth 5 -Compress
[IO.File]::WriteAllText($IndexFile, $json, $Utf8)
if ($Full) { Get-ChildItem $PostDir -Filter *.json | Where-Object { -not $known.Contains($_.BaseName) } | Remove-Item }
"Done: $($sorted.Count) devotions ($($sorted.Count - $before) new, $skipped supporters' teasers left out), newest: $($sorted[0].title)"
