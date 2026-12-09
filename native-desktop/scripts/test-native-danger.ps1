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
public static class NeelDangerWin32 {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
'@

function Get-MainWindow([int]$processId) {
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $condition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $processId)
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
  if ($handle -eq [IntPtr]::Zero) { return $false }
  [NeelDangerWin32]::ShowWindow($handle, 9) | Out-Null
  [NeelDangerWin32]::SwitchToThisWindow($handle, $true)
  [NeelDangerWin32]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [NeelDangerWin32]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 100
  [NeelDangerWin32]::SetForegroundWindow($handle) | Out-Null
  Start-Sleep -Milliseconds 300
  return [NeelDangerWin32]::GetForegroundWindow() -eq $handle
}

function Find-AddressBar($window) {
  $nameCondition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::NameProperty, 'Address and search bar')
  for ($attempt = 1; $attempt -le 3; $attempt++) {
    try {
      $matches = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, $nameCondition)
      foreach ($m in $matches) {
        if ($m.Current.ControlType -eq [System.Windows.Automation.ControlType]::Edit) { return $m }
      }
      return $null
    } catch {
      if ($attempt -eq 3) { return $null }
      Start-Sleep -Milliseconds 1000
    }
  }
  return $null
}

function Send-Url([string]$url, $window, [int]$processId) {
  if (-not (Focus-MainWindow $window $processId)) { Write-Host '  focus failed'; return $false }
  $edit = Find-AddressBar $window
  if (-not $edit) { Write-Host '  address bar not found'; return $false }
  try { $edit.SetFocus() } catch { Write-Host '  SetFocus failed' }
  Start-Sleep -Milliseconds 150
  [System.Windows.Forms.Clipboard]::SetText($url)
  [System.Windows.Forms.SendKeys]::SendWait('^a')
  [System.Windows.Forms.SendKeys]::SendWait('^v')
  Start-Sleep -Milliseconds 300
  Write-Host '  pasted, pressing enter'
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  Write-Host '  enter sent'
  return $true
}

$exePath = Join-Path $env:USERPROFILE 'Downloads\7zr.exe'
Remove-Item -LiteralPath $exePath -ErrorAction SilentlyContinue

$errLog = Join-Path $env:TEMP 'neel-danger-stderr.log'
$outLog = Join-Path $env:TEMP 'neel-danger-stdout.log'
Remove-Item $errLog, $outLog -ErrorAction SilentlyContinue

if (-not (Test-Path -LiteralPath $Exe)) { throw "Executable not found: $Exe" }

$proc = $null
try {
  Get-Process -Name 'neel-browser' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1

  $proc = Start-Process -FilePath $Exe -PassThru -RedirectStandardError $errLog -RedirectStandardOutput $outLog
  Start-Sleep -Seconds 10
  $proc.Refresh()
  Write-Host ("after launch: HasExited={0}" -f $proc.HasExited)
  if ($proc.HasExited) { Write-Host ("exit code {0}" -f $proc.ExitCode); Get-Content $errLog; exit 1 }

  $window = Get-MainWindow $proc.Id
  if (-not $window) { throw 'main window not found' }
  Write-Host 'navigating to 7zr.exe ...'
  $null = Send-Url 'https://www.7-zip.org/a/7zr.exe' $window $proc.Id

  for ($i = 1; $i -le 6; $i++) {
    Start-Sleep -Seconds 5
    $proc.Refresh()
    Write-Host ("  t+{0}s HasExited={1} exeExists={2}" -f ($i * 5), $proc.HasExited, (Test-Path -LiteralPath $exePath))
    if ($proc.HasExited) { break }
  }

  $proc.Refresh()
  if ($proc.HasExited) {
    Write-Host ("APP EXITED code={0}" -f $proc.ExitCode)
  } else {
    $null = $proc.CloseMainWindow()
    Start-Sleep -Seconds 2
    if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
  }
  if (Test-Path -LiteralPath $exePath) {
    Write-Host 'FAIL: dangerous exe was downloaded'
    exit 1
  } else {
    Write-Host 'OK: dangerous exe was blocked (no file written)'
  }
}
finally {
  Get-Process -Name 'neel-browser' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}
Write-Host '--- stderr ---'
Get-Content $errLog -ErrorAction SilentlyContinue
Write-Host '--- stdout ---'
Get-Content $outLog -ErrorAction SilentlyContinue
