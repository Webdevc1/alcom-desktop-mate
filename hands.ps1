# Alcom's hands: does things on Windows when you ask him to.
# Reads one JSON request per line on stdin, writes one JSON reply per line on stdout.
# Only Alcom's main process talks to it, and only after you asked for something.
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
try { [Console]::InputEncoding = [System.Text.Encoding]::UTF8 } catch { }
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int clsCtx, int activationParams, out IAudioEndpointVolume aev); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }

public static class AlcomHands {
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);

  public static void Key(byte vk) { keybd_event(vk, 0, 0, UIntPtr.Zero); keybd_event(vk, 0, 2, UIntPtr.Zero); }

  static IAudioEndpointVolume Vol() {
    var en = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator;
    IMMDevice dev = null;
    Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(0, 1, out dev));
    IAudioEndpointVolume v = null;
    var id = typeof(IAudioEndpointVolume).GUID;
    Marshal.ThrowExceptionForHR(dev.Activate(ref id, 23, 0, out v));
    return v;
  }
  public static int GetVolume() { float f; Marshal.ThrowExceptionForHR(Vol().GetMasterVolumeLevelScalar(out f)); return (int)Math.Round(f * 100); }
  public static void SetVolume(int level) { Marshal.ThrowExceptionForHR(Vol().SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, level)) / 100f, Guid.Empty)); }
  public static bool GetMute() { bool m; Marshal.ThrowExceptionForHR(Vol().GetMute(out m)); return m; }
  public static void SetMute(bool m) { Marshal.ThrowExceptionForHR(Vol().SetMute(m, Guid.Empty)); }

  // Visible top-level windows: "hwnd|process|title" per entry, front to back.
  public static List<string> Windows(uint skipPid) {
    var list = new List<string>();
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || GetWindowTextLength(h) == 0) return true;
      if ((GetWindowLong(h, -20) & 0x80) != 0) return true;
      int cloaked = 0;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid == skipPid) return true;
      var t = new StringBuilder(256); GetWindowText(h, t, 256);
      string proc = "";
      try { proc = Process.GetProcessById((int)pid).ProcessName; } catch { }
      if (t.ToString() == "Program Manager") return true;
      list.Add(h.ToInt64() + "|" + proc + "|" + t.ToString() + "|" + (IsIconic(h) ? "min" : ""));
      return true;
    }, IntPtr.Zero);
    return list;
  }

  public static bool Focus(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);   // a tap of Alt lets us take focus
    BringWindowToTop(h);
    return SetForegroundWindow(h);
  }
  public static void Show(IntPtr h, int cmd) { ShowWindow(h, cmd); }
  public static void Close(IntPtr h) { PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero); }
  public static long Foreground() { return GetForegroundWindow().ToInt64(); }
}
"@

# reads a command without running it (risk.js decides with this)
. (Join-Path $PSScriptRoot 'read-command.ps1')

# ---------- what's playing (Windows media sessions: Chrome, Spotify, ...) ----------
$script:mediaOk = $false
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $script:asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  [void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
  $script:mediaOk = $true
} catch { }
function Await($op, [Type]$type) {
  $t = $script:asTask.MakeGenericMethod($type).Invoke($null, @($op))
  [void]$t.Wait(5000)
  $t.Result
}
function MediaSessions {
  $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  $list = @()
  foreach ($s in $mgr.GetSessions()) {
    $p = $null
    try { $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]) } catch { }
    $list += [pscustomobject]@{ s = $s; app = [string]$s.SourceAppUserModelId; title = [string]$p.Title; artist = [string]$p.Artist; status = [string]$s.GetPlaybackInfo().PlaybackStatus }
  }
  return ,$list
}
# the session he means: one matching the app/title he said, else the one playing, else the newest
function PickSession($list, [string]$target) {
  if ($target) {
    $t = $target.ToLower()
    $hit = $list | Where-Object { $_.app.ToLower().Contains($t) -or $_.title.ToLower().Contains($t) -or $_.artist.ToLower().Contains($t) -or ($t -match 'youtube' -and $_.app.ToLower().Contains('chrome')) } | Select-Object -First 1
    if ($hit) { return $hit }
  }
  $playing = $list | Where-Object { $_.status -eq 'Playing' } | Select-Object -First 1
  if ($playing) { return $playing }
  return $list | Select-Object -First 1
}

function Reply($obj) { [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 7)); [Console]::Out.Flush() }

$keys = @{ play_pause = 0xB3; next = 0xB0; previous = 0xB1; stop = 0xB2; mute = 0xAD; vol_down = 0xAE; vol_up = 0xAF }

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if (-not $line.Trim()) { continue }
  $id = $null
  try {
    $req = $line | ConvertFrom-Json
    $id = $req.id
    $a = $req.args
    $out = @{ id = $id; ok = $true }
    switch ($req.op) {
      'ping' { $out.pong = $true }
      'key' { [AlcomHands]::Key([byte]$keys[$a.key]) }
      'volume_get' { $out.level = [AlcomHands]::GetVolume(); $out.muted = [AlcomHands]::GetMute() }
      'volume_set' { [AlcomHands]::SetVolume([int]$a.level); if ([AlcomHands]::GetMute()) { [AlcomHands]::SetMute($false) }; $out.level = [AlcomHands]::GetVolume() }
      'volume_step' { $v = [AlcomHands]::GetVolume() + [int]$a.by; [AlcomHands]::SetVolume($v); if ([int]$a.by -gt 0 -and [AlcomHands]::GetMute()) { [AlcomHands]::SetMute($false) }; $out.level = [AlcomHands]::GetVolume() }
      'mute_set' { [AlcomHands]::SetMute([bool]$a.muted); $out.muted = [AlcomHands]::GetMute() }
      'foreground' { $out.hwnd = [AlcomHands]::Foreground() }
      'read_command' { $out.read = Read-Command ([string]$a.command) }
      'exists' { $out.exists = Test-Path -LiteralPath ([string]$a.path) }
      'recycle' {
        # to the Recycle Bin, so it can always be put back
        Add-Type -AssemblyName Microsoft.VisualBasic
        $f = [string]$a.path
        if (Test-Path -LiteralPath $f -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($f, 'OnlyErrorDialogs', 'SendToRecycleBin') }
        else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($f, 'OnlyErrorDialogs', 'SendToRecycleBin') }
      }
      'brightness_get' { $out.level = [int](Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness | Select-Object -First 1).CurrentBrightness }
      'windows' { $out.windows = @([AlcomHands]::Windows([uint32]$a.skipPid)) }
      'window' {
        $h = [IntPtr][long]$a.hwnd
        switch ($a.action) {
          'focus' { $out.focused = [AlcomHands]::Focus($h) }
          'minimize' { [AlcomHands]::Show($h, 6) }
          'maximize' { [AlcomHands]::Show($h, 3); [void][AlcomHands]::Focus($h) }
          'restore' { [AlcomHands]::Show($h, 9); [void][AlcomHands]::Focus($h) }
          'close' { [AlcomHands]::Close($h) }
        }
      }
      'minimize_all' { (New-Object -ComObject Shell.Application).MinimizeAll() }
      'undo_minimize_all' { (New-Object -ComObject Shell.Application).UndoMinimizeALL() }
      'type' {
        if ($a.hwnd) { [void][AlcomHands]::Focus([IntPtr][long]$a.hwnd); Start-Sleep -Milliseconds 250 }
        $t = [string]$a.text -replace '([+^%~(){}\[\]])', '{$1}'
        [System.Windows.Forms.SendKeys]::SendWait($t)
        if ($a.enter) { [System.Windows.Forms.SendKeys]::SendWait('{ENTER}') }
      }
      'keys' {
        # raw SendKeys, e.g. ^+a (Ctrl+Shift+A); only ever built by Alcom's own code
        if ($a.hwnd) { [void][AlcomHands]::Focus([IntPtr][long]$a.hwnd); Start-Sleep -Milliseconds 300 }
        [System.Windows.Forms.SendKeys]::SendWait([string]$a.keys)
      }
      'clipboard_get' { $out.text = [string](Get-Clipboard -Raw) }
      'clipboard_set' { Set-Clipboard -Value ([string]$a.text) }
      'brightness' {
        $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods
        Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]1; Brightness = [byte][Math]::Max(0, [Math]::Min(100, [int]$a.level)) } | Out-Null
      }
      'media' {
        if (-not $script:mediaOk) { throw 'media sessions not available' }
        $list = MediaSessions
        $out.sessions = @($list | ForEach-Object { @{ app = $_.app; title = $_.title; artist = $_.artist; status = $_.status } })
        if ($a.action -ne 'status') {
          $m = PickSession $list ([string]$a.target)
          if (-not $m) { $out.ok = $false; $out.error = 'nothing is playing or paused right now' }
          else {
            $ok = switch ($a.action) {
              'play' { Await ($m.s.TryPlayAsync()) ([bool]) }
              'pause' { Await ($m.s.TryPauseAsync()) ([bool]) }
              'toggle' { Await ($m.s.TryTogglePlayPauseAsync()) ([bool]) }
              'next' { Await ($m.s.TrySkipNextAsync()) ([bool]) }
              'previous' { Await ($m.s.TrySkipPreviousAsync()) ([bool]) }
              'stop' { Await ($m.s.TryStopAsync()) ([bool]) }
              default { throw "unknown media action $($a.action)" }
            }
            $out.done = [bool]$ok
            if (-not $ok) { $out.ok = $false; $out.error = "the player didn't accept $($a.action)" }
            $out.target = @{ app = $m.app; title = $m.title; artist = $m.artist; status = $m.status }
          }
        }
      }
      'sysinfo' {
        $b = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($b) { $out.battery = [int]$b.EstimatedChargeRemaining; $out.charging = @(2, 6, 7, 8, 9) -contains [int]$b.BatteryStatus }
        $os = Get-CimInstance Win32_OperatingSystem
        $out.ramUsedPct = [int](100 - 100 * $os.FreePhysicalMemory / $os.TotalVisibleMemorySize)
        $out.ramTotalGB = [Math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
        $out.cpuPct = [int]((Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average)
        $c = Get-PSDrive -Name C -ErrorAction SilentlyContinue
        if ($c) { $out.diskFreeGB = [Math]::Round($c.Free / 1GB, 1) }
        $out.uptimeHours = [Math]::Round(((Get-Date) - $os.LastBootUpTime).TotalHours, 1)
      }
      'start_apps' { $out.apps = @(Get-StartApps | Select-Object Name, AppID) }
      default { $out.ok = $false; $out.error = "unknown op $($req.op)" }
    }
    Reply $out
  } catch {
    Reply @{ id = $id; ok = $false; error = $_.Exception.Message }
  }
}
