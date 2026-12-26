# Sends the morning notification for the newest devotion, once.
#
# Runs after the new devotion is online, so tapping the notification always finds it.
# If the job runs before $NotifyTime, OneSignal holds the notification until then.
#
#   notify.ps1 -DryRun    shows what would be sent, and sends nothing
param([switch]$DryRun)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# ---- settings ----
$SiteUrl = 'https://devotions.lukepowellministries.com'
$NotifyTime = '06:00'       # South African time
$UtcOffset = 2              # South Africa is UTC+2 all year
$Audience = if ($env:ONESIGNAL_SEGMENT) { $env:ONESIGNAL_SEGMENT } else { 'Total Subscriptions' }
$MaxAgeHours = 18           # never announce anything older than this
# ------------------

$root = Split-Path $PSScriptRoot -Parent
$stateDir = Join-Path $root 'state'
$stateFile = Join-Path $stateDir 'last-notified.txt'
$appId = [regex]::Match([IO.File]::ReadAllText((Join-Path $root 'app/config.js')), "oneSignalAppId:\s*'([^']*)'").Groups[1].Value

$newest = ([IO.File]::ReadAllText((Join-Path $root 'app/data/index.json')) | ConvertFrom-Json).devotions[0]
$published = [DateTimeOffset]::Parse($newest.date, [Globalization.CultureInfo]::InvariantCulture)
$now = [DateTimeOffset]::UtcNow

if ((Test-Path $stateFile) -and ([IO.File]::ReadAllText($stateFile).Trim() -eq $newest.id)) { "Already sent: $($newest.title)"; exit 0 }
if (-not $DryRun -and ($now - $published).TotalHours -gt $MaxAgeHours) { "Nothing new to announce. Newest is $($newest.title), $($newest.date)"; exit 0 }

# The same devotion always gets the same key, so OneSignal ignores an accidental second send.
$hash = [Security.Cryptography.MD5]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($newest.id))
$hash[7] = ($hash[7] -band 0x0F) -bor 0x30
$hash[8] = ($hash[8] -band 0x3F) -bor 0x80
$key = (New-Object Guid (, [byte[]]$hash)).ToString()

$text = $newest.excerpt
if (-not $text) { $text = 'Your new devotion is ready to read, watch or listen to.' }
if ($text.Length -gt 170) { $text = $text.Substring(0, 170) -replace '\s+\S*$', '...' }

$message = [ordered]@{
  app_id            = $appId
  target_channel    = 'push'
  included_segments = @($Audience)
  name              = "Devotion: $($newest.title)"
  headings          = @{ en = $newest.title }
  contents          = @{ en = $text }
  url               = "$SiteUrl/#/d/$($newest.id)"
  chrome_web_icon   = "$SiteUrl/icons/icon-192.png"
  ttl               = 64800
  idempotency_key   = $key
}
if ($newest.image) { $message.chrome_web_image = "$($newest.image)?format=1000w" }

$local = $now.ToOffset([TimeSpan]::FromHours($UtcOffset))
$sendAt = New-Object DateTimeOffset ($local.Date + [TimeSpan]::Parse($NotifyTime)), $local.Offset
if ($sendAt -gt $now.AddMinutes(1)) { $message.send_after = $sendAt.ToString('yyyy-MM-ddTHH:mm:sszzz') }

$json = ConvertTo-Json $message -Depth 5
if ($DryRun) { $json; exit 0 }
if (-not $appId) { 'Notifications are not set up yet: add the OneSignal App ID to app/config.js.'; exit 0 }
if (-not $env:ONESIGNAL_API_KEY) { throw 'The ONESIGNAL_API_KEY secret is missing in GitHub.' }

$reply = Invoke-RestMethod 'https://api.onesignal.com/notifications' -Method Post -TimeoutSec 60 `
  -Headers @{ Authorization = "Key $($env:ONESIGNAL_API_KEY.Trim())" } `
  -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($json))

if (-not $reply.id) {
  $why = ConvertTo-Json $reply.errors -Compress
  if ($why -notmatch 'not subscribed') { throw "OneSignal did not send the notification: $why" }
  "Nobody has signed up yet, so nothing was sent."
} else {
  "Notification accepted: $($newest.title) $(if ($message.send_after) { "(for $($message.send_after))" })"
}
New-Item -ItemType Directory -Force $stateDir | Out-Null
[IO.File]::WriteAllText($stateFile, $newest.id)
