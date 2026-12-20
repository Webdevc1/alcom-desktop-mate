# Reports where open windows are, which one you're using, and how long since you last
# touched the mouse or keyboard, as one JSON line about twice a second.
# Alcom uses this to climb your windows and to give advice. Read-only: it never touches them.
param([uint32]$SkipPid = 0)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class AlcomWins {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern IntPtr SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO i);
  [StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int size);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }

  public static void Init() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }   // physical pixels everywhere
  }

  static string Esc(string s) {
    var b = new StringBuilder();
    foreach (char c in s) {
      if (c == '"' || c == '\\') { b.Append('\\'); b.Append(c); }
      else if (c < 32) b.Append(' ');
      else b.Append(c);
    }
    return b.ToString();
  }

  public static string Get(uint skipPid) {
    // what you're using right now, and for how long the PC has had no input
    IntPtr fg = GetForegroundWindow();
    uint fgPid; GetWindowThreadProcessId(fg, out fgPid);
    var ft = new StringBuilder(256);
    if (fgPid != skipPid) GetWindowText(fg, ft, 256);
    var li = new LASTINPUTINFO(); li.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
    long idleMs = GetLastInputInfo(ref li) ? (long)(uint)(Environment.TickCount - (int)li.dwTime) : 0;
    var sb = new StringBuilder("{\"fg\":\"").Append(fg.ToInt64()).Append("\",\"fgTitle\":\"").Append(Esc(ft.ToString()))
      .Append("\",\"idle\":").Append(idleMs / 1000).Append(",\"wins\":[");
    bool first = true; int z = 0;
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      if (GetWindowTextLength(h) == 0) return true;
      int ex = GetWindowLong(h, -20);
      if ((ex & 0x80) != 0) return true;                 // tool windows
      int cloaked = 0;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;   // hidden UWP / other desktops
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid == skipPid) return true;
      var cls = new StringBuilder(128); GetClassName(h, cls, 128);
      string c = cls.ToString();
      if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd") return true;
      RECT r;
      if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) return true;   // frame bounds without shadow
      if (r.R - r.L < 150 || r.B - r.T < 100) return true;
      var t = new StringBuilder(256); GetWindowText(h, t, 256);
      if (!first) sb.Append(",");
      first = false;
      sb.Append("{\"id\":\"").Append(h.ToInt64()).Append("\",\"z\":").Append(z++)
        .Append(",\"x\":").Append(r.L).Append(",\"y\":").Append(r.T)
        .Append(",\"r\":").Append(r.R).Append(",\"b\":").Append(r.B)
        .Append(",\"max\":").Append(IsZoomed(h) ? "true" : "false")
        .Append(",\"t\":\"").Append(Esc(t.ToString())).Append("\"}");
      return true;
    }, IntPtr.Zero);
    return sb.Append("]}").ToString();
  }
}
"@
[AlcomWins]::Init()
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
while ($true) {
  [Console]::Out.WriteLine([AlcomWins]::Get($SkipPid))
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 400
}
