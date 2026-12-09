param(
  [string]$Exe = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'NeelBrowser-Portable.exe'),
  [string[]]$Urls = @(),
  [int]$LoadWaitSeconds = 8
)

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName Microsoft.VisualBasic
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NeelSmokeWin32 {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
}
'@

$sentinel = 'NEEL_SMOKE_SENTINEL'

function Get-MainWindow([int]$processId) {
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $condition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ProcessIdProperty,
    $processId
  )
  $windows = @($root.FindAll([System.Windows.Automation.TreeScope]::Children, $condition))
  foreach ($window in $windows) {
    if ($window.Current.Name -eq 'Neel Browser') { return $window }
  }
  if ($windows.Count -gt 0) { return $windows[0] }
  return $null
}

function Focus-MainWindow($window, [int]$processId) {
  if (-not $window) { return $false }
  $mainHandle = [IntPtr]$window.Current.NativeWindowHandle
  if ($mainHandle -eq [IntPtr]::Zero) { return $false }

  [NeelSmokeWin32]::ShowWindow($mainHandle, 9) | Out-Null
  [NeelSmokeWin32]::SwitchToThisWindow($mainHandle, $true)

  # A short ALT pulse releases Windows' foreground lock for automated runs.
  [NeelSmokeWin32]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [NeelSmokeWin32]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 100
  [NeelSmokeWin32]::SetForegroundWindow($mainHandle) | Out-Null
  Start-Sleep -Milliseconds 300
  if ([NeelSmokeWin32]::GetForegroundWindow() -eq $mainHandle) { return $true }

  [Microsoft.VisualBasic.Interaction]::AppActivate($processId)
  [NeelSmokeWin32]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [NeelSmokeWin32]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 100
  [NeelSmokeWin32]::SetForegroundWindow($mainHandle) | Out-Null
  Start-Sleep -Milliseconds 200
  return [NeelSmokeWin32]::GetForegroundWindow() -eq $mainHandle
}

# Locate the address bar through UI Automation instead of hardcoded pixel
# offsets: the window can be restored at any position, and the toolbar row is
# not always at a fixed distance from the top of the window.
# The native child WebView makes the full descendant tree large, so search by
# Name only (cheap) and retry: the first UIA call after launch can time out
# while the WebView2 automation peer is still initializing.
# The whole native UI (including the address bar) is rendered inside a
# WebView2, so walking the full UIA descendant tree is slow once real pages
# are loaded. Find the address bar ONCE on the fresh new-tab page, then cache
# both the element and its screen rectangle; afterwards interact via the
# cached rectangle/element and only re-walk the tree as a last resort.
function Find-AddressBar($window) {
  if (-not $window) { return $null }
  if ($script:addressBarCache) {
    try {
      if ($script:addressBarCache.Current.Name -eq 'Address and search bar') { return $script:addressBarCache }
    } catch {
      $script:addressBarCache = $null
    }
  }
  $nameCondition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::NameProperty,
    'Address and search bar')
  for ($attempt = 1; $attempt -le 3; $attempt++) {
    try {
      $matches = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, $nameCondition)
      foreach ($m in $matches) {
        if ($m.Current.ControlType -eq [System.Windows.Automation.ControlType]::Edit) {
          $script:addressBarCache = $m
          return $m
        }
      }
      return $null
    } catch {
      if ($attempt -eq 3) { return $null }
      Start-Sleep -Milliseconds 1000
    }
  }
  return $null
}

function Get-AddressBarRect($window) {
  if ($script:addressBarRect) { return $script:addressBarRect }
  $edit = Find-AddressBar $window
  if (-not $edit) { return $null }
  $script:addressBarRect = $edit.Current.BoundingRectangle
  return $script:addressBarRect
}

function Click-AddressBar($window) {
  $rect = Get-AddressBarRect $window
  if (-not $rect) { return $false }
  $x = [int](($rect.Left + $rect.Right) / 2)
  $y = [int](($rect.Top + $rect.Bottom) / 2)
  [void][NeelSmokeWin32]::SetCursorPos($x, $y)
  [NeelSmokeWin32]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
  [NeelSmokeWin32]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 150
  $edit = Find-AddressBar $window
  if ($edit) {
    try { $edit.SetFocus() } catch { }
    Start-Sleep -Milliseconds 150
  }
  return $true
}

function Read-AddressBar($window) {
  $edit = Find-AddressBar $window
  if (-not $edit) { return '' }
  try {
    $pattern = $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    return [string]$pattern.Current.Value
  } catch {
    return ''
  }
}

# Read the address bar through select-all + copy, which only needs keyboard
# focus (UIA ValuePattern reads can go stale when React re-renders the bar).
function Copy-Address($window, [int]$processId) {
  if (-not (Focus-MainWindow $window $processId)) { return '' }
  if (-not (Click-AddressBar $window)) { return '' }
  [System.Windows.Forms.Clipboard]::SetText($sentinel)
  [System.Windows.Forms.SendKeys]::SendWait('^a')
  [System.Windows.Forms.SendKeys]::SendWait('^c')
  Start-Sleep -Milliseconds 250
  $copied = ([string][System.Windows.Forms.Clipboard]::GetText()).Trim()
  if ($copied -eq $sentinel) { return '' }
  return $copied
}

function Send-Url([string]$url, $window, [int]$processId) {
  if (-not (Focus-MainWindow $window $processId)) { return $false }
  if (-not (Click-AddressBar $window)) { return $false }

  [System.Windows.Forms.Clipboard]::SetText($url)
  [System.Windows.Forms.SendKeys]::SendWait('^a')
  [System.Windows.Forms.SendKeys]::SendWait('^v')
  Start-Sleep -Milliseconds 250

  [System.Windows.Forms.Clipboard]::SetText($sentinel)
  [System.Windows.Forms.SendKeys]::SendWait('^a')
  [System.Windows.Forms.SendKeys]::SendWait('^c')
  Start-Sleep -Milliseconds 250
  $typed = ([string][System.Windows.Forms.Clipboard]::GetText()).Trim()
  $script:lastTyped = $typed
  if ($typed -ne $url) { return $false }

  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  return $true
}

function Test-AddressMatch([string]$address, [string]$expected) {
  if ([string]::IsNullOrWhiteSpace($address)) {
    return $expected -eq 'neel://newtab'
  }
  if ($address -eq $expected) { return $true }
  if ($expected -notmatch '^https?://') { return $false }

  $expectedUri = $null
  if (-not [Uri]::TryCreate($expected, [UriKind]::Absolute, [ref]$expectedUri)) { return $false }
  $actualUri = $null
  if (-not [Uri]::TryCreate($address, [UriKind]::Absolute, [ref]$actualUri)) { return $false }
  return $actualUri.Scheme -eq $expectedUri.Scheme -and
    $actualUri.Host -eq $expectedUri.Host -and
    $actualUri.AbsolutePath.TrimEnd('/') -eq $expectedUri.AbsolutePath.TrimEnd('/')
}

$defaultUrls = @(
  'neel://newtab',
  'neel://settings',
  'neel://bookmarks',
  'neel://history',
  'neel://downloads',
  'https://example.com',
  'https://www.wikipedia.org',
  'https://github.com',
  'https://www.google.com',
  'https://www.youtube.com'
)

# Accept both -Urls a b c and -Urls "a,b,c" (command-line friendly).
if ($Urls.Count -eq 1 -and $Urls[0] -match ',') { $Urls = $Urls[0] -split ',' | ForEach-Object { $_.Trim() } }
$urls = if ($Urls.Count -gt 0) { $Urls } else { $defaultUrls }

if (-not (Test-Path -LiteralPath $Exe)) {
  throw "Executable not found: $Exe"
}

$proc = $null
$webviewPids = @()
try {
  # Make sure no leftover instance from a previous run confuses UIA lookups.
  Get-Process -Name 'neel-browser' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1

  $proc = Start-Process -FilePath $Exe -PassThru
  Start-Sleep -Seconds 10
  $proc.Refresh()
  if ($proc.HasExited) { throw "Neel Browser exited immediately with code $($proc.ExitCode)" }

  $window = Get-MainWindow $proc.Id
  if (-not $window) { throw 'Neel Browser main window was not found.' }
  Focus-MainWindow $window $proc.Id | Out-Null
  Start-Sleep -Milliseconds 500

  # Prime the address-bar cache while the new-tab page is still light.
  $prime = Find-AddressBar $window
  if ($prime) { $script:addressBarRect = $prime.Current.BoundingRectangle }
  Write-Host "Address bar located: $($null -ne $prime)"

  # Warm-up navigation so the first real case is not a startup race.
  if ($prime) {
    $null = Send-Url 'neel://newtab' $window $proc.Id
    Start-Sleep -Seconds 2
  }

  $results = @()
  foreach ($url in $urls) {
    Write-Host "Testing $url ..."
    $proc.Refresh()
    $window = Get-MainWindow $proc.Id
    $inputSent = Send-Url $url $window $proc.Id
    if (-not $inputSent) {
      # Focus can be lost on the first interaction after launch; retry once.
      Start-Sleep -Seconds 1
      $window = Get-MainWindow $proc.Id
      $inputSent = Send-Url $url $window $proc.Id
    }
    Start-Sleep -Seconds $LoadWaitSeconds
    $proc.Refresh()
    $window = Get-MainWindow $proc.Id
    $address = Copy-Address $window $proc.Id
    if ([string]::IsNullOrWhiteSpace($address) -and $url -ne 'neel://newtab') {
      # Clipboard read can miss if focus slipped; retry once.
      Start-Sleep -Seconds 1
      $window = Get-MainWindow $proc.Id
      $address = Copy-Address $window $proc.Id
    }
    $addressMatch = $inputSent -and (Test-AddressMatch $address $url)
    $passed = (-not $proc.HasExited) -and $addressMatch
    Write-Host "  -> passed=$passed inputSent=$inputSent address='$address'"

    $results += [PSCustomObject]@{
      Url         = $url
      Passed      = $passed
      InputSent   = $inputSent
      Typed       = $script:lastTyped
      AddressBar  = $address
    }
  }

  $results | Format-Table -AutoSize
  $failed = @($results | Where-Object { -not $_.Passed }).Count
  if ($failed -gt 0) { throw "$failed smoke test case(s) failed" }
}
finally {
  if ($proc) {
    $webviewPids = @(Get-Process -Name msedgewebview2 -ErrorAction SilentlyContinue |
      Where-Object { $_.StartTime -ge $proc.StartTime.AddSeconds(-2) } |
      Select-Object -ExpandProperty Id)
    if (-not $proc.HasExited) { $null = $proc.CloseMainWindow() }
    Start-Sleep -Seconds 2
    $proc.Refresh()
    if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
    foreach ($webviewId in $webviewPids) {
      $p = Get-Process -Id $webviewId -ErrorAction SilentlyContinue
      if ($p -and $p.ProcessName -eq 'msedgewebview2') {
        Stop-Process -Id $webviewId -Force -ErrorAction SilentlyContinue
      }
    }
  }
}
