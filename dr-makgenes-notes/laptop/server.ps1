# Dr Makgene's Notes: serves the app on this laptop at http://localhost:4173
# Works with the PowerShell that comes with Windows; nothing to install.
# The address must stay the same: the browser keeps the records under it.
param([string]$Root = (Join-Path $PSScriptRoot "app"), [int]$Port = 4173, [switch]$NoBrowser)

$ErrorActionPreference = "Stop"
$url = "http://localhost:$Port/"

function Open-App {
  if ($NoBrowser) { return }
  $chrome = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LocalAppData\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
  ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
  if ($chrome) { Start-Process $chrome $url } else { Start-Process $url }
}

$types = @{
  ".html" = "text/html; charset=utf-8"; ".js" = "text/javascript; charset=utf-8";
  ".css" = "text/css; charset=utf-8"; ".svg" = "image/svg+xml"; ".png" = "image/png";
  ".json" = "application/json"; ".webmanifest" = "application/manifest+json";
  ".woff2" = "font/woff2"; ".ico" = "image/x-icon"; ".txt" = "text/plain; charset=utf-8"
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($url)
try {
  $listener.Start()
} catch {
  # Already running (from an earlier start): just open it.
  Write-Host "Dr Makgene's Notes is already running at $url"
  Open-App
  exit 0
}

Write-Host ""
Write-Host "  Dr Makgene's Notes is running at $url"
Write-Host "  Keep this window open while you consult. Close it when you're done."
Write-Host ""
Open-App

$rootFull = [System.IO.Path]::GetFullPath($Root)
while ($listener.IsListening) {
  try { $ctx = $listener.GetContext() } catch { break }
  $res = $ctx.Response
  try {
    $path = [System.Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart("/")
    if ($path -eq "") { $path = "index.html" }
    $file = [System.IO.Path]::GetFullPath((Join-Path $rootFull $path))
    if (-not $file.StartsWith($rootFull + [System.IO.Path]::DirectorySeparatorChar) -or -not (Test-Path $file -PathType Leaf)) {
      # Unknown paths get the app (it has one page).
      $file = Join-Path $rootFull "index.html"
    }
    $ext = [System.IO.Path]::GetExtension($file).ToLower()
    $type = $types[$ext]
    if (-not $type) { $type = "application/octet-stream" }
    $bytes = [System.IO.File]::ReadAllBytes($file)
    $res.ContentType = $type
    # The service worker and page are checked for updates on every load.
    if ($ext -eq ".html" -or $path -eq "sw.js") { $res.Headers.Add("Cache-Control", "no-cache") }
    $res.ContentLength64 = $bytes.Length
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
  } catch {
    $res.StatusCode = 500
  } finally {
    $res.Close()
  }
}
