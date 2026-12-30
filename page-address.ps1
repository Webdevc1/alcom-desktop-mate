# Prints the address of the page in the front Chrome or Edge window, or nothing.
# It asks Windows' accessibility service (the one screen readers use). It presses no keys and leaves the clipboard alone.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

$auto = [System.Windows.Automation.AutomationElement]
$class = New-Object System.Windows.Automation.PropertyCondition($auto::ClassNameProperty, 'Chrome_WidgetWin_1')
$edit = New-Object System.Windows.Automation.PropertyCondition($auto::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)

# windows come front to back; Alcom himself has the same window class, so the program name decides
foreach ($w in $auto::RootElement.FindAll('Children', $class)) {
  $name = (Get-Process -Id $w.Current.ProcessId).ProcessName
  if ($name -ne 'chrome' -and $name -ne 'msedge') { continue }
  if (-not $w.Current.Name -or $w.Current.IsOffscreen) { continue }
  $bar = $w.FindFirst('Descendants', $edit)
  if (-not $bar) { continue }
  $value = $bar.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value
  if ($value) { [Console]::Out.WriteLine($value); exit 0 }
}
