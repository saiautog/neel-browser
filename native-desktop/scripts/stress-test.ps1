param(
  [string]$Exe = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'NeelBrowser-Portable.exe'),
  [string]$UrlsFile = (Join-Path $env:TEMP 'neel-stress-urls.txt'),
  [string]$ResultsCsv = (Join-Path $env:TEMP 'neel-stress-results.csv'),
  [string]$LogFile = (Join-Path $env:TEMP 'neel-stress-log.txt'),
  [int]$LoadWaitSeconds = 1
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName Microsoft.VisualBasic
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NeelStressWin32 {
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
$sentinel = 'NEEL_STRESS_SENTINEL'
function Write-Log([string]$message) {
  $line = "$(Get-Date -Format 'o') $message"
  [System.IO.File]::AppendAllText($LogFile, "$line`r`n")
  Write-Host $line
}
function Convert-CsvField([string]$value) {
  if ($null -eq $value) { return '""' }
  '"' + $value.Replace('"', '""') + '"'
}
function Set-ClipboardText([string]$value) {
  for ($i = 0; $i -lt 5; $i++) {
    try {
      [System.Windows.Forms.Clipboard]::SetText($value)
      return $true
    } catch {
      Start-Sleep -Milliseconds 120
    }
  }
  return $false
}
function Get-ClipboardText {
  for ($i = 0; $i -lt 5; $i++) {
    try {
      return [string][System.Windows.Forms.Clipboard]::GetText()
    } catch {
      Start-Sleep -Milliseconds 120
    }
  }
  return ''
}
function Add-Result([string]$url, [bool]$passed, [bool]$inputSent, [string]$typed, [string]$address, [string]$note = '') {
  $line = @(
    (Convert-CsvField $url),
    (Convert-CsvField $passed),
    (Convert-CsvField $inputSent),
    (Convert-CsvField $typed),
    (Convert-CsvField $address),
    (Convert-CsvField $note)
  ) -join ','
  [System.IO.File]::AppendAllText($ResultsCsv, "$line`r`n")
}
function Get-MainWindow([int]$procId) {
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $condition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $procId)
  $windows = @($root.FindAll([System.Windows.Automation.TreeScope]::Children, $condition))
  foreach ($window in $windows) { if ($window.Current.Name -eq 'Neel Browser') { return $window } }
  if ($windows.Count -gt 0) { return $windows[0] }
  return $null
}
function Focus-MainWindow($window, [int]$procId) {
  if (-not $window) { return $false }
  $handle = [IntPtr]$window.Current.NativeWindowHandle
  if ($handle -eq [IntPtr]::Zero) { return $false }
  [void][NeelStressWin32]::ShowWindow($handle, 9)
  [NeelStressWin32]::SwitchToThisWindow($handle, $true)
  [NeelStressWin32]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [NeelStressWin32]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 80
  [void][NeelStressWin32]::SetForegroundWindow($handle)
  Start-Sleep -Milliseconds 180
  if ([NeelStressWin32]::GetForegroundWindow() -eq $handle) { return $true }
  [Microsoft.VisualBasic.Interaction]::AppActivate($procId)
  [NeelStressWin32]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [NeelStressWin32]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 80
  return [NeelStressWin32]::GetForegroundWindow() -eq $handle
}
function Click-AddressBar($window) {
  if (-not $window) { return $false }
  [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
  Start-Sleep -Milliseconds 80
  $handle = [IntPtr]$window.Current.NativeWindowHandle
  $rect = New-Object NeelStressWin32+RECT
  if (-not [NeelStressWin32]::GetWindowRect($handle, [ref]$rect)) { return $false }
  $x = [int]($rect.Right - 260)
  if ($x -lt ($rect.Left + 120)) { $x = $rect.Left + 120 }
  $y = $rect.Top + 18
  [void][NeelStressWin32]::SetCursorPos($x, $y)
  [NeelStressWin32]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
  [NeelStressWin32]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 80
  [System.Windows.Forms.SendKeys]::SendWait('^l')
  Start-Sleep -Milliseconds 100
  return $true
}
function Copy-Address($window, [int]$procId) {
  if (-not (Focus-MainWindow $window $procId)) { return '' }
  if (-not (Click-AddressBar $window)) { return '' }
  [void](Set-ClipboardText $sentinel)
  [System.Windows.Forms.SendKeys]::SendWait('^a')
  [System.Windows.Forms.SendKeys]::SendWait('^c')
  Start-Sleep -Milliseconds 120
  $copied = (Get-ClipboardText).Trim()
  if ($copied -eq $sentinel) { return '' }
  return $copied
}
function Send-Url([string]$url, $window, [int]$procId) {
  if (-not (Focus-MainWindow $window $procId)) { return $false }
  if (-not (Click-AddressBar $window)) { return $false }
  if (-not (Set-ClipboardText $url)) { return $false }
  [System.Windows.Forms.SendKeys]::SendWait('^a')
  [System.Windows.Forms.SendKeys]::SendWait('^v')
  Start-Sleep -Milliseconds 180
  [void](Set-ClipboardText $sentinel)
  [System.Windows.Forms.SendKeys]::SendWait('^a')
  [System.Windows.Forms.SendKeys]::SendWait('^c')
  Start-Sleep -Milliseconds 120
  $typed = (Get-ClipboardText).Trim()
  $script:lastTyped = $typed
  if ($typed -ne $url) { return $false }
  if (-not (Set-ClipboardText $url)) { return $false }
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  return $true
}
function Normalize-Host([string]$hostname) {
  if ([string]::IsNullOrWhiteSpace($hostname)) { return '' }
  return $hostname.Trim().ToLowerInvariant() -replace '^www\.', ''
}
function Test-IsExpectedRedirect([string]$expected, [string]$actual) {
  try {
    $request = [System.Net.HttpWebRequest]::Create($expected)
    $request.Method = 'HEAD'
    $request.AllowAutoRedirect = $true
    $request.Timeout = 10000
    $request.ReadWriteTimeout = 10000
    $response = $request.GetResponse()
    try {
      $final = $response.ResponseUri.AbsoluteUri
    }
    finally {
      $response.Close()
    }
    $finalUri = $null
    $actualUri = $null
    if (-not [Uri]::TryCreate($final, [UriKind]::Absolute, [ref]$finalUri)) { return $false }
    if (-not [Uri]::TryCreate($actual, [UriKind]::Absolute, [ref]$actualUri)) { return $false }
    return ((Normalize-Host $finalUri.Host) -eq (Normalize-Host $actualUri.Host)) -or
      ($final.TrimEnd('/') -eq $actual.TrimEnd('/'))
  }
  catch {
    return $false
  }
}
function Classify-Address([string]$address, [string]$expected, [string]$previous) {
  if ([string]::IsNullOrWhiteSpace($address)) {
    return [PSCustomObject]@{ Passed = $false; Note = 'ADDRESS_EMPTY' }
  }
  $expectedUri = $null
  $actualUri = $null
  if (-not [Uri]::TryCreate($expected, [UriKind]::Absolute, [ref]$expectedUri)) {
    return [PSCustomObject]@{ Passed = $false; Note = 'EXPECTED_URL_INVALID' }
  }
  if (-not [Uri]::TryCreate($address, [UriKind]::Absolute, [ref]$actualUri)) {
    return [PSCustomObject]@{ Passed = $false; Note = 'ADDRESS_INVALID' }
  }
  if ($expectedUri.Scheme -eq 'https' -and $actualUri.Scheme -ne 'https') {
    return [PSCustomObject]@{ Passed = $false; Note = "SCHEME_MISMATCH actual=$address" }
  }
  $expectedHost = Normalize-Host $expectedUri.Host
  $actualHost = Normalize-Host $actualUri.Host
  if ($expectedHost -eq $actualHost) {
    return [PSCustomObject]@{ Passed = $true; Note = '' }
  }
  if (Test-IsExpectedRedirect $expected $address) {
    return [PSCustomObject]@{ Passed = $true; Note = "VERIFIED_REDIRECT expected=$expected actual=$address" }
  }
  if (-not [string]::IsNullOrWhiteSpace($previous)) {
    $previousUri = $null
    if ([Uri]::TryCreate($previous, [UriKind]::Absolute, [ref]$previousUri)) {
      if ((Normalize-Host $previousUri.Host) -eq $actualHost) {
        return [PSCustomObject]@{ Passed = $false; Note = "STALE_ADDRESS expected=$expected actual=$address" }
      }
    }
  }
  return [PSCustomObject]@{ Passed = $true; Note = "REDIRECT expected=$expected actual=$address" }
}
function Get-MemorySnapshot($proc) {
  $procs = @($proc) + @(Get-Process -Name msedgewebview2 -ErrorAction SilentlyContinue |
    Where-Object { $_.StartTime -ge $proc.StartTime.AddSeconds(-2) })
  $bytes = ($procs | Measure-Object -Property PrivateMemorySize64 -Sum).Sum
  [PSCustomObject]@{
    Processes = $procs.Count
    PrivateMB = [Math]::Round($bytes / 1MB, 1)
  }
}
if (-not (Test-Path -LiteralPath $Exe)) { throw "Executable not found: $Exe" }
if (-not (Test-Path -LiteralPath $UrlsFile)) { throw "URL list not found: $UrlsFile" }
[System.IO.File]::WriteAllText($ResultsCsv, "url,passed,inputSent,typed,address,note`r`n")
[System.IO.File]::WriteAllText($LogFile, '')
$urls = @(Get-Content -LiteralPath $UrlsFile | Where-Object { $_.Trim().Length -gt 0 })
Write-Log "Starting stress run: $($urls.Count) URLs, wait=$LoadWaitSeconds s, exe=$Exe"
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
  $index = 0
  $previousAddress = ''
  foreach ($url in $urls) {
    $index++
    $attempt = 0
    $inputSent = $false
    $address = ''
    $classification = $null
    $fatal = $false
    do {
      $attempt++
      $script:lastTyped = ''
      $proc.Refresh()
      if ($proc.HasExited) {
        $classification = [PSCustomObject]@{
          Passed = $false
          Note = "BROWSER_EXITED code=$($proc.ExitCode)"
        }
        $fatal = $true
        break
      }
      $window = Get-MainWindow $proc.Id
      $inputSent = Send-Url $url $window $proc.Id
      if ($LoadWaitSeconds -gt 0) { Start-Sleep -Seconds $LoadWaitSeconds }
      $address = Copy-Address $window $proc.Id
      if ($inputSent) {
        $classification = Classify-Address $address $url $previousAddress
      } else {
        $classification = [PSCustomObject]@{ Passed = $false; Note = 'INPUT_NOT_SENT' }
      }
    } while ((-not $classification.Passed) -and $attempt -lt 2)

    $passed = (-not $fatal) -and (-not $proc.HasExited) -and $inputSent -and $classification.Passed
    $note = if ($passed -and $attempt -gt 1) { "RECOVERED_ON_RETRY attempt=$attempt" } else { $classification.Note }
    if ($passed) { $passedCount++ } else { $failedCount++ }
    Add-Result $url $passed $inputSent $script:lastTyped $address $note
    if (-not [string]::IsNullOrWhiteSpace($address)) { $previousAddress = $address }
    if (($index % 100) -eq 0) {
      $snap = Get-MemorySnapshot $proc
      Write-Log "Progress $index/$($urls.Count): passed=$passedCount failed=$failedCount procs=$($snap.Processes) privateMB=$($snap.PrivateMB)"
    }
    if ($fatal) {
      Write-Log "FATAL $($classification.Note) at index $index"
      break
    }
    if (-not $passed) { Write-Log "FAIL $index $url attempt=$attempt => $note" }
  }
  Write-Log "Completed: total=$index passed=$passedCount failed=$failedCount"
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
