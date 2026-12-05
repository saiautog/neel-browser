param(
  [string]$Exe = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'NeelBrowser-Portable.exe'),
  [int]$WaitSeconds = 45
)

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName Microsoft.VisualBasic
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NeelDlWin32 {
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
  if ($handle -eq [IntPtr]::Zero) { return $false }
  [NeelDlWin32]::ShowWindow($handle, 9) | Out-Null
  [NeelDlWin32]::SwitchToThisWindow($handle, $true)
  [NeelDlWin32]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [NeelDlWin32]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 100
  [NeelDlWin32]::SetForegroundWindow($handle) | Out-Null
  Start-Sleep -Milliseconds 300
  if ([NeelDlWin32]::GetForegroundWindow() -eq $handle) { return $true }
  [Microsoft.VisualBasic.Interaction]::AppActivate($processId)
  Start-Sleep -Milliseconds 200
  [NeelDlWin32]::SetForegroundWindow($handle) | Out-Null
  Start-Sleep -Milliseconds 200
  return [NeelDlWin32]::GetForegroundWindow() -eq $handle
}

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

function Send-Url([string]$url, $window, [int]$processId) {
  if (-not (Focus-MainWindow $window $processId)) { return $false }
  $edit = Find-AddressBar $window
  if (-not $edit) { return $false }
  try { $edit.SetFocus() } catch { }
  Start-Sleep -Milliseconds 150
  [System.Windows.Forms.Clipboard]::SetText($url)
  [System.Windows.Forms.SendKeys]::SendWait('^a')
  [System.Windows.Forms.SendKeys]::SendWait('^v')
  Start-Sleep -Milliseconds 300
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  return $true
}

function Wait-ForFile([string]$path, [int]$seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-Path -LiteralPath $path) {
      # Wait for the size to settle so we do not read a partial file.
      $last = -1
      for ($i = 0; $i -lt 20; $i++) {
        $size = (Get-Item -LiteralPath $path).Length
        if ($size -eq $last -and $size -gt 0) { return $size }
        $last = $size
        Start-Sleep -Milliseconds 400
      }
      return (Get-Item -LiteralPath $path).Length
    }
    Start-Sleep -Milliseconds 500
  }
  return -1
}

$downloads = Join-Path $env:USERPROFILE 'Downloads'
$zipName = 'Hello-World-master.zip'
$exeName = '7zr.exe'
$zipPath = Join-Path $downloads $zipName
$exePath = Join-Path $downloads $exeName
Remove-Item -LiteralPath $zipPath -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $exePath -ErrorAction SilentlyContinue

if (-not (Test-Path -LiteralPath $Exe)) { throw "Executable not found: $Exe" }

$proc = $null
try {
  Get-Process -Name 'neel-browser' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1

  $proc = Start-Process -FilePath $Exe -PassThru
  Start-Sleep -Seconds 10
  $proc.Refresh()
  if ($proc.HasExited) { throw "Neel Browser exited immediately with code $($proc.ExitCode)" }

  $window = Get-MainWindow $proc.Id
  if (-not $window) { throw 'Neel Browser main window was not found.' }
  Focus-MainWindow $window $proc.Id | Out-Null

  # Case 1: a public zip should download and land on disk.
  Write-Host "Navigating to $zipName ..."
  $sent = Send-Url 'https://codeload.github.com/octocat/Hello-World/zip/refs/heads/master' $window $proc.Id
  if (-not $sent) { throw 'Could not type the download URL.' }
  $zipSize = Wait-ForFile $zipPath $WaitSeconds
  $zipOk = $zipSize -gt 0
  Write-Host "  zip downloaded: $zipOk ($zipSize bytes)"

  # Case 2: a dangerous .exe should be blocked and never written.
  Start-Sleep -Seconds 2
  Write-Host "Navigating to $exeName ..."
  $sent2 = Send-Url 'https://www.7-zip.org/a/7zr.exe' $window $proc.Id
  if (-not $sent2) { throw 'Could not type the dangerous URL.' }
  Start-Sleep -Seconds 12
  $exeExists = Test-Path -LiteralPath $exePath
  Write-Host "  dangerous file blocked: $(-not $exeExists) (exists=$exeExists)"

  $results = @(
    [PSCustomObject]@{ Case = 'public zip downloaded'; Passed = $zipOk; Detail = "$zipSize bytes" },
    [PSCustomObject]@{ Case = 'dangerous exe blocked'; Passed = (-not $exeExists); Detail = "exists=$exeExists" }
  )
  $results | Format-Table -AutoSize
  $failed = @($results | Where-Object { -not $_.Passed }).Count
  if ($failed -gt 0) { throw "$failed native download test case(s) failed" }
}
finally {
  if ($proc) {
    if (-not $proc.HasExited) { $null = $proc.CloseMainWindow() }
    Start-Sleep -Seconds 2
    $proc.Refresh()
    if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
  }
}
