"""Prints the "What's new" notes of one version (from src/ui/whatsnew.js), for the GitHub release."""

import json
import os
import re
import sys

version = sys.argv[1].lstrip("v")
here = os.path.dirname(os.path.abspath(__file__))
text = open(os.path.join(here, "..", "src", "ui", "whatsnew.js"), encoding="utf-8").read()
block = re.search(r'\{ version: "' + re.escape(version) + r'", items: \[(.*?)\] \}', text, re.S)
items = re.findall(r'^\s*("(?:[^"\\]|\\.)*"),\s*$', block[1], re.M) if block else []
print("\n".join("- " + json.loads(item) for item in items) or f"Version {version}")
print("\n**Windows:** download **VaultHub.Setup.exe** below and run it.")
print("\n**Mac (Apple silicon, M1 or newer):** download **VaultHub-Mac.dmg**, open it and drag VaultHub into Applications. "
      "The first time, the Mac says it \"could not verify\" VaultHub, since it isn't signed by Apple: click Done, then "
      "go to System Settings > Privacy & Security, scroll down and click Open Anyway. The Mac file shows up here a few minutes after the Windows one.")
print("\nVaultServer and VaultAudio are easiest to get inside VaultHub, on the Apps page.")
print("\nThe app also updates itself.")
