param(
  [string]$Exe = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'NeelBrowser-Portable.exe'),
  [string]$ResultsCsv = (Join-Path $env:TEMP 'neel-edge-results.csv'),
  [string]$LogFile = (Join-Path $env:TEMP 'neel-edge-log.txt')
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName Microsoft.VisualBasic
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NeelEdgeWin32 {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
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
[void][NeelEdgeWin32]::SetProcessDPIAware()
$sentinel = 'NEEL_EDGE_SENTINEL'
function Write-Log([string]$message) {
  $line = "$(Get-Date -Format 'o') $message"
  [System.IO.File]::AppendAllText($LogFile, "$line`r`n")
  Write-Host $line
}
function Convert-CsvField([string]$value) {
  if ($null -eq $value) { return '""' }
  '"' + $value.Replace('"', '""') + '"'
}
function Add-Result([string]$scenario, [bool]$passed, [string]$detail) {
  $line = @((Convert-CsvField $scenario), (Convert-CsvField $passed), (Convert-CsvField $detail)) -join ','
  [System.IO.File]::AppendAllText($ResultsCsv, "$line`r`n")
}
function Set-ClipboardText([string]$value) {
  for ($i = 0; $i -lt 5; $i++) {
    try { [System.Windows.Forms.Clipboard]::SetText($value); return $true } catch { Start-Sleep -Milliseconds 120 }
  }
  return $false
}
function Get-ClipboardText {
  for ($i = 0; $i -lt 5; $i++) {
    try { return [string][System.Windows.Forms.Clipboard]::GetText() } catch { Start-Sleep -Milliseconds 120 }
  }
  return ''
}
function Get-MainWindow([int]$processId) {
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $condition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $processId)
  $windows = @($root.FindAll([System.Windows.Automation.TreeScope]::Children, $condition))
  foreach ($window in $windows) { if ($window.Current.Name -eq 'Neel Browser') { return $window } }
  if ($windows.Count -gt 0) { return $windows[0] }
  return $null
}
function Focus-MainWindow($window, [int]$processId) {
  if (-not $window) { return $false }
  $handle = [IntPtr]$window.Current.NativeWindowHandle
  [void][NeelEdgeWin32]::ShowWindow($handle, 9)
  [NeelEdgeWin32]::SwitchToThisWindow($handle, $true)
  [NeelEdgeWin32]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [NeelEdgeWin32]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 80
  [void][NeelEdgeWin32]::SetForegroundWindow($handle)
  Start-Sleep -Milliseconds 160
  if ([NeelEdgeWin32]::GetForegroundWindow() -eq $handle) { return $true }
  [Microsoft.VisualBasic.Interaction]::AppActivate($processId)
  [NeelEdgeWin32]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [NeelEdgeWin32]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 80
  return [NeelEdgeWin32]::GetForegroundWindow() -eq $handle
}
function Click-AddressBar($window) {
  if (-not $window) { return $false }
  $handle = [IntPtr]$window.Current.NativeWindowHandle
  $rect = New-Object NeelEdgeWin32+RECT
  if (-not [NeelEdgeWin32]::GetWindowRect($handle, [ref]$rect)) { return $false }
  $x = [int](($rect.Left + $rect.Right) / 2)
  $y = $rect.Top + 100
  [void][NeelEdgeWin32]::SetCursorPos($x, $y)
  [NeelEdgeWin32]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
  [NeelEdgeWin32]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 100
  return $true
}
function Send-Url([string]$url, $window, [int]$processId) {
  if (-not (Focus-MainWindow $window $processId)) { return $false }
  if (-not (Click-AddressBar $window)) { return $false }
  if (-not (Set-ClipboardText $url)) { return $false }
  [System.Windows.Forms.SendKeys]::SendWait('^a')
  [System.Windows.Forms.SendKeys]::SendWait('^v')
  Start-Sleep -Milliseconds 160
  [void](Set-ClipboardText $sentinel)
  [System.Windows.Forms.SendKeys]::SendWait('^a')
  [System.Windows.Forms.SendKeys]::SendWait('^c')
  Start-Sleep -Milliseconds 100
  $typed = (Get-ClipboardText).Trim()
  if ($typed -ne $url) { return $false }
  if (-not (Set-ClipboardText $url)) { return $false }
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  return $true
}
function Copy-Address($window, [int]$processId) {
  if (-not (Focus-MainWindow $window $processId)) { return '' }
  if (-not (Click-AddressBar $window)) { return '' }
  [void](Set-ClipboardText $sentinel)
  [System.Windows.Forms.SendKeys]::SendWait('^a')
  [System.Windows.Forms.SendKeys]::SendWait('^c')
  Start-Sleep -Milliseconds 100
  $copied = (Get-ClipboardText).Trim()
  if ($copied -eq $sentinel) { return '' }
  return $copied
}
function Find-TabStrip($window) {
  $condition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::NameProperty, 'Browser tabs')
  try {
    return $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
  } catch {
    return $null
  }
}
function Find-ElementInScope($root, [string]$name) {
  if (-not $root) { return $null }
  $condition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::NameProperty, $name)
  try {
    return $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
  } catch {
    return $null
  }
}
function Find-ButtonInScope($root, [string]$name) {
  if (-not $root) { return $null }
  $and = New-Object System.Windows.Automation.AndCondition(
    (New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
      [System.Windows.Automation.ControlType]::Button)),
    (New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::NameProperty, $name))
  )
  try {
    return $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $and)
  } catch {
    return $null
  }
}
function Find-Element($window, [string]$name) {
  $found = Find-ElementInScope (Find-TabStrip $window) $name
  if ($found) { return $found }
  return Find-ElementInScope $window $name
}
function Find-Button($window, [string]$name) {
  $found = Find-ButtonInScope (Find-TabStrip $window) $name
  if ($found) { return $found }
  return Find-ButtonInScope $window $name
}
function Find-ElementByPrefix($window, [string]$prefix) {
  $root = Find-TabStrip $window
  if (-not $root) { $root = $window }
  $condition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Button)
  try {
    $elements = @($root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition))
  } catch {
    return $null
  }
  foreach ($element in $elements) {
    if ($element.Current.Name.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { return $element }
  }
  return $null
}
function Invoke-Button($button) {
  if (-not $button) { return $false }
  try {
    $pattern = $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
    $pattern.Invoke()
    return $true
  } catch { return $false }
}
function Get-ButtonX($button) {
  if (-not $button) { return -1 }
  $rect = $button.Current.BoundingRectangle
  return [int](($rect.Left + $rect.Right) / 2)
}
function Get-ButtonY($button) {
  if (-not $button) { return -1 }
  $rect = $button.Current.BoundingRectangle
  return [int](($rect.Top + $rect.Bottom) / 2)
}
function Get-KeyVk([string]$key) {
  switch ($key.ToLowerInvariant()) {
    't' { return 0x54 }
    'n' { return 0x4E }
    's' { return 0x53 }
    'm' { return 0x4D }
    'b' { return 0x42 }
    '0' { return 0x30 }
    '=' { return 0xBB }
    '-' { return 0xBD }
    default { return 0 }
  }
}
function Send-Keys($window, [int]$processId, [string]$keys) {
  if (-not (Focus-MainWindow $window $processId)) { return $false }
  if (-not (Click-AddressBar $window)) { return $false }

  $ctrl = $false
  $shift = $false
  $alt = $false
  $index = 0
  while ($index -lt $keys.Length) {
    $token = $keys[$index]
    if ($token -eq '^') { $ctrl = $true; $index++; continue }
    if ($token -eq '+') { $shift = $true; $index++; continue }
    if ($token -eq '%') { $alt = $true; $index++; continue }
    break
  }
  $vk = Get-KeyVk $keys.Substring($index)
  if ($vk -eq 0) { return $false }

  if ($ctrl) { [NeelEdgeWin32]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero) }
  if ($shift) { [NeelEdgeWin32]::keybd_event(0x10, 0, 0, [UIntPtr]::Zero) }
  if ($alt) { [NeelEdgeWin32]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero) }
  [NeelEdgeWin32]::keybd_event([byte]$vk, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 40
  [NeelEdgeWin32]::keybd_event([byte]$vk, 0, 2, [UIntPtr]::Zero)
  if ($alt) { [NeelEdgeWin32]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero) }
  if ($shift) { [NeelEdgeWin32]::keybd_event(0x10, 0, 2, [UIntPtr]::Zero) }
  if ($ctrl) { [NeelEdgeWin32]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero) }
  Start-Sleep -Milliseconds 220
  return $true
}

if (-not (Test-Path -LiteralPath $Exe)) { throw "Executable not found: $Exe" }
[System.IO.File]::WriteAllText($ResultsCsv, "scenario,passed,detail`r`n")
[System.IO.File]::WriteAllText($LogFile, '')
Write-Log "Starting edge-case run: $Exe"

$cases = @(
  @{ Name='javascript-scheme'; Url='javascript:alert(1)'; Rule='search' },
  @{ Name='data-scheme'; Url='data:text/html,<script>alert(1)</script>'; Rule='search' },
  @{ Name='file-scheme'; Url='file:///C:/Windows/win.ini'; Rule='search' },
  @{ Name='loopback-ip'; Url='http://127.0.0.1:9/'; Rule='private' },
  @{ Name='localhost'; Url='http://localhost:9/'; Rule='private' },
  @{ Name='metadata-ip'; Url='http://169.254.169.254/latest/meta-data/'; Rule='private' },
  @{ Name='http-port-80'; Url='http://example.com:80/'; Rule='https' },
  @{ Name='fragment'; Url='https://example.com/#frag'; Rule='fragment' },
  @{ Name='overlong-url'; Url=('https://example.com/' + ('a' * 9000)); Rule='alive' },
  @{ Name='unicode-host'; Url='https://éxample.test/'; Rule='alive' },
  @{ Name='userinfo-host'; Url='https://user:pass@example.com/'; Rule='alive' },
  @{ Name='uppercase-scheme'; Url='HTTP://EXAMPLE.COM'; Rule='alive' }
)

$proc = $null
$passedCount = 0
$failedCount = 0
try {
  $proc = Start-Process -FilePath $Exe -PassThru
  $startedAt = $proc.StartTime
  Start-Sleep -Seconds 8
  $proc.Refresh()
  if ($proc.HasExited) { throw "Browser exited immediately with code $($proc.ExitCode)" }
  $window = Get-MainWindow $proc.Id
  if (-not $window) { throw 'Main window not found.' }
  [void](Focus-MainWindow $window $proc.Id)

  foreach ($case in $cases) {
    $script:lastTyped = ''
    $inputSent = $false
    for ($sendAttempt = 1; $sendAttempt -le 2 -and -not $inputSent; $sendAttempt++) {
      $inputSent = Send-Url $case.Url $window $proc.Id
      if (-not $inputSent) {
        Start-Sleep -Milliseconds 400
        $window = Get-MainWindow $proc.Id
      }
    }
    Start-Sleep -Milliseconds 900
    $address = Copy-Address $window $proc.Id
    $proc.Refresh()
    $alive = -not $proc.HasExited
    $detail = "typed=$inputSent address=$address"
    $passed = $false
    if ($alive -and $inputSent -and -not [string]::IsNullOrWhiteSpace($address)) {
      switch ($case.Rule) {
        'search' {
          $passed = -not ($address -match '^(javascript|data|file):')
          $detail += ' rule=no-unsafe-scheme'
        }
        'private' {
          $expected = ([Uri]$case.Url).Host
          $passed = $address -match [regex]::Escape($expected)
          $detail += " rule=host:$expected"
        }
        'https' {
          $passed = $address.StartsWith('https://', [StringComparison]::OrdinalIgnoreCase) -and
            ($address -notmatch '^https://[^/]+:80(/|$)')
          $detail += ' rule=https-no-stale-port'
        }
        'fragment' {
          $passed = $address.Contains('#frag')
          $detail += ' rule=fragment'
        }
        default {
          $passed = $true
          $detail += ' rule=alive'
        }
      }
    }
    if ($passed) { $passedCount++ } else { $failedCount++ }
    Add-Result $case.Name $passed $detail
    Write-Log "$(if ($passed) {'PASS'} else {'FAIL'}) $($case.Name): $detail"
    $window = Get-MainWindow $proc.Id
  }

  $plusBefore = Get-ButtonX (Find-Button $window 'New Tab')
  $minBefore = Get-ButtonX (Find-Button $window 'Minimize window')
  $yBefore = Get-ButtonY (Find-Button $window 'New Tab')
  $newTabButton = Find-Button $window 'New Tab'
  for ($i = 0; $i -lt 12; $i++) {
    if (-not (Invoke-Button $newTabButton)) { break }
    Start-Sleep -Milliseconds 180
  }
  Start-Sleep -Seconds 2
  Write-Log "Created tabs by invoking New Tab button $i times"
  $window = Get-MainWindow $proc.Id
  $plusAfter = Get-ButtonX (Find-Button $window 'New Tab')
  $minAfter = Get-ButtonX (Find-Button $window 'Minimize window')
  $yAfter = Get-ButtonY (Find-Button $window 'New Tab')
  $tabsMoved = $plusAfter -gt ($plusBefore + 100)
  $controlsPinned = $minBefore -eq $minAfter -and $minAfter -gt 0
  $sameRow = [Math]::Abs($yBefore - $yAfter) -le 2
  Add-Result 'many-tabs-plus-moves' $tabsMoved "plusX=$plusBefore -> $plusAfter"
  Add-Result 'window-controls-pinned' $controlsPinned "minimizeX=$minBefore -> $minAfter"
  Add-Result 'tabs-stay-on-one-row' $sameRow "plusY=$yBefore -> $yAfter"
  Write-Log "Tabs: plusX=$plusBefore -> $plusAfter, minimizeX=$minBefore -> $minAfter, plusY=$yBefore -> $yAfter"
  if ($tabsMoved) { $passedCount++ } else { $failedCount++ }
  if ($controlsPinned) { $passedCount++ } else { $failedCount++ }
  if ($sameRow) { $passedCount++ } else { $failedCount++ }

  [void](Send-Keys $window $proc.Id '%s')
  Start-Sleep -Milliseconds 500
  $splitOpen = [bool](Find-Button $window 'Close this split pane')
  [void](Send-Keys $window $proc.Id '%s')
  Start-Sleep -Milliseconds 500
  $splitClosed = -not (Find-Button $window 'Close this split pane')
  Add-Result 'split-view-toggle' ($splitOpen -and $splitClosed) "opened=$splitOpen closed=$splitClosed"
  Write-Log "Split view: opened=$splitOpen closed=$splitClosed"
  if ($splitOpen -and $splitClosed) { $passedCount++ } else { $failedCount++ }

  Write-Log 'Opening private tab'
  [void](Send-Keys $window $proc.Id '^+n')
  Start-Sleep -Milliseconds 500
  $window = Get-MainWindow $proc.Id
  $privateBadge = [bool](Find-Element $window 'Private tab')
  Add-Result 'private-tab' $privateBadge "badge=$privateBadge"
  Write-Log "Private tab badge=$privateBadge"
  if ($privateBadge) { $passedCount++ } else { $failedCount++ }
  [void](Send-Keys $window $proc.Id '^w')

  [void](Send-Keys $window $proc.Id '%m')
  Start-Sleep -Milliseconds 400
  $window = Get-MainWindow $proc.Id
  $muteButton = Find-ElementByPrefix $window 'Unmute '
  $muted = [bool]$muteButton
  [void](Send-Keys $window $proc.Id '%m')
  Add-Result 'mute-toggle' $muted "unmuteButton=$muted"
  Write-Log "Mute toggle: unmuteButton=$muted"
  if ($muted) { $passedCount++ } else { $failedCount++ }

  $zoomOk = $true
  foreach ($keys in @('^=', '^-', '^0')) {
    [void](Send-Keys $window $proc.Id $keys)
    $proc.Refresh()
    if ($proc.HasExited) { $zoomOk = $false; break }
  }
  Add-Result 'zoom-shortcuts' $zoomOk "keys=plus/minus/reset"
  Write-Log "Zoom shortcuts ok=$zoomOk"
  if ($zoomOk) { $passedCount++ } else { $failedCount++ }

  Write-Log 'Opening burn dialog'
  [void](Send-Keys $window $proc.Id '%b')
  Start-Sleep -Milliseconds 500
  $window = Get-MainWindow $proc.Id
  $confirmBurn = Find-Button $window 'Confirm Burn'
  $burnOpen = [bool]$confirmBurn
  Write-Log "Burn dialog found=$burnOpen"
  if ($burnOpen) { [void](Invoke-Button $confirmBurn) }
  Start-Sleep -Seconds 3
  $window = Get-MainWindow $proc.Id
  $afterBurnAddress = Copy-Address $window $proc.Id
  $burnReset = $burnOpen -and [string]::IsNullOrWhiteSpace($afterBurnAddress)
  Add-Result 'burn-session' $burnReset "dialog=$burnOpen address=$afterBurnAddress (blank is expected on neel://newtab)"
  Write-Log "Burn session: dialog=$burnOpen address=$afterBurnAddress"
  if ($burnReset) { $passedCount++ } else { $failedCount++ }

  Write-Log "Completed: passed=$passedCount failed=$failedCount"
}
finally {
  if ($proc) {
    $webviewPids = @(Get-Process -Name msedgewebview2 -ErrorAction SilentlyContinue |
      Where-Object { $_.StartTime -ge $startedAt.AddSeconds(-2) } |
      Select-Object -ExpandProperty Id)
    if (-not $proc.HasExited) { $null = $proc.CloseMainWindow() }
    Start-Sleep -Seconds 2
    $proc.Refresh()
    if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
    foreach ($webviewId in $webviewPids) {
      Stop-Process -Id $webviewId -Force -ErrorAction SilentlyContinue
    }
  }
}
if ($failedCount -gt 0) { exit 1 }
exit 0
