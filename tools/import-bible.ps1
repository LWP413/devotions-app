# Imports the Bible in 2 Years readings from the Squarespace blog into app\data\bible.
# Kept apart from the devotions, so the morning notification only ever announces devotions.
#
#   import-bible.ps1          fetches only what is new since the last run
#   import-bible.ps1 -Full    rebuilds everything, picking up edits and deletions
#
# Output: app\data\bible\index.json        one small record per reading, in reading order
#         app\data\bible\posts\<id>.json   the full text of one reading
param(
  [switch]$Full,
  [string]$CacheDir   # optional: keep raw pages here, and reuse them if present
)

. (Join-Path $PSScriptRoot 'blog.ps1')
$DataDir = Join-Path (Split-Path $PSScriptRoot -Parent) 'app\data\bible'
$PostDir = Join-Path $DataDir 'posts'
$IndexFile = Join-Path $DataDir 'index.json'
New-Item -ItemType Directory -Force $PostDir | Out-Null
if ($CacheDir) { New-Item -ItemType Directory -Force $CacheDir | Out-Null }

$Days = 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', '(Reflection|Summary)'

# The title ("Week 10 Wednesday") is more reliable than the category, which is sometimes missing.
function Get-Week($p) {
  foreach ($text in @($p.title) + @($p.categories)) {
    if ([string]$text -match '\bWeek\s*(\d+)') { return [int]$Matches[1] }
  }
  0
}

# Place within the week: introductions first, then Monday to Friday, then the summary.
function Get-Day([string]$Title) {
  for ($i = 0; $i -lt $Days.Count; $i++) { if ($Title -match "\b$($Days[$i])\b") { return $i + 1 } }
  0
}

function ConvertTo-Reading($p) {
  $html = Get-PostHtml ([string]$p.body)
  $title = Format-Label $p.title
  $passages = @()
  if ($title -match '^Week') {
    # The headings above the prayer are the passages, apart from a stray "Looking for some extra info?".
    $passages = @(($html -split '<h2>(?:(?!</h2>).)*\bPrayer\b')[0] | ForEach-Object { [regex]::Matches($_, '<h2>(.*?)</h2>') } |
      ForEach-Object { Get-PlainText $_.Groups[1].Value } | Where-Object { $_ -and $_ -notmatch '\?$' })
  }
  $meta = [ordered]@{
    id       = $p.id
    title    = $title
    week     = (Get-Week $p)
    day      = (Get-Day $title)
    date     = [DateTimeOffset]::FromUnixTimeMilliseconds($p.publishOn).UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ssZ')
    passages = $passages
    excerpt  = Get-PlainText ([string]$p.excerpt)
  }
  @{ meta = $meta; html = $html }
}

$had = 0
$known = @{}
if (Test-Path $IndexFile) {
  $old = @(([IO.File]::ReadAllText($IndexFile) | ConvertFrom-Json).readings)
  $had = $old.Count
  if (-not $Full) { foreach ($r in $old) { $known[$r.id] = $r } }
}
$before = $known.Count
$offset = ''
while ($true) {
  $page = Get-Page 'bible-in-2-years' $offset
  $fresh = 0
  if (-not $offset) {   # every post uses the same picture, so it is kept once
    $image = [string]($page.items | Select-Object -First 1).assetUrl
    if ($image -notmatch '\.(jpe?g|png|webp|gif)(\?|$)') { $image = '' }
  }
  foreach ($p in $page.items) {
    if ($p.title -match '^Supporter' -or [string]$p.body -match 'patreon\.com/posts') { continue }
    if (-not $known.Contains($p.id)) { $fresh++ }
    $r = ConvertTo-Reading $p
    $known[$p.id] = [pscustomobject]$r.meta
    [IO.File]::WriteAllText((Join-Path $PostDir "$($p.id).json"), (ConvertTo-Json @{ html = $r.html; url = $Site + $p.fullUrl } -Compress), $Utf8)
  }
  if (-not $page.pagination.nextPage) { break }
  if ($before -gt 0 -and $fresh -eq 0) { break }
  $offset = [string]$page.pagination.nextPageOffset
}

# A full rebuild that finds far fewer readings means the website answered badly, so keep what we have.
if ($known.Count -eq 0 -or ($Full -and $known.Count -lt 0.9 * $had)) { throw "Only found $($known.Count) readings, but had $had. The list was not changed." }

# A post that names no week belongs with whatever came out just before it.
$week = 1
foreach ($r in @($known.Values | Sort-Object { $_.date })) {
  if ($r.week) { $week = $r.week } else { $r.week = $week; $r.day = 7 }
}

$sorted = @($known.Values | Sort-Object { [int]$_.week }, { [int]$_.day }, { $_.date })
[IO.File]::WriteAllText($IndexFile, (ConvertTo-Json ([ordered]@{ image = $image; readings = $sorted }) -Depth 5 -Compress), $Utf8)
if ($Full) { Get-ChildItem $PostDir -Filter *.json | Where-Object { -not $known.Contains($_.BaseName) } | Remove-Item }
"Done: $($sorted.Count) readings ($($sorted.Count - $before) new), up to: $($sorted[-1].title)"
