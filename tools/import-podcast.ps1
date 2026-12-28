# Finds the podcast episode for each devotion, so Listen plays the podcast and "Spotify" opens the episode.
#
#   import-podcast.ps1
#
# Output: app\data\podcast\index.json   devotion id -> the episode's audio file and its Spotify id
#
# Every run matches everything again, but only looks up Spotify ids it doesn't have yet.
param(
  [string]$FeedFile,          # optional: read the feed from this file instead of the internet
  [int]$MaxLookups = 10       # a new episode can take a while to appear on Spotify; the next run tries again
)

. (Join-Path $PSScriptRoot 'blog.ps1')
$Feed = 'https://anchor.fm/s/1242cba8/podcast/rss'
$DataDir = Join-Path (Split-Path $PSScriptRoot -Parent) 'app\data'
$OutFile = Join-Path $DataDir 'podcast\index.json'
New-Item -ItemType Directory -Force (Split-Path $OutFile) | Out-Null

# Devotions the rules below can't match, checked by hand: devotion id -> episode number.
$ByHand = @{
  '69cce44fca1af713aa84bb92' = '38555647'   # Asbury: the episode carries the previous day's title
  '6844485cea602c0c6b4072ed' = '48482966'   # Ideas Change the World: two episodes that day
  '682706b42b13aa3e58d07c17' = '49426967'   # Come Lord
  '68c93953cdfca86119849866' = '45362724'   # A Year-end Examen ran in the opposite order on the blog
  '68c938b0f936f74c0e019e2b' = '45362703'
  '68c937ca37a4c6330f20beac' = '45362657'
  '68c936ebb5a92e5e0063f621' = '45362556'
}

function Get-Plain([string]$s) {
  $s = [Net.WebUtility]::HtmlDecode(($s -replace '<[^>]+>', ' ')).ToLowerInvariant()
  (($s -replace '&', ' and ' -replace "[\u2018\u2019'""]", '') -replace '[^a-z0-9]+', ' ').Trim()
}
$Common = @{}
'the and for you your our with that this from are was day daily devotion devotional devotions luke powell not but his her him who all have has will they them what when how why god jesus lord christ' -split ' ' | ForEach-Object { $Common[$_] = 1 }
function Get-Words([string]$s) {
  $h = @{}
  foreach ($w in (Get-Plain $s) -split ' ') { if ($w.Length -gt 2 -and -not $Common[$w]) { $h[$w] = 1 } }
  $h
}
function Get-Shared($words, $in) { @($words.Keys | Where-Object { $in[$_] }).Count }

$web = New-Object Net.WebClient
$web.Encoding = [Text.Encoding]::UTF8
$xml = New-Object Xml.XmlDocument
$xml.LoadXml($(if ($FeedFile) { [IO.File]::ReadAllText($FeedFile) } else { $web.DownloadString($Feed) }))

$byDay = @{}; $byNumber = @{}; $count = 0
foreach ($i in $xml.rss.channel.item) {
  $audio = [string]$i.enclosure.url
  if ($audio -notmatch '/podcast/play/(\d+)/') { continue }
  $e = @{
    number = $Matches[1]; audio = $audio; link = $i.SelectSingleNode('link').InnerText
    title = $i.SelectSingleNode('title').InnerText; about = $i.SelectSingleNode('description').InnerText
    day = [DateTimeOffset]::Parse($i.pubDate, [Globalization.CultureInfo]::InvariantCulture).UtcDateTime.Date
  }
  $e.plain = Get-Plain $e.title
  if (-not $byDay[$e.day]) { $byDay[$e.day] = @() }
  $byDay[$e.day] += $e
  $byNumber[$e.number] = $e; $count++
}

function Find-Episode($d) {
  if ($ByHand[$d.id]) { return $byNumber[$ByHand[$d.id]] }
  $day = ([DateTimeOffset]$d.date).UtcDateTime.Date
  $title = Get-Plain $d.title
  # The same title on the same day, then in the days around it (a week sometimes ran at another time).
  foreach ($e in $byDay[$day]) {
    if ($e -and ($e.plain.Contains($title) -or $title.Contains($e.plain))) { return $e }
  }
  if ($title.Length -ge 8) {
    foreach ($n in 1..8) { foreach ($away in - $n, $n) { foreach ($e in $byDay[$day.AddDays($away)]) {
      if ($e -and $e.plain.Contains($title)) { return $e }
    } } }
  }
  # The podcast often words the title differently. One episode that day, about the same thing, is the one.
  $same = @($byDay[$day] | Where-Object { $_ })
  if ($same.Count -ne 1) { return }
  $series = $d.series -join ' '
  if (Get-Shared (Get-Words $same[0].title) (Get-Words "$($d.title) $series")) { return $same[0] }
  $post = Join-Path $DataDir "posts\$($d.id).json"
  $text = if (Test-Path $post) { ([IO.File]::ReadAllText($post) | ConvertFrom-Json).html }
  $about = Get-Words $same[0].about
  if ($about.Count -and (Get-Shared $about (Get-Words "$($d.title) $($d.excerpt) $text")) / $about.Count -ge 0.3) { return $same[0] }
}

function Get-SpotifyId([string]$link) {
  # The episode's own page sends people on to Spotify; the address it sends them to holds the id.
  try {
    $r = [Net.WebRequest]::Create($link); $r.Timeout = 15000; $r.UserAgent = 'Mozilla/5.0'
    $a = $r.GetResponse(); $to = $a.ResponseUri.AbsoluteUri; $a.Close()
    [regex]::Match($to, 'open\.spotify\.com/episode/(\w{22})').Groups[1].Value
  } catch { '' }
}

$had = @{}; $before = 0
if (Test-Path $OutFile) {
  foreach ($p in ([IO.File]::ReadAllText($OutFile) | ConvertFrom-Json).episodes.PSObject.Properties) {
    $before++
    if ($p.Value.spotify) { $had[$p.Value.audio] = $p.Value.spotify }
  }
}

$episodes = [ordered]@{}; $lookups = 0; $without = 0
foreach ($d in ([IO.File]::ReadAllText((Join-Path $DataDir 'index.json')) | ConvertFrom-Json).devotions) {
  $e = Find-Episode $d
  if (-not $e) { continue }
  $id = $had[$e.audio]
  if (-not $id -and $lookups -lt $MaxLookups) { $lookups++; $id = Get-SpotifyId $e.link }
  if (-not $id) { $id = ''; $without++ }
  $episodes[$d.id] = [ordered]@{ audio = $e.audio; spotify = $id }
}

# Far fewer than before means the podcast feed answered badly, so keep what we have.
if ($episodes.Count -lt 0.9 * $before) { throw "Only matched $($episodes.Count) episodes, but had $before. Nothing was changed." }
[IO.File]::WriteAllText($OutFile, (ConvertTo-Json @{ episodes = $episodes } -Depth 4 -Compress), $Utf8)
"Podcast: $count episodes, $($episodes.Count) devotions matched ($($episodes.Count - $before) new), $without not on Spotify yet"
