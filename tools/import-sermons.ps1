# Imports Luke's sermons from the church's YouTube channel into app\data\sermons.
#
# Which videos count as Luke's:
#   - in the church's "English Sermons" playlist, or with Luke's name in the title
#   - from September 2022, when Luke began there
#   - not in the playlists of local preachers, guest preachers or Afrikaans messages
#   - no other preacher named in the title, or introduced in the text ("Sermon by ...", "Local preacher ...")
#   - no hashtags in the title, because those are short clips
#
# Output: app\data\sermons\index.json        one small record per sermon, newest first
#         app\data\sermons\posts\<id>.json   the text that goes with one sermon

. (Join-Path $PSScriptRoot 'blog.ps1')
. (Join-Path $PSScriptRoot 'youtube.ps1')
$DataDir = Join-Path (Split-Path $PSScriptRoot -Parent) 'app\data\sermons'
$PostDir = Join-Path $DataDir 'posts'
$IndexFile = Join-Path $DataDir 'index.json'
New-Item -ItemType Directory -Force $PostDir | Out-Null

# ---- settings ----
$Channel = 'UCdWb7LwQbYELYIeknAEWXOA'
$Uploads = 'UUdWb7LwQbYELYIeknAEWXOA'
$English = 'PL2A4R6ggO-vfWTywnVrveU4MCAdORAPr4'
$Since = '2022-09-01'
$NotLuke = @(
  'PL2A4R6ggO-vcS9H3Ykfl18xTfXspzNKRO'   # Local preachers
  'PL2A4R6ggO-venW2PTvSTrZrJ-gAzwaxeK'   # Guest preachers
  'PL2A4R6ggO-vdk3AZD87RzvPxQoY1qHRzi'   # Afrikaanse Boodskappe
)
# Playlists that are not sermon series
$NotSeries = $NotLuke + $English + @(
  'PL2A4R6ggO-vc8_E6eRgISMj5Q4OeZnJQC'   # Songs
  'PL2A4R6ggO-veDvr_efwuSIdSA5fKN4Jz0'   # Sermon shorts
  'PL2A4R6ggO-vf1H2uc7VH4MLYAUbFKyjFz'   # Vroegoggend met God
  'PL2A4R6ggO-vcWK_22zpxIAVjONNGiYc6F'   # Kersliedere
  'PL2A4R6ggO-vd5BMZllwRkoPWf9qi_lFCP'   # Testimony Sunday
)
# A title naming someone else is not Luke's. Add names here if one slips through.
$OtherNames = '\b(Rev|Ps|Pastor|Dr|Ds)\b\.?\s+(?!Luke\b)[A-Z]|Gavin Towsen|Richard Pratt|Dave Mendes|Ronel Stapelberg|Ed Hofmeyr|Ronald Miller|Tedder'
$OtherInText = '\b[Ss]ermon by (?!.{0,12}Luke)|\b([Ll]ocal|[Gg]uest) preacher [A-Z]'
# Any other video to leave out: the 11 characters after watch?v= in its address.
$LeaveOut = @(
  'mrkI0cqgduU'   # Taking the Plunge, 30 April 2023
)
$Clip = '#[A-Za-z]{3,}'
# Lines that repeat under almost every video. The app shows one link to the church instead.
$Repeated = '(Our website|Luke.s daily devos|More about our church)\s*:|^\W*Subscribe\b'
# ------------------

function Format-SermonTitle([string]$Text) {
  $t = (Format-Label $Text) -replace '\s*[|-]?\s*\b(Rev|Ps|Pastor)\.?\s+Luke Powell(\s+sermon)?\s*', ' '
  (@($t -split '\s*\|\s*' | Where-Object { $_.Trim() -and $_ -notmatch '^\s*sermon( series)?\s*$' }) -join ' | ').Trim()
}

function Format-SeriesName([string]$Text) {
  $parts = @((Format-Label $Text) -split '\s*\|\s*' | Where-Object { $_ -notmatch '^(Sermon Series|\d+-week preaching series)$' })
  (($parts -join ' | ') -replace '\s+(sermon )?series$', '').Trim()
}

$old = if (Test-Path $IndexFile) { [IO.File]::ReadAllText($IndexFile) | ConvertFrom-Json }
$had = @(if ($old) { $old.items })

$skip = @{}; foreach ($l in $NotLuke) { foreach ($v in Read-Playlist $l) { $skip[$v.id] = 1 } }
$known = @{}
$videos = @(Read-Playlist $English) + @(Read-Playlist $Uploads | Where-Object { $_.title -match 'Luke Powell' })
foreach ($v in $videos) {
  $id = "yt-$($v.id)"
  if ($known[$id] -or $skip[$v.id] -or $v.date -lt $Since -or $v.title -match $Clip -or $v.title -cmatch $OtherNames -or $v.text -cmatch $OtherInText -or $LeaveOut -contains $v.id) { continue }
  $html = ConvertTo-Html (($v.text -split '\n' | Where-Object { $_ -notmatch $Repeated }) -join "`n")
  $known[$id] = New-Record $id (Format-SermonTitle $v.title) $v.date @() (Get-Opening $html) "https://i.ytimg.com/vi/$($v.id)/hqdefault.jpg" $v.id
  Save-Post $id $html "https://youtu.be/$($v.id)" @()
}

$groups = @()
if ($Key) {
  # The church's own playlists give the sermon series, so a new series appears by itself.
  $lists = @(); $next = ''
  do {
    $page = Get-Text "https://www.googleapis.com/youtube/v3/playlists?part=snippet&maxResults=50&channelId=$Channel&key=$Key&pageToken=$next" | ConvertFrom-Json
    $lists += $page.items; $next = [string]$page.nextPageToken
  } while ($next)
  $groups = @(foreach ($l in $lists) {
    if ($NotSeries -contains $l.id) { continue }
    $name = Format-SeriesName $l.snippet.title
    $mine = @(Read-Playlist $l.id | ForEach-Object { $known["yt-$($_.id)"] } | Where-Object { $_ })
    if ($mine.Count -lt 2) { continue }
    foreach ($m in $mine) { $m.groups = @($m.groups) + $name }
    @{ name = $name; newest = ($mine | ForEach-Object { $_.date } | Sort-Object)[-1] }
  }) | Sort-Object { $_.newest } -Descending | ForEach-Object { [ordered]@{ name = $_.name; inOrder = $true } }
} else {
  # Only the newest videos are visible without a key, so keep everything found before.
  foreach ($i in $had) { if ($known[$i.id]) { $known[$i.id].groups = $i.groups } else { $known[$i.id] = $i } }
  $groups = @(if ($old) { $old.groups })
}
if ($known.Count -eq 0 -or $known.Count -lt 0.9 * $had.Count) { throw "Only found $($known.Count) sermons, but had $($had.Count). Nothing was changed." }

$items = @($known.Values | Sort-Object { $_.date } -Descending)
$section = [ordered]@{ id = 'sermons'; name = 'Sermons'; about = "Luke's sermons at the Church of the Nazarene, Boksburg."; groups = @($groups); items = $items }
[IO.File]::WriteAllText($IndexFile, (ConvertTo-Json $section -Depth 5 -Compress), $Utf8)
Get-ChildItem $PostDir -Filter *.json | Where-Object { -not $known[$_.BaseName] } | Remove-Item
"Done: $($items.Count) sermons ($($items.Count - $had.Count) new) in $(@($groups).Count) series$(if (-not $Key) { ' (no YouTube key, so only the newest were checked)' }), newest: $($items[0].title)"
