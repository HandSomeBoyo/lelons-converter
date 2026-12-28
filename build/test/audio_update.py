"""Windows check: VaultHub sees the installed VaultAudio and updates it (vaultaudio.yml runs this with the installer in the main folder)."""

import os
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "src"))
import vaultaudio  # noqa: E402

have = vaultaudio.installed()
print("ok   VaultHub sees" if have == vaultaudio.VERSION else "FAIL: installed", have, vaultaudio.status())
vaultaudio._download = lambda done: shutil.copy(os.path.join(ROOT, "VaultAudio-Installer.exe"), os.path.join(ROOT, "update.exe"))
vaultaudio._install()
now = vaultaudio.status()
print("ok   update from VaultHub" if now["installed"] and not now["job"]["error"] else "FAIL: update", now)
