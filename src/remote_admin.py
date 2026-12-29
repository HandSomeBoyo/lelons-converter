"""(4.4) Remote with admin rights.

Windows doesn't let a normal app click or type into a window that runs as admin (Task Manager, an installer,
an admin Command Prompt...), and VaultHub runs as a normal app. So, once you say yes on a PC (one Windows
"Allow" question), a tiny helper is put where only admins can change it (Program Files) and Task Scheduler
is told it may run it as admin. Then, only while one of YOUR PCs controls this PC (never a friend you
help), the helper runs and VaultHub's mouse and key presses go through it, so admin windows work too.
It can also open a few admin programs (Command Prompt, PowerShell...) without the Allow question.

What Windows never lets any app see or press: the Allow question itself (it's on a "secure" screen of its
own), the lock screen and Ctrl+Alt+Del. Remote now says so when one of those is up (see secure_screen).

Safety: the helper only starts while a session is on, takes one connection (from VaultHub, with a fresh
secret each time), only does mouse, keys and a fixed list of programs, and quits when the session ends.
"""

import base64
import ctypes
import gzip
import os
import secrets
import socket
import subprocess
import threading
import time

import settings

TASK_PATH, TASK_NAME = "\\VaultHub\\", "Remote admin"
TASK = TASK_PATH + TASK_NAME
NO_WINDOW = 0x08000000
PROGRAMS = {"cmd": "Command Prompt", "powershell": "PowerShell", "taskmgr": "Task Manager", "regedit": "Registry Editor",
            "devmgmt": "Device Manager", "services": "Services"}


class Error(Exception):
    pass


def _folder():
    return os.path.join(os.environ.get("ProgramW6432") or os.environ.get("ProgramFiles") or r"C:\Program Files",
                        "VaultHub Remote Admin")


def _key_file():
    return os.path.join(settings.DATA_DIR, "remote-admin.key")


def _port_file():
    return os.path.join(settings.DATA_DIR, "remote-admin.port")


# ---- the helper (PowerShell, which every Windows has, in System32 where only admins can change it)
# Its mouse and keys part is a little C# made by PowerShell when it starts (a second or two).

HELPER_CS = r"""
using System; using System.IO; using System.Net; using System.Net.Sockets; using System.Runtime.InteropServices;
using System.Text; using System.Diagnostics;
public static class VaultHubAdmin {
  [StructLayout(LayoutKind.Sequential)] struct MI { public int dx; public int dy; public uint data; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public MI mi; [FieldOffset(0)] public KI ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public U u; }
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  static void Send(string line) {
    string[] parts = line.Split(';');
    INPUT[] list = new INPUT[parts.Length]; int n = 0;
    foreach (string p in parts) {
      string[] f = p.Split(',');
      if (f.Length != 5) continue;
      INPUT i = new INPUT(); i.type = uint.Parse(f[0]);
      if (i.type == 0) { i.u.mi.dx = int.Parse(f[1]); i.u.mi.dy = int.Parse(f[2]); i.u.mi.data = (uint)long.Parse(f[3]); i.u.mi.flags = uint.Parse(f[4]); }
      else if (i.type == 1) { i.u.ki.scan = ushort.Parse(f[1]); i.u.ki.flags = uint.Parse(f[2]); }
      else continue;
      list[n++] = i;
    }
    if (n > 0) { Array.Resize(ref list, n); SendInput((uint)n, list, Marshal.SizeOf(typeof(INPUT))); }
  }
  static void Open(string what) {
    string sys = Environment.GetFolderPath(Environment.SpecialFolder.System), file, args = "";
    switch (what) {
      case "cmd": file = Path.Combine(sys, "cmd.exe"); break;
      case "powershell": file = Path.Combine(sys, @"WindowsPowerShell\v1.0\powershell.exe"); break;
      case "taskmgr": file = Path.Combine(sys, "taskmgr.exe"); break;
      case "regedit": file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "regedit.exe"); break;
      case "devmgmt": file = Path.Combine(sys, "mmc.exe"); args = "devmgmt.msc"; break;
      case "services": file = Path.Combine(sys, "mmc.exe"); args = "services.msc"; break;
      default: return;
    }
    ProcessStartInfo s = new ProcessStartInfo(file, args);
    s.UseShellExecute = true; s.WorkingDirectory = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
    try { Process.Start(s); } catch (Exception) { }
  }
  public static void Run(string secret, string portFile) {
    TcpListener l = new TcpListener(IPAddress.Loopback, 0); l.Start();
    File.WriteAllText(portFile, ((IPEndPoint)l.LocalEndpoint).Port.ToString());
    IAsyncResult ar = l.BeginAcceptTcpClient(null, null);
    if (!ar.AsyncWaitHandle.WaitOne(20000)) return;
    TcpClient c = l.EndAcceptTcpClient(ar); l.Stop();
    try { File.Delete(portFile); } catch (Exception) { }
    c.NoDelay = true;
    NetworkStream st = c.GetStream(); st.ReadTimeout = 120000;
    StreamReader r = new StreamReader(st, new UTF8Encoding(false));
    string first = r.ReadLine();
    if (first == null || first != "S " + secret) { c.Close(); return; }
    byte[] ok = Encoding.ASCII.GetBytes("OK\n"); st.Write(ok, 0, ok.Length);
    while (true) {
      string line;
      try { line = r.ReadLine(); } catch (Exception) { break; }
      if (line == null || line == "Q") break;
      try {
        if (line.StartsWith("I ")) Send(line.Substring(2));
        else if (line.StartsWith("R ")) Open(line.Substring(2));
      } catch (Exception) { }
    }
    c.Close();
  }
}
"""

HELPER_PS1 = """# VaultHub Remote admin helper. Started by Task Scheduler (as admin) only while one of your own PCs
# controls this PC through VaultHub Remote. Turn it off on VaultHub's Remote page (This PC).
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'LelonsConverter'
$keyFile = Join-Path $dir 'remote-admin.key'
if (-not (Test-Path -LiteralPath $keyFile)) { exit }
$age = ((Get-Date) - (Get-Item -LiteralPath $keyFile).LastWriteTime).TotalSeconds
$secret = ([IO.File]::ReadAllText($keyFile)).Trim()
Remove-Item -LiteralPath $keyFile -Force
if ($age -gt 60 -or $secret.Length -lt 32) { exit }
Add-Type -TypeDefinition @'
""" + HELPER_CS.strip() + """
'@
[VaultHubAdmin]::Run($secret, (Join-Path $dir 'remote-admin.port'))
"""


def _powershell():
    root = os.environ.get("SystemRoot") or r"C:\Windows"
    return os.path.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")


def _setup_script():
    helper = base64.b64encode(gzip.compress(HELPER_PS1.encode("utf-8"))).decode("ascii")
    return f"""$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:ProgramFiles 'VaultHub Remote Admin'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$gz = New-Object IO.Compression.GzipStream((New-Object IO.MemoryStream(,[Convert]::FromBase64String('{helper}'))), [IO.Compression.CompressionMode]::Decompress)
$out = New-Object IO.MemoryStream; $gz.CopyTo($out)
$file = Join-Path $dir 'helper.ps1'
[IO.File]::WriteAllBytes($file, $out.ToArray())
$ps = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'
$a = New-ScheduledTaskAction -Execute $ps -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $file + '"')
$p = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Highest
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName '{TASK_NAME}' -TaskPath '{TASK_PATH}' -Action $a -Principal $p -Settings $s -Force | Out-Null
"""


def _remove_script():
    return f"""$ErrorActionPreference = 'SilentlyContinue'
Unregister-ScheduledTask -TaskName '{TASK_NAME}' -TaskPath '{TASK_PATH}' -Confirm:$false
Remove-Item -LiteralPath (Join-Path $env:ProgramFiles 'VaultHub Remote Admin') -Recurse -Force
"""


class _Run(ctypes.Structure):  # (SHELLEXECUTEINFOW)
    _fields_ = [("size", ctypes.c_uint32), ("mask", ctypes.c_uint32), ("hwnd", ctypes.c_void_p), ("verb", ctypes.c_wchar_p),
                ("file", ctypes.c_wchar_p), ("params", ctypes.c_wchar_p), ("folder", ctypes.c_wchar_p), ("show", ctypes.c_int),
                ("inst", ctypes.c_void_p), ("idlist", ctypes.c_void_p), ("cls", ctypes.c_wchar_p), ("hkey", ctypes.c_void_p),
                ("hotkey", ctypes.c_uint32), ("icon", ctypes.c_void_p), ("process", ctypes.c_void_p)]


def _as_admin(script):
    """Runs a PowerShell script with Windows' "Do you want to allow" question, and waits. False: you said no."""
    params = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -EncodedCommand " + \
        base64.b64encode(script.encode("utf-16-le")).decode("ascii")
    if len(params) > 30000:
        raise Error("The helper is too big to set up.")
    run = _Run(mask=0x40 | 0x100, verb="runas", file=_powershell(), params=params, show=0)  # NOCLOSEPROCESS | NOASYNC
    run.size = ctypes.sizeof(run)
    shell, kernel = ctypes.WinDLL("shell32", use_last_error=True), ctypes.WinDLL("kernel32")
    if not shell.ShellExecuteExW(ctypes.byref(run)):
        if ctypes.get_last_error() == 1223:  # ERROR_CANCELLED
            return False
        raise Error("Windows didn't start it. Try again.")
    if run.process:
        kernel.WaitForSingleObject(ctypes.c_void_p(run.process), 60000)
        kernel.CloseHandle(ctypes.c_void_p(run.process))
    return True


_status = {"at": 0, "on": False}


def is_on(fresh=False):
    """Set up on this PC (the helper is in Program Files and Task Scheduler knows it)."""
    if os.name != "nt":
        return False
    if fresh or time.time() - _status["at"] > 30:
        on = os.path.isfile(os.path.join(_folder(), "helper.ps1"))
        if on:
            try:
                on = subprocess.run(["schtasks", "/Query", "/TN", TASK], capture_output=True, timeout=10,
                                    creationflags=NO_WINDOW).returncode == 0
            except (OSError, subprocess.SubprocessError):
                on = False
        _status.update(at=time.time(), on=on)
    return _status["on"]


def turn_on():
    if os.name != "nt":
        raise Error("Only on Windows.")
    if not _as_admin(_setup_script()):
        raise Error("You said no on the Windows question, so it's still off.")
    if not is_on(fresh=True):
        raise Error("Windows didn't let it set up. Is your Windows account an admin?")
    return True


def turn_off():
    if os.name != "nt":
        return True
    close()
    if not _as_admin(_remove_script()):
        raise Error("You said no on the Windows question, so it's still on.")
    is_on(fresh=True)
    return True


# ---- while a session is on: the connection to the helper

_conn = {"sock": None, "lock": threading.Lock(), "busy": False, "failed": ""}


def connected():
    return _conn["sock"] is not None


def failed():
    return _conn["failed"]


def connect(alive=lambda: True):
    """Starts the helper and connects to it (a few seconds). Done in the background at the session's start."""
    if os.name != "nt" or connected() or _conn["busy"] or not is_on():
        return connected()
    _conn["busy"] = True
    _conn["failed"] = ""
    try:
        for f in (_port_file(), _key_file()):
            try:
                os.remove(f)
            except OSError:
                pass
        secret = secrets.token_hex(24)
        with open(_key_file(), "w", encoding="ascii") as f:
            f.write(secret)
        subprocess.run(["schtasks", "/Run", "/TN", TASK], capture_output=True, timeout=15, creationflags=NO_WINDOW)
        port, until = 0, time.time() + 20
        while time.time() < until and not port:
            time.sleep(0.25)
            try:
                with open(_port_file(), encoding="ascii") as f:
                    port = int(f.read().strip() or 0)
            except (OSError, ValueError):
                pass
        if not port:
            raise OSError("the helper didn't start")
        s = socket.create_connection(("127.0.0.1", port), timeout=5)
        s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        s.sendall(f"S {secret}\n".encode("ascii"))
        if s.recv(3) != b"OK\n":
            s.close()
            raise OSError("the helper said no")
        s.settimeout(5)
        _conn["sock"] = s
        threading.Thread(target=_keep_alive, args=(s, alive), daemon=True).start()
        return True
    except (OSError, subprocess.SubprocessError, ValueError) as e:
        _conn["failed"] = str(e) or "couldn't start"
        return False
    finally:
        try:
            os.remove(_key_file())  # (if the helper never read it)
        except OSError:
            pass
        _conn["busy"] = False


def _keep_alive(s, alive):
    seen = time.time()
    while _conn["sock"] is s:
        time.sleep(5)
        if alive():
            seen = time.time()
        elif time.time() - seen > 60:  # (the session is over and didn't come back)
            close()
            return
        _line("P")


def _line(text):
    with _conn["lock"]:
        s = _conn["sock"]
        if not s:
            return False
        try:
            s.sendall((text + "\n").encode("utf-8"))
            return True
        except OSError:
            _conn["sock"] = None
            try:
                s.close()
            except OSError:
                pass
            return False


def send(items):
    """items like remote._send's. True when the helper sent them."""
    if not connected():
        return False
    out = []
    for kind, f in items:
        if kind == 0:
            out.append(f"0,{int(f.get('dx', 0))},{int(f.get('dy', 0))},{int(f.get('data', 0)) & 0xFFFFFFFF},{int(f['flags'])}")
        else:
            out.append(f"1,{int(f['scan'])},{int(f['flags'])},0,0")
    return _line("I " + ";".join(out)) if out else True


def open_program(what):
    if what not in PROGRAMS:
        raise Error("Not one of the programs.")
    if not connected():
        raise Error("Admin rights aren't on for this session.")
    if not _line("R " + what):
        raise Error("The admin helper stopped. Connect again.")
    return {"opened": PROGRAMS[what]}


def close():
    if connected():
        _line("Q")
    with _conn["lock"]:
        s, _conn["sock"] = _conn["sock"], None
    if s:
        try:
            s.close()
        except OSError:
            pass


# ---- the "secure" screen: the Allow question, the lock screen, Ctrl+Alt+Del

_secure = {"at": 0, "on": False}


def secure_screen():
    """True while Windows shows its own secure screen (no app can see or press anything there)."""
    if os.name != "nt":
        return False
    if time.time() - _secure["at"] < 0.5:
        return _secure["on"]
    on = False
    try:
        u = ctypes.windll.user32
        u.OpenInputDesktop.restype = ctypes.c_void_p
        h = u.OpenInputDesktop(0, False, 0x0001)  # DESKTOP_READOBJECTS
        if not h:
            on = True  # (we may not even look: it's the secure one)
        else:
            name = ctypes.create_unicode_buffer(64)
            if u.GetUserObjectInformationW(ctypes.c_void_p(h), 2, name, ctypes.sizeof(name), None):  # UOI_NAME
                on = name.value.lower() != "default"
            u.CloseDesktop(ctypes.c_void_p(h))
    except (OSError, AttributeError):
        on = False
    _secure.update(at=time.time(), on=on)
    return on
