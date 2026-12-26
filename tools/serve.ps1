# Serves the app folder on this computer only, for previewing.
param([int]$Port = 8123)
$root = (Resolve-Path (Join-Path (Split-Path $PSScriptRoot -Parent) 'app')).Path
$types = @{ '.html'='text/html; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.js'='text/javascript; charset=utf-8'
            '.json'='application/json; charset=utf-8'; '.png'='image/png'; '.svg'='image/svg+xml'; '.webmanifest'='application/manifest+json' }
$server = New-Object Net.HttpListener
$server.Prefixes.Add("http://localhost:$Port/")
$server.Start()
"Preview running at http://localhost:$Port/"
while ($server.IsListening) {
  $ctx = $server.GetContext()
  $res = $ctx.Response
  try {
    $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
    if (-not $rel) { $rel = 'index.html' }
    $file = [IO.Path]::GetFullPath((Join-Path $root $rel))
    if ($file.StartsWith($root + '\') -and [IO.File]::Exists($file)) {
      $bytes = [IO.File]::ReadAllBytes($file)
      $type = $types[[IO.Path]::GetExtension($file)]
      if ($type) { $res.ContentType = $type }
      $res.Headers['Cache-Control'] = 'no-cache'
      $res.ContentLength64 = $bytes.Length
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
    } else { $res.StatusCode = 404 }
  } catch { "Request failed: $($_.Exception.Message)" }
  finally { try { $res.Close() } catch {} }
}
