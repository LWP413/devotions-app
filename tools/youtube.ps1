# Shared by the music and sermon imports: reads YouTube playlists and saves items.
# Needs blog.ps1 first. The calling script sets $PostDir.
#
# YouTube shows only 15 videos of a playlist to visitors without a key. With a key the whole
# playlist is read. The key comes from YOUTUBE_API_KEY, or from youtube-key.txt in Documents.

$Key = [string]$env:YOUTUBE_API_KEY
# Windows hides file endings, so the file often ends up as youtube-key.txt.txt.
$docs = [Environment]::GetFolderPath('MyDocuments')
$keyFile = if ($docs) { 'youtube-key.txt', 'youtube-key.txt.txt' | ForEach-Object { Join-Path $docs $_ } | Where-Object { Test-Path $_ } | Select-Object -First 1 }
if (-not $Key -and $keyFile) { $Key = [IO.File]::ReadAllText($keyFile) }
$Key = $Key.Trim()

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

# The first paragraph, shortened, for lists and search.
function Get-Opening([string]$Html) {
  $first = Get-PlainText ([regex]::Match($Html, '<p>.*?</p>').Value)
  if ($first.Length -gt 220) { $first = ($first.Substring(0, 220) -replace '\s+\S*$', '') + '...' }
  $first
}
