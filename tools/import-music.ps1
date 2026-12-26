# Imports Luke's music into app\data\music: four blogs, the solo albums page, YouTube playlists,
# and the CrossRoad albums kept in tools\crossroad-albums.json.
#
#   import-music.ps1          fetches only what is new since the last run
#   import-music.ps1 -Full    re-reads the blogs, picking up edits and deletions
#
# YouTube shows only 15 videos of a playlist to visitors without a key. With a key the whole
# playlist is read. The key comes from YOUTUBE_API_KEY, or from youtube-key.txt in Documents.
#
# Output: app\data\music\index.json        the sections, with one small record per item
#         app\data\music\posts\<id>.json   the full text of one item
param(
  [switch]$Full,
  [string[]]$Only   # optional: ids of the sections to fetch, leaving the others as they are
)

. (Join-Path $PSScriptRoot 'blog.ps1')
$CacheDir = ''
$Only = @($Only | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
$DataDir = Join-Path (Split-Path $PSScriptRoot -Parent) 'app\data\music'
$PostDir = Join-Path $DataDir 'posts'
$IndexFile = Join-Path $DataDir 'index.json'
New-Item -ItemType Directory -Force $PostDir | Out-Null

# ---- what is on the Music page, in order ----
# To move a section to a blog of its own later, give it Blog = '<the blog's address>' instead.
$Sections = @(
  @{ Id = 'hymns'; Name = 'Friday Classic Hymns'; Blog = 'friday-classic-hymns'
     About = 'The story behind each classic hymn, a look at the words, and then the song.' }
  @{ Id = 'encounter'; Name = 'ENCOUNTER and In His Presence'
     About = 'Sunday sessions of music, prayer and reflection. ENCOUNTER is now called In His Presence.'
     Lists = @(
       @{ Name = 'In His Presence';         List = 'PLOEumniSZUB0' }
       @{ Name = 'ENCOUNTER';               List = 'PLOzc9nsPonlhGKGeHvYTACyKDwGPCwVGu' }
       @{ Name = 'Singing the Psalms';      List = 'PLOzc9nsPonlje3jCq9A1skLdZAIijgiu9' }
       @{ Name = '4 Great Hymns';           List = 'PLOzc9nsPonlgkd3cLJxefaw0rSAiht1W7' }
       @{ Name = 'Christmas';               List = 'PLOzc9nsPonlhOH-DM3HaXgk7BOkj7CAAJ' }
       @{ Name = 'Pentecost';               List = 'PLOzc9nsPonlgrrvAWqJ0g4ZFHNSXfkusd' }
       @{ Name = 'Questions God Asks Us';   List = 'PLOzc9nsPonlhgiVgVnHCcPfz9hDPXfWh4'; InOrder = $true }
       @{ Name = 'Like Christ';             List = 'PLOzc9nsPonlhgsLQ7bcvGCxZ54wmQB3hQ'; InOrder = $true }
       @{ Name = 'He is Able';              List = 'PLOzc9nsPonlhNIs4iGgqqHdvL4BONpKhO'; InOrder = $true }
       @{ Name = 'Strange Kingdom';         List = 'PLOzc9nsPonlgfF4eYWDhNSF4NLRwsmWKI'; InOrder = $true }
       @{ Name = 'Prayer patterns';         List = 'PLOzc9nsPonlh7CPI2by7poRsi7wGgDYuv' }) }
  @{ Id = 'canaan'; Name = 'Canaan Melodies'; Blog = 'canaan-melodies'
     About = 'Songs from the 1914 hymnal of the Church of the Nazarene.' }
  @{ Id = 'wesley'; Name = "Wesley's Hidden Gems"; Blog = 'wesleys-hidden-gems'
     About = 'Charles Wesley hymns that have long been forgotten, and deserve to be sung.' }
  @{ Id = 'songs'; Name = 'Solo Songs'; Blog = 'singles'
     About = "Luke's own songs, released one at a time." }
  @{ Id = 'albums'; Name = 'Solo Albums'; Albums = 'solo'
     About = "Luke's solo albums, and the stories behind them." }
  @{ Id = 'piano'; Name = 'Gentle Piano'
     About = 'Sit back and let these lovely melodies wash over you.'
     Lists = @(@{ Name = ''; List = 'PLOzc9nsPonli-Rm6Nt6NZ210laCK1xS3E' }) }
  @{ Id = 'crossroad'; Name = 'CrossRoad'; Albums = 'crossroad'
     About = "Christian music that rocks! Luke's band since 2010, with Richard Pratt and Richard Powell."
     Lists = @(
       @{ Name = 'Videos';                   List = 'UUbp5fr5hrzYoLtoimX-yRMw' }
       @{ Name = 'ENCOUNTER with CrossRoad'; List = 'PLOzc9nsPonliyYWRoP4Ize8CxF30CYqNi' }) }
)
# ---------------------------------------------

$Key = [string]$env:YOUTUBE_API_KEY
# Windows hides file endings, so the file often ends up as youtube-key.txt.txt.
$docs = [Environment]::GetFolderPath('MyDocuments')
$keyFile = if ($docs) { 'youtube-key.txt', 'youtube-key.txt.txt' | ForEach-Object { Join-Path $docs $_ } | Where-Object { Test-Path $_ } | Select-Object -First 1 }
if (-not $Key -and $keyFile) { $Key = [IO.File]::ReadAllText($keyFile) }
$Key = $Key.Trim()

$ImageFile = '\.(jpe?g|png|webp|gif)(\?|$)'
$VideoId = '(?:youtu\.be/|youtube(?:-nocookie)?\.com/(?:embed/|watch\?v=|shorts/|live/))([\w-]{11})'

function Get-Text([string]$Url) {
  for ($try = 1; ; $try++) {
    try { $r = Invoke-WebRequest $Url -UseBasicParsing -TimeoutSec 40; break }
    catch {
      # The address can hold the key, so it must not end up in the public log.
      if ($try -ge 3) { throw "Could not read $(($Url -split '\?')[0]): $($_.Exception.Message)" }
      Start-Sleep -Seconds (3 * $try)
    }
  }
  [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
}

function Save-Post([string]$Id, [string]$Html, [string]$Url, $Links) {
  $post = [ordered]@{ html = $Html; url = $Url; links = @($Links | Where-Object { $_ }) }
  [IO.File]::WriteAllText((Join-Path $PostDir "$Id.json"), (ConvertTo-Json $post -Depth 4 -Compress), $Utf8)
}

function New-Record($Id, $Title, $Date, $Groups, $Excerpt, $Image, $Video, $More) {
  $item = [ordered]@{ id = $Id; title = $Title; date = $Date; groups = @($Groups); excerpt = $Excerpt; image = $Image; video = $Video }
  if ($More) { foreach ($k in $More.Keys) { $item[$k] = $More[$k] } }
  [pscustomobject]$item
}

# ---- blogs ----
function Read-Blog($Section, $Old) {
  $known = [ordered]@{}
  if (-not $Full) { foreach ($i in $Old) { $known[$i.id] = $i } }
  $before = $known.Count; $offset = ''
  while ($true) {
    $page = Get-Page $Section.Blog $offset
    $fresh = 0
    foreach ($p in $page.items) {
      if ($p.title -match '^Supporter') { continue }
      if (-not $known.Contains($p.id)) { $fresh++ }
      $body = [Net.WebUtility]::HtmlDecode([string]$p.body)
      # "He Loved Me So! (Canaan Melodies #62)": the number is shown separately.
      $title = Format-Label $p.title; $more = @{}
      if ($title -match '^(.+?)\s*\(' + [regex]::Escape($Section.Name) + '\s*#(\d+)\)$') { $title = $Matches[1]; $more.number = [int]$Matches[2] }
      $links = foreach ($a in [regex]::Matches($body, '(?s)<a\b([^>]*sqs-block-button[^>]*)>(.*?)</a>')) {
        $href = [regex]::Match($a.Groups[1].Value, 'href="([^"]+)"').Groups[1].Value
        if ($href.StartsWith('/')) { $href = $Site + $href }
        if ($href -match '^https?://') { @{ name = (Get-PlainText $a.Groups[2].Value); url = $href } }
      }
      $image = [string]$p.assetUrl
      if ($image -notmatch $ImageFile) { $image = '' }
      $groups = @($p.categories | Where-Object { $_ } | ForEach-Object { Format-Label $_ } | Where-Object { $_ -ne $Section.Name -and $_ -ne 'Singles' })
      $date = [DateTimeOffset]::FromUnixTimeMilliseconds($p.publishOn).UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ssZ')
      $known[$p.id] = New-Record $p.id $title $date $groups (Get-PlainText ([string]$p.excerpt)) $image ([regex]::Match($body, $VideoId).Groups[1].Value) $more
      Save-Post $p.id (Get-PostHtml ([string]$p.body)) ($Site + $p.fullUrl) $links
    }
    if (-not $page.pagination.nextPage) { break }
    if ($before -gt 0 -and $fresh -eq 0) { break }
    $offset = [string]$page.pagination.nextPageOffset
  }
  if ($known.Count -lt 0.9 * @($Old).Count) { throw "only found $($known.Count) posts, but had $(@($Old).Count)" }
  $known.Values
}

# ---- YouTube ----
# Drops labels every title in a section repeats, such as "| Encounter Worship Sessions".
$Label = '^(Encounter( Worship)?( Sessions?)?|In His Presence( \| ?)?( ?Worship Sessions?)?|Worship Sessions?|CrossRoad Encounters?|Andrew Murray "Like Christ"|Ken Costa|Encounter Worship \(.*\))$'
function Format-VideoTitle([string]$Text) {
  $t = Format-Label $Text
  $parts = @($t -split '\s*\|\s*' | Where-Object { $_ -and $_ -notmatch $Label })
  if ($parts) { $t = $parts -join ' | ' }
  $t = $t -replace '^ENCOUNTER\s*[:-]\s*(?=\S)', '' -replace '(?<=[^\w\s,.;:-])\s+In His Presence$', ''
  $t.Trim()
}

function ConvertTo-Html([string]$Text) {
  $paras = foreach ($para in ($Text -replace "`r", '' -split '\n\s*\n')) {
    $lines = foreach ($line in $para -split '\n') {
      if ($line -match '^\s*(#\S+\s*)+$' -or $line -match '\S@\S+\.\w' -or -not $line.Trim()) { continue }
      [regex]::Replace([Net.WebUtility]::HtmlEncode($line.Trim()), 'https?://[^\s<]+?(?=[.,)]*(\s|$))', '<a href="$0" target="_blank" rel="noopener">$0</a>')
    }
    if ($lines) { '<p>' + ($lines -join '<br>') + '</p>' }
  }
  $paras -join ''
}

function Read-Playlist([string]$List) {
  if ($Key) {
    $next = ''
    do {
      $page = Get-Text "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails,status&maxResults=50&playlistId=$List&key=$Key&pageToken=$next" | ConvertFrom-Json
      foreach ($i in $page.items) {
        if ($i.status.privacyStatus -ne 'public' -or -not $i.contentDetails.videoPublishedAt) { continue }
        @{ id = $i.contentDetails.videoId; title = $i.snippet.title; text = $i.snippet.description; date = ([DateTimeOffset]$i.contentDetails.videoPublishedAt).UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ssZ') }
      }
      $next = [string]$page.nextPageToken
    } while ($next)
  } else {
    foreach ($e in ([xml](Get-Text "https://www.youtube.com/feeds/videos.xml?playlist_id=$List")).feed.entry) {
      @{ id = $e.videoId; title = [string]$e.title; text = [string]$e.group.description; date = ([DateTimeOffset]$e.published).UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ssZ') }
    }
  }
}

function Read-Lists($Section, $Old) {
  $known = @{}
  foreach ($list in $Section.Lists) {
    $videos = @(Read-Playlist $list.List)
    if (-not $videos) { throw "playlist '$($list.Name)' came back empty" }
    foreach ($v in $videos) {
      $id = "yt-$($v.id)"
      if ($known[$id]) { $known[$id].groups = @($known[$id].groups) + $list.Name; continue }
      $html = ConvertTo-Html $v.text
      $first = Get-PlainText ([regex]::Match($html, '<p>.*?</p>').Value)
      if ($first.Length -gt 220) { $first = ($first.Substring(0, 220) -replace '\s+\S*$', '') + '...' }
      $groups = @($list.Name | Where-Object { $_ })
      $known[$id] = New-Record $id (Format-VideoTitle $v.title) $v.date $groups $first "https://i.ytimg.com/vi/$($v.id)/hqdefault.jpg" $v.id
      Save-Post $id $html "https://youtu.be/$($v.id)" @()
    }
  }
  # Without a key only part of each playlist is visible, so keep the ones found on earlier runs.
  if (-not $Key) { foreach ($i in $Old) { if ($i.id -like 'yt-*' -and -not $known[$i.id]) { $known[$i.id] = $i } } }
  $known.Values
}

# ---- albums ----
function Get-Covers {
  $shop = Get-Text "$Site/shop?format=json" | ConvertFrom-Json
  foreach ($i in $shop.items) { if ($i.assetUrl -match $ImageFile) { @{ title = (Format-Label $i.title); image = $i.assetUrl; url = $Site + $i.fullUrl } } }
}

# The YouTube version of an album, which the app can play from start to finish.
function Get-AlbumList($Links) {
  foreach ($l in $Links) { if ($l.url -match 'youtube\.com/playlist\?list=((OLAK5uy_|PL)[\w-]+)') { return $Matches[1] } }
  ''
}

function New-Album($Id, $Title, $Year, $Order, $Html, $Video, $Links, $Url, $Covers, $Group) {
  $cover = @($Covers | Where-Object { $_.title.StartsWith($Title) })[0]
  if ($cover) { $Links = @($Links) + @{ name = 'Buy the album'; url = $cover.url } }
  Save-Post $Id $Html $Url $Links
  # The date only keeps albums in order, newest first. People see the year.
  New-Record $Id $Title "$Year-01-$('{0:00}' -f (28 - $Order))T00:00:00Z" $Group (Get-PlainText ([regex]::Match($Html, '<p>.*?</p>').Value)) ([string]$cover.image) $Video `
    @{ year = [string]$Year; list = (Get-AlbumList $Links) }
}

function Read-SoloAlbums {
  $covers = @(Get-Covers)
  $body = [regex]::Replace((Get-Text "$Site/solo-albums"), '(?s)<!--.*?-->|<(style|script)\b.*?</\1>', '')
  $albums = @(); $now = $null
  foreach ($m in [regex]::Matches($body, '(?s)data-sqsp-text-block-content[^>]*>(.*?)</div>|youtube\.com/embed/([\w-]{11})')) {
    if ($m.Groups[2].Value) { if ($now -and -not $now.video) { $now.video = $m.Groups[2].Value }; continue }
    $html = $m.Groups[1].Value
    if ((Get-PlainText $html) -match '^(.{2,60}?)\s*\((\d{4})\)$') { $now = @{ title = $Matches[1]; year = $Matches[2]; html = ''; video = '' }; $albums += $now; continue }
    if ($now -and -not $now.html -and $html -notmatch '<h3') { $now.html = [regex]::Replace($html, '<(/?)([a-zA-Z0-9]+)([^>]*)>', $CleanTag) }
  }
  if ($albums.Count -lt 5) { throw "only found $($albums.Count) solo albums" }
  $n = 0
  foreach ($a in $albums) {
    $seen = @{}
    $links = foreach ($u in [regex]::Matches($a.html, 'href="([^"]+)"')) {
      $url = [Net.WebUtility]::HtmlDecode($u.Groups[1].Value)
      $name = switch -Regex ($url) { 'open\.spotify' { 'Spotify'; break } 'music\.apple' { 'Apple Music'; break } 'music\.youtube' { 'YouTube Music'; break } 'youtube\.com/playlist' { 'YouTube'; break } 'deezer' { 'Deezer'; break } '\.pdf$' { 'Chord charts'; break } }
      if ($name -and -not $seen[$name]) { $seen[$name] = 1; @{ name = $name; url = $url } }
    }
    # The buttons take the place of the "Listen on..." and "Buy..." lines, and phone numbers stay on the website.
    $html = $a.html -replace '&nbsp;', ' ' -replace '<p>(?:(?!</p>).)*(Listen on|Buy the)(?:(?!</p>).)*</p>', ''
    $html = $html -replace '(?s)<ul>.*?open\.spotify.*</ul>', '' -replace '\s*-?\s*\b0\d{2}\s?\d{3}\s?\d{4}\b', '' -replace '<p>\s*</p>', ''
    $list = @($links | Where-Object { $_.url -match 'music\.youtube\.com/playlist' } | ForEach-Object { @{ name = 'x'; url = $_.url -replace 'music\.youtube', 'www.youtube' } })
    $item = New-Album ('solo-' + ($a.title.ToLower() -replace '[^a-z0-9]+', '-')) $a.title $a.year $n $html.Trim() $a.video $links "$Site/solo-albums" $covers @()
    if ($list) { $item.list = Get-AlbumList $list }
    $item; $n++
  }
}

function Read-CrossRoadAlbums {
  $covers = @(Get-Covers); $n = 0
  # ForEach-Object unrolls the list, which Windows PowerShell hands over as one object.
  [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'crossroad-albums.json')) | ConvertFrom-Json | ForEach-Object { $_ } | ForEach-Object {
    $links = @($_.links.PSObject.Properties | ForEach-Object { @{ name = $_.Name; url = $_.Value } }) + @{ name = 'Lyrics'; url = $_.page }
    $songs = ($_.songs | ForEach-Object { '<li>' + [Net.WebUtility]::HtmlEncode($_) + '</li>' }) -join ''
    $heading = if ($_.partial) { 'Songs include' } else { 'Songs' }
    $tag = if ($_.partial) { 'ul' } else { 'ol' }
    New-Album $_.id $_.title $_.year $n "$($_.html)<h2>$heading</h2><$tag>$songs</$tag>" '' $links $_.page $covers @('Albums')
    $n++
  }
}

# ---- put it together ----
$old = @{}
if (Test-Path $IndexFile) { foreach ($s in ([IO.File]::ReadAllText($IndexFile) | ConvertFrom-Json).sections) { $old[$s.id] = $s } }
$failed = @()
$result = foreach ($s in $Sections) {
  $had = @(if ($old[$s.Id]) { $old[$s.Id].items })
  $items = $had
  if (-not $Only.Count -or $Only -contains $s.Id) {
    # One source being down must not lose or hold up the others.
    try {
      $items = @(
        if ($s.Blog) { Read-Blog $s $had }
        if ($s.Albums -eq 'solo') { Read-SoloAlbums }
        if ($s.Albums -eq 'crossroad') { Read-CrossRoadAlbums }
        if ($s.Lists) { Read-Lists $s $had })
    } catch { $failed += $s.Name; $items = $had; Write-Warning "$($s.Name) was left as it was: $($_.Exception.Message)" }
  }
  $items = @($items | Sort-Object { $_.date } -Descending)
  $names = if ($s.Lists) { @(if ($s.Albums) { 'Albums' }) + @($s.Lists | ForEach-Object { $_.Name } | Where-Object { $_ }) }
           else { @($items | ForEach-Object { $_.groups } | Where-Object { $_ } | Group-Object | Sort-Object Count -Descending | ForEach-Object { $_.Name }) }
  $groups = @(foreach ($g in $names) { [ordered]@{ name = $g; inOrder = [bool](@($s.Lists | Where-Object { $_.Name -eq $g })[0].InOrder) } })
  Write-Host "  $($s.Name): $($items.Count) ($($items.Count - $had.Count) new)"
  [ordered]@{ id = $s.Id; name = $s.Name; about = $s.About; groups = $groups; items = $items }
}
[IO.File]::WriteAllText($IndexFile, (ConvertTo-Json @{ sections = @($result) } -Depth 7 -Compress), $Utf8)

$keep = @{}; foreach ($s in $result) { foreach ($i in $s.items) { $keep[$i.id] = 1 } }
Get-ChildItem $PostDir -Filter *.json | Where-Object { -not $keep[$_.BaseName] } | Remove-Item
"Done: $($keep.Count) music items$(if (-not $Key) { ' (no YouTube key, so long playlists are incomplete)' })"
if ($failed) { throw "Not updated: $($failed -join ', ')" }
