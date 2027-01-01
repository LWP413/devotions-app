# Tells people about new devotions, readings, sermons and music. Each item is announced once.
#
# Runs after the new items are online, so tapping a notification always finds them. Each
# notification goes only to people who ticked that topic in the app: app\data\topics\index.json.
# OneSignal holds each one until its time below, and sends it straight away if that has passed. No two go
# out within $GapMinutes of each other: when two arrived at once, phones often showed only one.
#
#   notify.ps1 -DryRun                              shows what would be sent, and sends nothing
#   notify.ps1 -DryRun -Now '2026-12-25T14:43+02:00'   the same, as if it were that moment
#
# New albums and books are announced by adding them to tools\releases.json, like this:
#   [{ "id": "my-new-book", "date": "2027-02-01T06:00:00+02:00", "title": "My New Book",
#      "excerpt": "One line about it.", "image": "https://...", "link": "#/books/my-new-book" }]
param([switch]$DryRun, [string]$Now)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# ---- settings ----
$SiteUrl = 'https://app.lukepowellministries.com'
$DevotionTime = '05:15'     # South African times
$BibleTime = '05:25'
$OtherTime = '05:30'        # songs, music, sermons, albums and books
$GapMinutes = 5             # never send two notifications closer together than this
$QuietFrom = '20:00'        # sermons and music found after this wait until the next morning
$UtcOffset = 2              # South Africa is UTC+2 all year
$DailyHours = 18            # never announce a devotion or Bible reading older than this
$OtherHours = 48            # the same for sermons and music, which can come out at any time of day
# ------------------

$root = Split-Path $PSScriptRoot -Parent
$stateDir = Join-Path $root 'state'
$stateFile = Join-Path $stateDir 'last-notified.txt'    # the last devotion
$doneFile = Join-Path $stateDir 'announced.txt'         # everything else, one per line
$timesFile = Join-Path $stateDir 'times.txt'            # when the latest ones go out, one per line
$appId = [regex]::Match([IO.File]::ReadAllText((Join-Path $root 'app/config.js')), "oneSignalAppId:\s*'([^']*)'").Groups[1].Value
$clock = if ($DryRun -and $Now) { [DateTimeOffset]::Parse($Now, [Globalization.CultureInfo]::InvariantCulture) } else { [DateTimeOffset]::UtcNow }

function Read-Json([string]$Path) { [IO.File]::ReadAllText((Join-Path $root $Path)) | ConvertFrom-Json }
function Get-Age($Item) { ($clock - [DateTimeOffset]::Parse($Item.date, [Globalization.CultureInfo]::InvariantCulture)).TotalHours }
$Topics = (Read-Json 'app/data/topics/index.json').topics

# Everyone who ticked at least one of these topics. Three topics share a tag, so for "bit 2" that
# means the values 2, 3, 6 and 7. People who never chose have no tags: they get the devotions.
function Get-Filters([string[]]$Ids) {
  $any = @()
  foreach ($g in $Topics | Where-Object { $Ids -contains $_.id } | Group-Object tag) {
    $bits = ($g.Group | Measure-Object bit -Sum).Sum
    foreach ($v in 1..7) { if ($v -band $bits) { $any += @{ field = 'tag'; key = $g.Name; relation = '='; value = "$v" } } }
  }
  if ($Ids -contains 'devotions') { $any += @{ field = 'tag'; key = 't1'; relation = 'not_exists' } }
  $first = $true
  foreach ($f in $any) { if (-not $first) { @{ operator = 'OR' } }; $f; $first = $false }
}

# Remembers when the latest notifications go out, also for the next run.
$times = @(if (Test-Path $timesFile) { [IO.File]::ReadAllLines($timesFile) | Where-Object { $_ } | ForEach-Object { [DateTimeOffset]::Parse($_, [Globalization.CultureInfo]::InvariantCulture) } })
function Add-Time([DateTimeOffset]$Time) {
  $script:times = @($script:times | Where-Object { $_ -gt $clock.AddHours(-1) }) + $Time
  if (-not $DryRun) { [IO.File]::WriteAllLines($timesFile, [string[]]@($script:times | ForEach-Object { $_.ToString('yyyy-MM-ddTHH:mm:sszzz') })) }
}
# The first moment from $Time on that isn't too close to another notification.
function Get-FreeTime([DateTimeOffset]$Time) {
  foreach ($t in $script:times | Sort-Object) {
    if ([Math]::Abs(($Time - $t).TotalMinutes) -lt $GapMinutes) { $Time = $t.AddMinutes($GapMinutes) }
  }
  $Time
}

# Sends one notification, or shows it in a dry run. Returns nothing, and throws if it fails.
function Send-Notice([string]$Id, [string]$Name, [string]$Heading, [string]$Text, [string]$Link, [string]$Image, [string[]]$For, [string]$At, [bool]$Quiet) {
  # The same item always gets the same key, so OneSignal ignores an accidental second send.
  $hash = [Security.Cryptography.MD5]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes("2:$Id"))   # to send something again, change the 2 and clear it from state/
  $hash[7] = ($hash[7] -band 0x0F) -bor 0x30
  $hash[8] = ($hash[8] -band 0x3F) -bor 0x80
  if ($Text.Length -gt 170) { $Text = $Text.Substring(0, 170) -replace '\s+\S*$', '...' }

  $key = New-Object Guid (, [byte[]]$hash)

  $message = [ordered]@{
    app_id          = $appId
    target_channel  = 'push'
    filters         = @(Get-Filters $For)
    name            = $Name
    headings        = @{ en = $Heading }
    contents        = @{ en = $Text }
    url             = "$SiteUrl/$Link"
    chrome_web_icon = "$SiteUrl/icons/icon-192.png"
    ttl             = 64800
    priority        = 10    # high: Android holds normal ones back while the phone is asleep
    idempotency_key = $key.ToString()
    # Without a topic of its own, each notification replaces the one before it on the phone.
    web_push_topic  = $key.ToString("N")
  }
  if ($Image) { $message.chrome_web_image = if ($Image -match 'squarespace') { "$Image`?format=1000w" } else { $Image } }

  $local = $clock.ToOffset([TimeSpan]::FromHours($UtcOffset))
  $sendAt = New-Object DateTimeOffset ($local.Date + [TimeSpan]::Parse($At)), $local.Offset
  if ($Quiet -and $local.TimeOfDay -ge [TimeSpan]::Parse($QuietFrom)) { $sendAt = $sendAt.AddDays(1) }
  if ($sendAt -lt $clock) { $sendAt = $clock.ToOffset($local.Offset) }
  $sendAt = Get-FreeTime $sendAt
  if ($sendAt -gt $clock.AddMinutes(1)) { $message.send_after = $sendAt.ToString('yyyy-MM-ddTHH:mm:sszzz') }

  $json = ConvertTo-Json $message -Depth 5
  if ($DryRun) { Write-Host $json; Add-Time $sendAt; return }
  if (-not $env:ONESIGNAL_API_KEY) { throw 'The ONESIGNAL_API_KEY secret is missing in GitHub.' }
  $reply = Invoke-RestMethod 'https://api.onesignal.com/notifications' -Method Post -TimeoutSec 60 `
    -Headers @{ Authorization = "Key $($env:ONESIGNAL_API_KEY.Trim())" } `
    -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($json))
  if ($reply.id) { Add-Time $sendAt; Write-Host "Accepted: $Name $(if ($message.send_after) { "(for $($message.send_after))" })"; return }
  $why = ConvertTo-Json $reply.errors -Compress
  if ($why -notmatch 'not subscribed') { throw "OneSignal did not send '$Name': $why" }
  Write-Host "Nobody has chosen this yet, so it wasn't sent: $Name"
}

if (-not $appId) { 'Notifications are not set up yet: add the OneSignal App ID to app/config.js.'; exit 0 }
if (-not $DryRun) { New-Item -ItemType Directory -Force $stateDir | Out-Null }
$problems = @()

# ---- the devotion comes first, so nothing below can hold it up ----
try {
  $d = (Read-Json 'app/data/index.json').devotions | Where-Object { (Get-Age $_) -ge 0 } | Select-Object -First 1
  if ((Test-Path $stateFile) -and ([IO.File]::ReadAllText($stateFile).Trim() -eq $d.id)) { "Already sent: $($d.title)" }
  elseif ((Get-Age $d) -gt $DailyHours) { "No new devotion. Newest is $($d.title), $($d.date)" }
  else {
    $text = if ($d.excerpt) { $d.excerpt } else { 'Your new devotion is ready to read, watch or listen to.' }
    Send-Notice $d.id "Devotion: $($d.title)" $d.title $text "#/d/$($d.id)" $d.image 'devotions' $DevotionTime $false
    if (-not $DryRun) { [IO.File]::WriteAllText($stateFile, $d.id) }
  }
} catch { $problems += "Devotion: $($_.Exception.Message)" }

# ---- everything else ----
$new = @()   # key, topic, heading, text, link, image
try {
  $bible = Read-Json 'app/data/bible/index.json'
  $r = @($bible.readings | Where-Object { (Get-Age $_) -ge 0 } | Sort-Object date)[-1]
  if ($r -and (Get-Age $r) -le $DailyHours) {
    $text = if ($r.passages) { $r.passages -join " $([char]0x00B7) " } else { $r.excerpt }
    $new += @{ key = $r.id; topic = 'bible'; heading = "Bible in 2 Years: $($r.title)"; text = $text; link = "#/b/$($r.id)"; image = $bible.image }
  }
} catch { $problems += "Bible: $($_.Exception.Message)" }

try {
  $sections = @((Read-Json 'app/data/music/index.json').sections) + @(Read-Json 'app/data/sermons/index.json')
  foreach ($s in $sections) {
    $topic = $Topics | Where-Object { $_.id -eq $s.id }
    if (-not $topic) { continue }
    foreach ($i in $s.items) {
      if ($i.year) { continue }   # albums have no real date
      $age = Get-Age $i
      if ($age -lt 0 -or $age -gt $OtherHours) { continue }
      $label = if ($topic.heading) { $topic.heading } else { $topic.name }
      $link = if ($s.id -eq 'sermons') { "#/s/$($i.id)" } else { "#/m/$($s.id)/$($i.id)" }
      # A video can be in two sections, so the video itself is what counts as announced.
      $new += @{ key = $(if ($i.video) { $i.video } else { $i.id }); topic = $s.id; heading = "${label}: $($i.title)"; text = $i.excerpt; link = $link; image = $i.image }
    }
  }
} catch { $problems += "Sermons and music: $($_.Exception.Message)" }

try {
  foreach ($i in @(Read-Json 'tools/releases.json') | Where-Object { $_.id }) {
    $age = Get-Age $i
    if ($age -ge 0 -and $age -le $OtherHours) { $new += @{ key = $i.id; topic = 'releases'; heading = $i.title; text = $i.excerpt; link = $i.link; image = $i.image } }
  }
} catch { $problems += "Releases: $($_.Exception.Message)" }

$done = @(if (Test-Path $doneFile) { [IO.File]::ReadAllLines($doneFile) })
foreach ($g in $new | Group-Object { $_.key } | Sort-Object { $_.Group[0].topic -ne 'bible' }) {   # the reading first
  if ($done -contains $g.Name) { "Already sent: $($g.Group[0].heading)"; continue }
  $n = $g.Group[0]
  try {
    $text = if ($n.text) { $n.text } else { 'Tap to watch.' }
    Send-Notice $g.Name $n.heading $n.heading $text $n.link $n.image @($g.Group | ForEach-Object { $_.topic }) $(if ($n.topic -eq 'bible') { $BibleTime } else { $OtherTime }) $true
    if (-not $DryRun) { [IO.File]::AppendAllText($doneFile, "$($g.Name)`n") }
  } catch { $problems += "$($n.heading): $($_.Exception.Message)" }
}
if (-not $new) { 'No new readings, sermons or music.' }

if ($problems) { $problems | ForEach-Object { Write-Host "::error::$_" }; exit 1 }
