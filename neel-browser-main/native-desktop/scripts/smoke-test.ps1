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

function Click-AddressBar($window) {
  if (-not $window) { return $false }
  $mainHandle = [IntPtr]$window.Current.NativeWindowHandle
  $rect = New-Object NeelSmokeWin32+RECT
  if (-not [NeelSmokeWin32]::GetWindowRect($mainHandle, [ref]$rect)) { return $false }

  $x = [int](($rect.Left + $rect.Right) / 2)
  $y = $rect.Top + 100
  [void][NeelSmokeWin32]::SetCursorPos($x, $y)
  [NeelSmokeWin32]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
  [NeelSmokeWin32]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 150
  return $true
}

function Copy-Address($window, [int]$processId) {
  if (-not (Focus-MainWindow $window $processId)) { return '' }
  if (-not (Click-AddressBar $window)) { return '' }
  [System.Windows.Forms.Clipboard]::SetText($sentinel)
  [System.Windows.Forms.SendKeys]::SendWait('^a')
  [System.Windows.Forms.SendKeys]::SendWait('^c')
  Start-Sleep -Milliseconds 200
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
  Start-Sleep -Milliseconds 200
  $typed = ([string][System.Windows.Forms.Clipboard]::GetText()).Trim()
  $script:lastTyped = $typed
  if ($typed -ne $url) { return $false }

  [System.Windows.Forms.Clipboard]::SetText($url)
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

$urls = if ($Urls.Count -gt 0) { $Urls } else { $defaultUrls }

if (-not (Test-Path -LiteralPath $Exe)) {
  throw "Executable not found: $Exe"
}

$proc = $null
$webviewPids = @()
try {
  $proc = Start-Process -FilePath $Exe -PassThru
  Start-Sleep -Seconds 8
  $proc.Refresh()
  if ($proc.HasExited) { throw "Neel Browser exited immediately with code $($proc.ExitCode)" }

  $window = Get-MainWindow $proc.Id
  if (-not $window) { throw 'Neel Browser main window was not found.' }
  Focus-MainWindow $window $proc.Id | Out-Null
  Start-Sleep -Milliseconds 500

  $results = @()
  foreach ($url in $urls) {
    $proc.Refresh()
    $window = Get-MainWindow $proc.Id
    $inputSent = Send-Url $url $window $proc.Id
    Start-Sleep -Seconds $LoadWaitSeconds
    $proc.Refresh()
    $window = Get-MainWindow $proc.Id
    $address = Copy-Address $window $proc.Id
    $addressMatch = $inputSent -and (Test-AddressMatch $address $url)
    $passed = (-not $proc.HasExited) -and $addressMatch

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
