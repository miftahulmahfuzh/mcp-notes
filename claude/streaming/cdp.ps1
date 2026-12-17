# The Windows half of the streaming skills (/idlix, /lk21, ...). It evaluates one JavaScript
# expression in a tab of a real Chrome over the DevTools protocol and prints the protocol's reply
# as one line of JSON. Chrome runs with its own profile folder, apart from the user's everyday
# Chrome, and is started minimized when it is not already up. WSL cannot reach Windows loopback,
# which is why this half is PowerShell.
#
# Two Chromes are driven this way, each with its own profile folder and debugging port: the
# streaming Chrome (notesd-stream-chrome on 9333, the defaults), where the owner watches, and with
# -Soak the soak Chrome (notesd-soak-chrome on 9334), where soak plays run muted in a window kept
# beside the screen. The soak Chrome is never shown, focused or made full screen.
param(
  # The site: where a new tab opens, and which tabs count as the site's own.
  [Parameter(Mandatory = $true)][string]$Origin,
  [Parameter(Mandatory = $true)][string]$JsB64,
  # The Chrome's own profile folder under %LOCALAPPDATA%: always one notesd made, never the user's
  # everyday profile.
  [ValidatePattern('^notesd-[a-z0-9-]+$')][string]$ProfileName = 'notesd-stream-chrome',
  [int]$Port = 9333,
  [int]$TimeoutS = 45,
  # Evaluate inside the embedded frame whose address matches this pattern (a player on another
  # host) and not in the site's own page. The answer is { cdp_error: no_frame } when there is none.
  [string]$FrameMatch = '',
  # Take the window out of the taskbar and put the tab in front before evaluating.
  [switch]$Show,
  # With -Show: 'normal', or 'fullscreen' for the whole window, as F11 does.
  [string]$WindowState = 'normal',
  # Close every tab that is not on the site: the advertising tabs a click on a player opens.
  # They take the front, and a site's countdown stops while its own tab is behind one.
  [switch]$CloseOtherTabs,
  # Close every tab on these hosts (comma-separated): the streaming sites' tabs, whose film would
  # go on playing behind the daemon's own player page. Other tabs are left alone.
  [string]$CloseHosts = '',
  # The soak Chrome: started muted, with autoplay and without background throttling, each tab a
  # window of its own opened in the background beside every screen and never brought forward. Needs a -ProfileName and a -Port of its own, and
  # is refused with -Show, -WindowState, -CloseOtherTabs or -CloseHosts.
  [switch]$Soak
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

function Fail([string]$code, [string]$detail) {
  Write-Output (@{ cdp_error = $code; detail = $detail } | ConvertTo-Json -Compress)
  exit 3
}

# Refused before anything talks to a Chrome: a soak call never reaches the streaming Chrome, and
# never shows a window.
if ($Soak) {
  if ($ProfileName -eq 'notesd-stream-chrome' -or $Port -eq 9333) {
    Fail 'soak_refused' 'the soak Chrome has a profile and a port of its own, never the streaming Chrome''s'
  }
  if ($Show -or $WindowState -ne 'normal' -or $CloseOtherTabs -or $CloseHosts) {
    Fail 'soak_refused' 'the soak Chrome is never shown, made full screen or cleared of tabs'
  }
}

function Test-Chrome {
  try { Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/version" -TimeoutSec 3 | Out-Null; return $true } catch { return $false }
}

# Windows PowerShell hands the JSON array back as one object; the pipe unrolls it.
function Get-Targets {
  try { Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/list" -TimeoutSec 3 | ForEach-Object { $_ } } catch { }
}

function Get-HostOf([string]$url) {
  try { return ([Uri]$url).Host } catch { return '' }
}

# The soak window's size, and where it lives: to the right of the whole virtual screen (every
# monitor), so no part of it is on any screen.
$SoakWidth = 1280
$SoakHeight = 720
function Get-SoakBounds {
  Add-Type -AssemblyName System.Windows.Forms
  $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
  return @{ ScreenLeft = $vs.Left; ScreenTop = $vs.Top; ScreenRight = $vs.Right; ScreenBottom = $vs.Bottom; X = $vs.Right + 2000; Y = $vs.Top }
}

$SoakWindowCode = @'
[StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
private delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
[DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc callback, IntPtr lParam);
[DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder name, int max);
[DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
[DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr hWnd, uint cmd);
[DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
[DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hWnd);
[DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hWnd, int cmd);
[DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
private const int SW_SHOWNOACTIVATE = 4;
private const uint SWP_NOZORDER = 0x0004;
private const uint SWP_NOACTIVATE = 0x0010;
private const uint SWP_NOOWNERZORDER = 0x0200;
private const uint GW_OWNER = 4;
private static bool Off(IntPtr hWnd, int screenLeft, int screenTop, int screenRight, int screenBottom) {
  RECT now;
  return !IsIconic(hWnd) && GetWindowRect(hWnd, out now) && (now.Left >= screenRight || now.Right <= screenLeft || now.Top >= screenBottom || now.Bottom <= screenTop);
}
// One window: left alone when it is a normal window that touches no part of the screen rectangle;
// otherwise taken out of the taskbar and moved beside the screen, never taking the foreground.
// SetWindowPos and not SetWindowPlacement: Windows pulls a placement that is off every monitor
// back onto one.
private static bool Place(IntPtr hWnd, int screenLeft, int screenTop, int screenRight, int screenBottom, int left, int top, int width, int height) {
  if (Off(hWnd, screenLeft, screenTop, screenRight, screenBottom)) return true;
  if (IsIconic(hWnd)) ShowWindow(hWnd, SW_SHOWNOACTIVATE);
  SetWindowPos(hWnd, IntPtr.Zero, left, top, width, height, SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
  return Off(hWnd, screenLeft, screenTop, screenRight, screenBottom);
}
// Every browser window of the process (visible, top level, Chrome's own window class): "none" when
// it has no window, "ok" when all of them are beside the screen now, "not_moved" when one is not.
public static string PlaceAll(uint pid, int screenLeft, int screenTop, int screenRight, int screenBottom, int left, int top, int width, int height) {
  int seen = 0;
  bool allOff = true;
  EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
    uint owner;
    GetWindowThreadProcessId(hWnd, out owner);
    if (owner != pid || !IsWindowVisible(hWnd) || GetWindow(hWnd, GW_OWNER) != IntPtr.Zero) return true;
    System.Text.StringBuilder name = new System.Text.StringBuilder(64);
    GetClassName(hWnd, name, 64);
    if (!name.ToString().StartsWith("Chrome_WidgetWin_1")) return true;
    seen++;
    if (!Place(hWnd, screenLeft, screenTop, screenRight, screenBottom, left, top, width, height)) allOff = false;
    return true;
  }, IntPtr.Zero);
  return seen == 0 ? "none" : (allOff ? "ok" : "not_moved");
}
'@

# Keeps every window of the soak Chrome beside the screen, on every soak call: Windows may move a
# window back onto a screen when the monitors change. The browser process is the one of this
# profile without a --type argument; a window may take a moment to appear after its tab is opened.
function Set-SoakWindow($bounds) {
  Add-Type -Namespace NotesdSoak -Name Window -MemberDefinition $SoakWindowCode
  while ($true) {
    $browser = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" |
      Where-Object { $_.CommandLine -match [regex]::Escape($ProfileName) -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
    $placed = 'none'
    if ($browser) {
      $placed = [NotesdSoak.Window]::PlaceAll([uint32]$browser.ProcessId, $bounds.ScreenLeft, $bounds.ScreenTop, $bounds.ScreenRight, $bounds.ScreenBottom, $bounds.X, $bounds.Y, $SoakWidth, $SoakHeight)
    }
    if ($placed -eq 'ok') { return }
    if ($placed -ne 'none') { Fail 'no_window' "the soak window could not be put beside the screen: $placed" }
    if ((Get-Date) -gt $deadline) { Fail 'no_window' "no window of the Chrome with the profile $ProfileName" }
    Start-Sleep -Milliseconds 500
  }
}

# A soak tab is a window of its own, opened in the background beside the screen: the page is the
# visible tab of its window (a tab behind another one is hidden to its page), and the window never
# takes the foreground. Chrome's own /json/new opens a tab in front and activates its window, and a
# Chrome started with a window takes the foreground at start, so the soak Chrome is started with no
# window (--no-startup-window) and every tab of it comes from here.
function New-SoakTab($bounds) {
  # The caller reads this function's output, so a failure is written to the console itself.
  $failed = {
    param([string]$detail)
    [Console]::Out.WriteLine((@{ cdp_error = 'no_window'; detail = "the soak Chrome opened no window: $detail" } | ConvertTo-Json -Compress))
    exit 3
  }
  $reply = $null
  $source = New-Object System.Threading.CancellationTokenSource
  $source.CancelAfter(15000)
  $browserSocket = New-Object System.Net.WebSockets.ClientWebSocket
  try {
    $version = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/version" -TimeoutSec 5
    $browserSocket.ConnectAsync([Uri]$version.webSocketDebuggerUrl, $source.Token).Wait()
    $call = @{ id = 1; method = 'Target.createTarget'; params = @{ url = $Origin; newWindow = $true; background = $true; left = $bounds.X; top = $bounds.Y; width = $SoakWidth; height = $SoakHeight } } | ConvertTo-Json -Depth 4 -Compress
    $out = [Text.Encoding]::UTF8.GetBytes($call)
    $browserSocket.SendAsync((New-Object System.ArraySegment[byte] -ArgumentList @(, $out)), 'Text', $true, $source.Token).Wait()
    $in = New-Object byte[] 65536
    while ($true) {
      $message = New-Object IO.MemoryStream
      do {
        $part = $browserSocket.ReceiveAsync((New-Object System.ArraySegment[byte] -ArgumentList @(, $in)), $source.Token)
        $part.Wait()
        $message.Write($in, 0, $part.Result.Count)
      } while (-not $part.Result.EndOfMessage)
      $reply = [Text.Encoding]::UTF8.GetString($message.ToArray()) | ConvertFrom-Json
      if ($reply.id -eq 1) { break }
    }
  } catch {
    & $failed $_.Exception.GetBaseException().Message
  } finally {
    $browserSocket.Dispose()
  }
  if (-not $reply.result.targetId) { & $failed ([string]$reply.error.message) }
  return @{ id = $reply.result.targetId }
}

# A tab of the streaming Chrome opened out of sight (Target.createTarget background:true, in the window it
# already has): no window is raised, restored or activated, so the owner's film playing full screen in this
# Chrome stays in front. A torrent index (ext.to) or a site searched while the owner watches, or a soak play's
# search, opens its tab this way, and so does the reopen of a tab stuck on an error or Cloudflare page.
function New-BackgroundTab {
  $failed = {
    param([string]$detail)
    [Console]::Out.WriteLine((@{ cdp_error = 'cdp_failed'; detail = "could not open a background tab: $detail" } | ConvertTo-Json -Compress))
    exit 3
  }
  $reply = $null
  $source = New-Object System.Threading.CancellationTokenSource
  $source.CancelAfter(15000)
  $browserSocket = New-Object System.Net.WebSockets.ClientWebSocket
  try {
    $version = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/version" -TimeoutSec 5
    $browserSocket.ConnectAsync([Uri]$version.webSocketDebuggerUrl, $source.Token).Wait()
    $call = @{ id = 1; method = 'Target.createTarget'; params = @{ url = $Origin; background = $true } } | ConvertTo-Json -Depth 4 -Compress
    $out = [Text.Encoding]::UTF8.GetBytes($call)
    $browserSocket.SendAsync((New-Object System.ArraySegment[byte] -ArgumentList @(, $out)), 'Text', $true, $source.Token).Wait()
    $in = New-Object byte[] 65536
    while ($true) {
      $message = New-Object IO.MemoryStream
      do {
        $part = $browserSocket.ReceiveAsync((New-Object System.ArraySegment[byte] -ArgumentList @(, $in)), $source.Token)
        $part.Wait()
        $message.Write($in, 0, $part.Result.Count)
      } while (-not $part.Result.EndOfMessage)
      $reply = [Text.Encoding]::UTF8.GetString($message.ToArray()) | ConvertFrom-Json
      if ($reply.id -eq 1) { break }
    }
  } catch {
    & $failed $_.Exception.GetBaseException().Message
  } finally {
    $browserSocket.Dispose()
  }
  if (-not $reply.result.targetId) { & $failed ([string]$reply.error.message) }
  return @{ id = $reply.result.targetId }
}

# Opens a tab on the site and answers it ({ id }). The soak Chrome: a background window of its own
# (New-SoakTab). The streaming Chrome: in front (Chrome's own /json/new) only with -Show, where the caller
# brings the tab forward anyway (a site's film it is about to play); every other tab opens in the background
# (New-BackgroundTab), never over the owner's full-screen film.
function New-SiteTab {
  if ($Soak) { return New-SoakTab $soakBounds }
  if ($Show) { return Invoke-RestMethod -Method Put -Uri "http://127.0.0.1:$Port/json/new?$Origin" -TimeoutSec 5 }
  return New-BackgroundTab
}

$originHost = ([Uri]$Origin).Host
$deadline = (Get-Date).AddSeconds($TimeoutS)
$soakBounds = if ($Soak) { Get-SoakBounds } else { $null }

if (-not (Test-Chrome)) {
  $chrome = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
  if (-not $chrome) { Fail 'no_chrome' 'chrome.exe was not found' }
  # Chrome refuses a debugging port on the default profile, so this one has its own folder.
  $profileDir = Join-Path $env:LOCALAPPDATA $ProfileName
  $chromeArgs = @(
    "--remote-debugging-port=$Port", "--user-data-dir=`"$profileDir`"",
    '--no-first-run', '--no-default-browser-check', '--start-minimized'
  )
  if ($Soak) {
    # Silent, starting a film without a click, and running at full speed although nobody sees it:
    # timers, the renderer and media are never slowed for a window in the background. No window
    # at start (a Chrome that starts with one takes the foreground, minimized or not): the tab
    # loop below opens the first one in the background, beside the screen (New-SoakTab).
    $chromeArgs += @(
      '--no-startup-window', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows', '--disable-background-media-suspend'
    )
  }
  # Without this a window covered by another one counts as hidden, and a site's countdown
  # before a film stops until the window is uncovered.
  $chromeArgs += @('--disable-features=CalculateNativeWinOcclusion')
  if (-not $Soak) { $chromeArgs += $Origin }
  Start-Process -FilePath $chrome -WindowStyle Minimized -ArgumentList $chromeArgs
  while (-not (Test-Chrome)) {
    if ((Get-Date) -gt $deadline) { Fail 'chrome_not_reachable' "nothing answers on port $Port" }
    Start-Sleep -Milliseconds 500
  }
}

if ($CloseOtherTabs) {
  Get-Targets | Where-Object { $_.type -eq 'page' -and $_.url -notmatch '^(chrome|about|devtools):' -and (Get-HostOf $_.url) -ne $originHost } | ForEach-Object {
    try { Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/close/$($_.id)" -TimeoutSec 3 | Out-Null } catch { }
  }
}

if ($CloseHosts) {
  $closing = @($CloseHosts.Split(',') | ForEach-Object { $_.Trim().ToLower() } | Where-Object { $_ -and $_ -ne $originHost })
  Get-Targets | Where-Object { $_.type -eq 'page' -and ($closing -contains (Get-HostOf $_.url).ToLower()) } | ForEach-Object {
    try { Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/close/$($_.id)" -TimeoutSec 3 | Out-Null } catch { }
  }
}

# A tab on the site, loaded far enough to have a title; open one when there is none.
$tab = $null
$opened = $false
$openedId = ''
$reopened = $false
$started = Get-Date
while (-not $tab) {
  $onSite = @(Get-Targets | Where-Object { $_.type -eq 'page' -and (Get-HostOf $_.url) -eq $originHost })
  $tab = $onSite | Where-Object { $_.title -and $_.title -ne $_.url -and $_.title -notmatch '^Just a moment' -and $_.title -ne $originHost } | Select-Object -First 1
  if ($tab) { break }
  if ($onSite.Count -eq 0 -and -not $opened) {
    $openedId = (New-SiteTab).id
    $opened = $true
  }
  # The site moved: the tab opened on its address loaded on another host. The answer says where,
  # and the caller decides whether that host is the same site (idlix moves from z2 to z3 this way).
  if ($onSite.Count -eq 0 -and $openedId) {
    $mine = Get-Targets | Where-Object { $_.id -eq $openedId } | Select-Object -First 1
    if ($mine -and $mine.url -match '^https?://') {
      $landed = Get-HostOf $mine.url
      if ($landed -and $landed -ne $originHost -and $mine.title -and $mine.title -ne $mine.url -and $mine.title -notmatch '^Just a moment' -and $mine.title -ne $landed) {
        Fail 'moved' ("{0}://{1}" -f ([Uri]$mine.url).Scheme, ([Uri]$mine.url).Authority)
      }
    }
  }
  # A tab left on Chrome's own error page (the site did not answer when it was opened) never
  # loads by waiting: after a while it is closed and the site is opened once more. This is what
  # lets a second try get through once the network reaches the site again.
  if ($onSite.Count -gt 0 -and -not $reopened -and (Get-Date) -gt $started.AddSeconds(10)) {
    $onSite | ForEach-Object { try { Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/close/$($_.id)" -TimeoutSec 3 | Out-Null } catch { } }
    $openedId = (New-SiteTab).id
    $reopened = $true
  }
  if ((Get-Date) -gt $deadline) { Fail 'no_tab' "no loaded tab on $originHost" }
  Start-Sleep -Milliseconds 500
}

# The tab's window exists now: it is kept beside the screen before anything runs in it.
if ($Soak) { Set-SoakWindow $soakBounds }

$js = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($JsB64))
$cts = New-Object System.Threading.CancellationTokenSource
$cts.CancelAfter([Math]::Max(5, [int]($deadline - (Get-Date)).TotalSeconds) * 1000)
$script:nextId = 0

function Open-Socket([string]$url) {
  $socket = New-Object System.Net.WebSockets.ClientWebSocket
  $socket.ConnectAsync([Uri]$url, $cts.Token).Wait()
  return $socket
}

# Sends one DevTools call and returns its reply as text; events (no id) are skipped.
function Invoke-Cdp($socket, [string]$method, $params) {
  $script:nextId++
  $id = $script:nextId
  $msg = @{ id = $id; method = $method; params = $params } | ConvertTo-Json -Depth 6 -Compress
  $bytes = [Text.Encoding]::UTF8.GetBytes($msg)
  $socket.SendAsync((New-Object System.ArraySegment[byte] -ArgumentList @(, $bytes)), 'Text', $true, $cts.Token).Wait()
  $buf = New-Object byte[] 65536
  while ($true) {
    $ms = New-Object IO.MemoryStream
    do {
      $seg = New-Object System.ArraySegment[byte] -ArgumentList @(, $buf)
      $r = $socket.ReceiveAsync($seg, $cts.Token)
      $r.Wait()
      $ms.Write($buf, 0, $r.Result.Count)
    } while (-not $r.Result.EndOfMessage)
    $text = [Text.Encoding]::UTF8.GetString($ms.ToArray())
    if ($text.StartsWith("{`"id`":$id,")) { return $text }
  }
}

# userGesture: a click made by the expression counts as the user's, so a video may start with sound.
function Invoke-Expression-In($socket, [string]$expression) {
  return Invoke-Cdp $socket 'Runtime.evaluate' @{ expression = $expression; awaitPromise = $true; returnByValue = $true; userGesture = $true }
}

try {
  $page = Open-Socket $tab.webSocketDebuggerUrl
  if ($Show) {
    $window = (Invoke-Cdp $page 'Browser.getWindowForTarget' @{}) | ConvertFrom-Json
    Invoke-Cdp $page 'Browser.setWindowBounds' @{ windowId = $window.result.windowId; bounds = @{ windowState = 'normal' } } | Out-Null
    Invoke-Cdp $page 'Page.bringToFront' @{} | Out-Null
    # The page keeps behaving as focused when the user clicks into another window.
    Invoke-Cdp $page 'Emulation.setFocusEmulationEnabled' @{ enabled = $true } | Out-Null
    # A window behind another one may count as hidden, so it has to be the foreground window.
    # The browser process is the one without a --type argument; the profile is matched as text.
    $browser = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" |
      Where-Object { $_.CommandLine -match [regex]::Escape($ProfileName) -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
    if ($browser) {
      $shell = New-Object -ComObject WScript.Shell
      # Windows lets a background program take the foreground only right after a key press; a
      # bare Alt is the usual one.
      $shell.SendKeys('%')
      $shell.AppActivate($browser.ProcessId) | Out-Null
      Start-Sleep -Milliseconds 300
    }
    # Full screen comes last, on the window that is already in front. Windows hides its taskbar
    # only while the foreground window covers the screen; going full screen first left Chrome's
    # "To exit full screen" bubble as the window AppActivate picked, and the taskbar stayed.
    if ($WindowState -ne 'normal') {
      Invoke-Cdp $page 'Browser.setWindowBounds' @{ windowId = $window.result.windowId; bounds = @{ windowState = $WindowState } } | Out-Null
    }
  }
  if ($FrameMatch) {
    $frame = Get-Targets | Where-Object { $_.type -eq 'iframe' -and $_.url -match $FrameMatch } | Select-Object -First 1
    if (-not $frame) { Fail 'no_frame' "no embedded frame matches $FrameMatch" }
    $text = Invoke-Expression-In (Open-Socket $frame.webSocketDebuggerUrl) $js
  } else {
    $text = Invoke-Expression-In $page $js
    # An expression that answers { click: { x, y } } asks for a real mouse click at that point of
    # the page. It reaches a player inside a frame from another host, which script cannot.
    $click = ($text | ConvertFrom-Json).result.result.value.click
    if ($click) {
      foreach ($type in 'mouseMoved', 'mousePressed', 'mouseReleased') {
        Invoke-Cdp $page 'Input.dispatchMouseEvent' @{ type = $type; x = [int]$click.x; y = [int]$click.y; button = 'left'; buttons = 1; clickCount = 1 } | Out-Null
      }
    }
  }
} catch {
  Fail 'cdp_failed' $_.Exception.GetBaseException().Message
}
Write-Output $text
