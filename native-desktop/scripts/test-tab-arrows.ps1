param(
  [string]$Exe = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'NeelBrowser-Portable.exe')
)

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName Microsoft.VisualBasic
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NeelArrowWin32 {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
}
'@

[void][NeelArrowWin32]::SetProcessDPIAware()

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
  $handle = [IntPtr]$window.Current.NativeWindowHandle
  [void][NeelArrowWin32]::ShowWindow($handle, 9)
  [NeelArrowWin32]::SwitchToThisWindow($handle, $true)
  [NeelArrowWin32]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [NeelArrowWin32]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  [void][NeelArrowWin32]::SetForegroundWindow($handle)
  Start-Sleep -Milliseconds 250
  if ([NeelArrowWin32]::GetForegroundWindow() -eq $handle) { return $true }

  [Microsoft.VisualBasic.Interaction]::AppActivate($processId)
  Start-Sleep -Milliseconds 250
  return [NeelArrowWin32]::GetForegroundWindow() -eq $handle
}

function Find-Button($window, [string]$name) {
  $and = New-Object System.Windows.Automation.AndCondition(
    (New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
      [System.Windows.Automation.ControlType]::Button)),
    (New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::NameProperty,
      $name))
  )
  return $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $and)
}

function Invoke-Button($button) {
  if (-not $button) { return }
  $pattern = $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
  $pattern.Invoke()
}

function Hold-Button($button, [int]$milliseconds) {
  if (-not $button) { throw 'Cannot hold a missing button.' }
  $rect = $button.Current.BoundingRectangle
  $x = [int](($rect.Left + $rect.Right) / 2)
  $y = [int](($rect.Top + $rect.Bottom) / 2)
  [void][NeelArrowWin32]::SetCursorPos($x, $y)
  [NeelArrowWin32]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds $milliseconds
  [NeelArrowWin32]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 300
}

if (-not (Test-Path -LiteralPath $Exe)) { throw "Executable not found: $Exe" }
$exePath = (Resolve-Path -LiteralPath $Exe).Path

$proc = $null
try {
  $proc = Start-Process -FilePath $exePath -PassThru
  Start-Sleep -Seconds 8
  $proc.Refresh()
  if ($proc.HasExited) { throw "Neel Browser exited immediately with code $($proc.ExitCode)" }

  $window = Get-MainWindow $proc.Id
  if (-not (Focus-MainWindow $window $proc.Id)) { throw 'Could not focus Neel Browser' }

  # Pin a narrow window so 16 tabs overflow by more than one tab width;
  # otherwise a single scroll step can legitimately reach the end.
  $handle = [IntPtr]$window.Current.NativeWindowHandle
  [void][NeelArrowWin32]::SetWindowPos($handle, [IntPtr]::Zero, 0, 0, 900, 700, 0x0014)
  Start-Sleep -Milliseconds 800

  for ($i = 0; $i -lt 16; $i++) {
    [System.Windows.Forms.SendKeys]::SendWait('^t')
    Start-Sleep -Milliseconds 250
  }
  Start-Sleep -Seconds 2

  function Get-Status([string]$stage) {
    [PSCustomObject]@{
      Stage = $stage
      LeftArrow = [bool](Find-Button $window 'Scroll tabs left')
      RightArrow = [bool](Find-Button $window 'Scroll tabs right')
    }
  }

  $results = @()

  $initialLeft = Find-Button $window 'Scroll tabs left'
  if ($initialLeft) { Hold-Button $initialLeft 2500 }
  $results += Get-Status 'After resetting to first tab'

  $right = Find-Button $window 'Scroll tabs right'
  if (-not $right) { throw 'Right arrow did not appear with many tabs open.' }
  Invoke-Button $right
  Start-Sleep -Milliseconds 400
  $results += Get-Status 'After one right click'

  $right = Find-Button $window 'Scroll tabs right'
  if (-not $right) { throw 'Right arrow vanished after one click, before hold.' }
  Hold-Button $right 2500
  $results += Get-Status 'After holding right to end'

  $left = Find-Button $window 'Scroll tabs left'
  if (-not $left) { throw 'Left arrow did not appear after holding right.' }
  Hold-Button $left 2500
  $results += Get-Status 'After holding left to start'

  $results | Format-Table -AutoSize

  if ($results[0].LeftArrow -or -not $results[0].RightArrow) {
    throw 'Right arrow did not appear at the first tab with many tabs open.'
  }
  if (-not $results[1].LeftArrow -or -not $results[1].RightArrow) {
    throw 'A single right click did not scroll exactly one step.'
  }
  if ($results[2].RightArrow -or -not $results[2].LeftArrow) {
    throw 'Holding right did not reach the last tab.'
  }
  if ($results[3].LeftArrow -or -not $results[3].RightArrow) {
    throw 'Holding left did not reach the first tab.'
  }
}
finally {
  if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
}
