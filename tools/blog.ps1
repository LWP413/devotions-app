# Shared by the import scripts: fetches a Squarespace blog page by page and tidies its text.
# The calling script sets $CacheDir (or leaves it empty).

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Site = 'https://lukepowellministries.com'
$Utf8 = New-Object Text.UTF8Encoding($false)

function Get-Page([string]$Blog, [string]$Offset) {
  $cache = if ($CacheDir) { Join-Path $CacheDir "page-$(if ($Offset) { $Offset } else { 'first' }).json" }
  if ($cache -and (Test-Path $cache)) { return [IO.File]::ReadAllText($cache) | ConvertFrom-Json }
  $url = "$Site/${Blog}?format=json"
  if ($Offset) { $url += "&offset=$Offset" }
  for ($try = 1; ; $try++) {
    try { $r = Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 60; break }
    catch { if ($try -ge 4) { throw }; Start-Sleep -Seconds (3 * $try) }
  }
  $json = [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
  if ($cache) { [IO.File]::WriteAllText($cache, $json, $Utf8) }
  Start-Sleep -Milliseconds 300   # be gentle with the website
  $json | ConvertFrom-Json
}

function Get-PlainText([string]$Html) {
  $t = [regex]::Replace($Html, '<[^>]+>', ' ')
  ([Net.WebUtility]::HtmlDecode($t) -replace '\s+', ' ').Trim()
}

function Format-Label([string]$Text) {
  ([Net.WebUtility]::HtmlDecode($Text) -replace [char]0x2019, "'" -replace '\s+', ' ').Trim()
}

$TagMap = @{ p='p'; br='br'; h1='h2'; h2='h2'; h3='h3'; h4='h3'; em='em'; i='em'; strong='strong'; b='strong'
             ul='ul'; ol='ol'; li='li'; blockquote='blockquote'; a='a' }
$CleanTag = [Text.RegularExpressions.MatchEvaluator] {
  param($m)
  $tag = $TagMap[$m.Groups[2].Value.ToLower()]
  if (-not $tag) { return '' }
  if ($m.Groups[1].Value) { return "</$tag>" }
  if ($tag -ne 'a') { return "<$tag>" }
  $href = [regex]::Match($m.Groups[3].Value, 'href="([^"]*)"').Groups[1].Value
  if ($href.StartsWith('/')) { $href = $Site + $href }
  if ($href -notmatch '^(https?://|mailto:)') { return '<a>' }
  "<a href=""$href"" target=""_blank"" rel=""noopener"">"
}

# Keeps only the written post: no page styling, donation banner or "featured" carousel.
function Get-PostHtml([string]$Body) {
  $Body = [regex]::Replace($Body, '(?s)<!--.*?-->|<(style|script)\b.*?</\1>', '')
  $out = foreach ($m in [regex]::Matches($Body, '(?s)data-sqsp-text-block-content[^>]*>(.*?)</div>')) {
    $h = $m.Groups[1].Value
    $plain = Get-PlainText $h
    if ($plain -match 'devos are free for you to enjoy' ) { continue }
    if ($plain.Length -lt 250 -and $h -match 'support-this-ministry') { continue }
    [regex]::Replace($h, '<(/?)([a-zA-Z0-9]+)([^>]*)>', $CleanTag)
  }
  $h = ($out -join "`n") -replace '&nbsp;|\u00a0', ' ' -replace '[ \t\r\n]+', ' '
  $h = $h -replace '<p>\s*[\u2022\u00b7]\s*(.*?)</p>', '<li data-bullet>$1</li>'
  $h = [regex]::Replace($h, '(?:<li data-bullet>.*?</li>\s*)+', { param($m) '<ul>' + $m.Value.Trim() + '</ul>' })
  $h = $h -replace '<li data-bullet>', '<li>'
  ($h -replace '<(p|h2|h3|li)>(\s|<br>|</?em>|</?strong>)*</\1>', '').Trim()
}
