# Reads a PowerShell command WITHOUT running it, using PowerShell's own parser, and lists what is in it.
# risk.js decides from this list. Matching the text instead would miss "ri", "Remove`-Item" and friends.
function Read-Command([string]$text) {
  $tokens = $null; $errs = $null
  $ast = [System.Management.Automation.Language.Parser]::ParseInput($text, [ref]$tokens, [ref]$errs)
  # every piece of the command, sorted by kind
  $parts = @{}
  foreach ($n in $ast.FindAll({ $true }, $true)) { $k = $n.GetType().Name; if (-not $parts[$k]) { $parts[$k] = New-Object System.Collections.ArrayList }; [void]$parts[$k].Add($n) }

  $commands = foreach ($c in @($parts['CommandAst'] | Where-Object { $_ })) {
    $name = $c.GetCommandName()                      # empty when the name is worked out while it runs: & ("Rem" + "ove-Item")
    $real = $name
    if ($name) {
      $found = $ExecutionContext.InvokeCommand.GetCommand($name, [System.Management.Automation.CommandTypes]::Alias)
      if ($found) { $real = $found.Definition }
    }
    # what runs before it in the same pipe: Get-ChildItem C:\ | Remove-Item
    $before = ''
    if ($c.Parent -is [System.Management.Automation.Language.PipelineAst]) {
      $i = $c.Parent.PipelineElements.IndexOf($c)
      if ($i -gt 0) { $before = ($c.Parent.PipelineElements | Select-Object -First $i | ForEach-Object { $_.Extent.Text }) -join ' | ' }
    }
    $words = @($c.CommandElements | Select-Object -Skip 1 | ForEach-Object {
      if ($_ -is [System.Management.Automation.Language.StringConstantExpressionAst]) { [string]$_.Value } else { [string]$_.Extent.Text } })
    @{ name = [string]$real; said = [string]$name; words = $words; before = $before }
  }
  $calls = foreach ($m in @($parts['InvokeMemberExpressionAst'] | Where-Object { $_ })) { [string]$m.Expression.Extent.Text + $(if ($m.Static) { '::' } else { '.' }) + [string]$m.Member.Extent.Text }
  $files = foreach ($r in @($parts['FileRedirectionAst'] | Where-Object { $_ })) { [string]$r.Location.Extent.Text }
  $sets = foreach ($s in @($parts['AssignmentStatementAst'] | Where-Object { $_ })) { if ($s.Left.Extent.Text -match '[.:]') { [string]$s.Left.Extent.Text } }
  # $x = 'C:\' : plain values, so that  Remove-Item $x  can be judged too
  $vars = @{}
  foreach ($s in @($parts['AssignmentStatementAst'] | Where-Object { $_ })) {
    $v = $s.Right; if ($v.PSObject.Properties['Expression']) { $v = $v.Expression }
    if ($s.Left.Extent.Text -match '^\$\w+$') {
      $key = $s.Left.Extent.Text.Substring(1).ToLower()
      if ($vars.ContainsKey($key) -or ($v -isnot [System.Management.Automation.Language.StringConstantExpressionAst] -and $v -isnot [System.Management.Automation.Language.ExpandableStringExpressionAst])) { $vars[$key] = '$?' } else { $vars[$key] = [string]$v.Value }
    }
  }
  @{ errors = @($errs | ForEach-Object { [string]$_.Message }); commands = @($commands); calls = @($calls); files = @($files); sets = @($sets); kinds = @($parts.Keys); vars = $vars }
}
