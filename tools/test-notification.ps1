# Checks the OneSignal key and lists the segments. Sends nothing unless -Send is given.
#
#   -Send    sends a test notification straight away to EVERYONE signed up, so use it before launch only
param([switch]$Send)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$root = Split-Path $PSScriptRoot -Parent
$appId = [regex]::Match([IO.File]::ReadAllText((Join-Path $root 'app/config.js')), "oneSignalAppId:\s*'([^']*)'").Groups[1].Value
$segment = if ($env:ONESIGNAL_SEGMENT) { $env:ONESIGNAL_SEGMENT } else { 'Total Subscriptions' }
if (-not $env:ONESIGNAL_API_KEY) { Write-Host '::error::The ONESIGNAL_API_KEY secret is missing in GitHub.'; exit 1 }
$headers = @{ Authorization = "Key $($env:ONESIGNAL_API_KEY.Trim())" }

try { $list = Invoke-RestMethod "https://api.onesignal.com/apps/$appId/segments" -Headers $headers -TimeoutSec 60 }
catch { Write-Host "::error::OneSignal refused the key: $($_.Exception.Message) $($_.ErrorDetails.Message)"; exit 1 }
$names = @($list.segments | ForEach-Object { $_.name })
Write-Host "::notice::Key works. Segments: $($names -join ' | ')"
if ($names -notcontains $segment) { Write-Host "::error::There is no segment called '$segment'."; exit 1 }

if ($Send) {
  $body = ConvertTo-Json @{
    app_id = $appId; target_channel = 'push'; included_segments = @($segment)
    headings = @{ en = 'Test notification' }; contents = @{ en = 'If you can read this, your morning notifications work.' }
    url = 'https://devotions.lukepowellministries.com/'
  } -Depth 4
  $reply = Invoke-RestMethod 'https://api.onesignal.com/notifications' -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $body -TimeoutSec 60
  if ($reply.id) { Write-Host '::notice::Test notification sent.' }
  else { Write-Host "::error::Not sent: $(ConvertTo-Json $reply.errors -Compress)"; exit 1 }
}
