"""Tries the installed VaultServer on a real Windows PC (used by .github/workflows/windows.yml): it starts, runs a
pretend game server, comes back after a crash and after an update over it, and uninstalls cleanly.
Usage: python server_check.py <VaultServer-Installer.exe> <folder for pictures>"""

import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
import winreg

SETUP, SHOTS = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
APP = os.path.join(os.environ["LOCALAPPDATA"], "Programs", "VaultServer")
DATA = os.path.join(os.environ["LOCALAPPDATA"], "VaultServer")
EXE = os.path.join(APP, "runtime", "VaultServer.exe")
WORK = os.path.join(os.environ.get("RUNNER_TEMP", os.environ["TEMP"]), "vs")
bad = 0

JAVA = """public class Fake { public static void main(String[] a) throws Exception {
 System.out.println("[12:00:00] [Server thread/INFO]: Done (1.0s)! For help, type \\"help\\"");
 var in = new java.io.BufferedReader(new java.io.InputStreamReader(System.in)); String l;
 while ((l = in.readLine()) != null) if (l.trim().equals("stop")) { java.nio.file.Files.writeString(java.nio.file.Path.of("saved.txt"), "yes"); return; } } }"""


def say(name, ok, more=""):
    global bad
    bad += not ok
    print(f"SERVER TEST: {'ok ' if ok else 'BAD'} {name} {more}", flush=True)


def call(path, body=None):
    with open(os.path.join(DATA, "running.port"), encoding="utf-8") as f:
        port, secret = f.read().split()
    req = urllib.request.Request(f"http://127.0.0.1:{port}/api/{path}", data=json.dumps(body or {}).encode(),
                                 headers={"X-Lelons-Token": secret, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())


def until(check, seconds=60):
    end = time.time() + seconds
    while time.time() < end:
        try:
            if found := check():
                return found
        except (OSError, ValueError, KeyError, IndexError):
            pass
        time.sleep(0.5)
    return None


def game():
    return call("vs/state")["servers"][0]["state"] == "running"


def ps(command):
    return subprocess.run(["powershell", "-NoProfile", "-Command", command], capture_output=True, text=True).stdout.strip()


def picture(name):
    ps("Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b = [System.Windows.Forms.SystemInformation]::VirtualScreen;"
       "$i = New-Object System.Drawing.Bitmap $b.Width, $b.Height;"
       f"[System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0, 0, 0, 0, $i.Size); $i.Save('{os.path.join(SHOTS, name)}.png')")


def startup():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run") as key:
            return winreg.QueryValueEx(key, "VaultServer")[0]
    except OSError:
        return ""


# A server PC that's set up already (signing in needs a real account), with one pretend Minecraft server
place = os.path.join(DATA, "Servers", "test")
os.makedirs(place, exist_ok=True)
os.makedirs(WORK, exist_ok=True)
shutil.rmtree(os.path.join(WORK, "share"), ignore_errors=True)
os.makedirs(os.path.join(WORK, "share"))
with open(os.path.join(WORK, "Fake.java"), "w", encoding="utf-8") as f:
    f.write(JAVA)
subprocess.run(["javac", "Fake.java"], cwd=WORK, check=True, shell=True)
subprocess.run(["jar", "cfe", os.path.join(place, "server.jar"), "Fake", "Fake.class"], cwd=WORK, check=True, shell=True)
for path, what in ((os.path.join(DATA, "settings.json"), {"vs_setup": True}),
                   (os.path.join(DATA, "storage.json"), {"server": True, "root": os.path.join(WORK, "share")}),
                   (os.path.join(place, "server.json"), {"id": "test", "name": "Survival", "kind": "vanilla", "mc": "1.21.4", "installed": True,
                                                         "eula": True, "java": 21, "port": 25565, "settings": {"memoryGb": 1}})):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(what, f)
os.environ["VH_GS_FAKE_JAVA"] = shutil.which("java") or "java"

t = time.time()
code = subprocess.run([SETUP, "/S"]).returncode
say("installs quietly", code == 0 and os.path.isfile(EXE), f"in {time.time() - t:.0f} s")
size = sum(os.path.getsize(os.path.join(d, n)) for d, _, names in os.walk(APP) for n in names)
print(f"SERVER TEST: installer {os.path.getsize(SETUP) / 1e6:.0f} MB, installed {size / 1e6:.0f} MB", flush=True)
say("stays closed after a quiet install", not os.path.exists(os.path.join(DATA, "running.port")))

subprocess.Popen([EXE, "-E", "-s", os.path.join(APP, "app", "server_main.py")])
say("starts", bool(until(lambda: call("vs/hello")["setup"])))
say("shares the folder", bool(until(lambda: call("vs/state")["storage"]["running"])), json.dumps(call("vs/state")["storage"]))
say("has a window", bool(until(lambda: ps("(Get-Process VaultServer | ? MainWindowHandle -ne 0).MainWindowTitle") == "VaultServer")))
print(call("gs-start", {"id": "test"}))
say("game server runs", bool(until(game)))
call("vs/pc", {"pc": {"startup": True}})
say("start with Windows", "server_main.py" in startup(), startup())
time.sleep(6)
picture("server-window")

pid = ps("(Get-CimInstance Win32_Process | ? { $_.CommandLine -like '*server_main.py*--run*' }).ProcessId").split()
ps(f"Stop-Process -Force -Id {pid[0]}")
time.sleep(1)
say("no game server left behind after a crash", ps("(Get-CimInstance Win32_Process | ? { $_.CommandLine -like '*server.jar*' }).Count") in ("", "0"))
say("comes back after a crash", bool(until(game)))

time.sleep(5)  # (the list of running servers is saved every 3 s)
t = time.time()
code = subprocess.run([SETUP, "/S"]).returncode
say("updates while it runs", code == 0, f"in {time.time() - t:.0f} s")
say("the world was saved first", os.path.isfile(os.path.join(place, "saved.txt")))
say("goes on after the update", bool(until(game)))
say("without opening its window", not ps("(Get-Process VaultServer | ? MainWindowHandle -ne 0).MainWindowTitle"))

# What VaultHub's Apps page sees, with VaultHub's own files
hub = os.path.join(os.environ["LOCALAPPDATA"], "Programs", "VaultHub")
if os.path.isfile(os.path.join(hub, "app", "main.py")):
    r = subprocess.run([os.path.join(hub, "runtime", "python.exe"), "-E", "-s", "-c",
                        "import sys, json; sys.path.insert(0, 'app'); import vaultserver as v; print(json.dumps(v.status())); v.open_app()"],
                       cwd=hub, capture_output=True, text=True)
    say("VaultHub sees it", '"installed": true' in r.stdout and '"running": true' in r.stdout, (r.stdout + r.stderr[-400:]).strip())
    say("Open shows the window", bool(until(lambda: ps("(Get-Process VaultServer | ? MainWindowHandle -ne 0).MainWindowTitle") == "VaultServer", 30)))

subprocess.run([os.path.join(APP, "Uninstall.exe"), "/S"])
say("uninstalls", until(lambda: not os.path.exists(os.path.join(APP, "app")), 90) is not None, str(os.listdir(APP) if os.path.isdir(APP) else ""))
say("nothing left running", not ps("(Get-Process VaultServer -ErrorAction SilentlyContinue).Id"))
say("won't start with Windows any more", not startup())
say("worlds and files stay", os.path.isfile(os.path.join(place, "server.json")))
with open(os.path.join(DATA, "vaultserver.log"), encoding="utf-8", errors="replace") as f:
    print("== VaultServer's log\n" + f.read()[-3000:])
print(f"SERVER TEST: {bad} bad", flush=True)
