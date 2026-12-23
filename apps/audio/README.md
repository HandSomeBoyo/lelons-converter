# Audio (for the coming Audio app)

The Audio page (Mixer, OBS, Devices) and the volume pop-up by the clock were taken out of VaultHub in
December 2026, because they're becoming their own app. Everything they used is kept here so the Audio
app can start from it. None of this folder is part of VaultHub's build.

## What's here

| File | What it was |
| --- | --- |
| `ui/audio.js` | The page: Mixer board (inputs, apps, outputs, A/B, presets, shortcuts, rename, drag order, music buttons, mic test), OBS tab, Devices tab (swap key, keep my mic picked, quiet mic warning). Used `$`, `api()`, `loadPref`/`savePref` from app.js, `callToast()` from callplus.js, `lvVk()`, `lvKeyLabel()`, `lvSendHotkeys()` from livecon.js, and `VHM` from vhmotion.js. |
| `ui/audio-page.css` | Its look, cut out of `src/ui/style.css` and `src/ui/pages/audio-servers.css`. |
| `ui/audio-popup.html/.js/.css` | The volume pop-up by the clock (one slider per app). |
| `server/routes.py` | The server side from `src/main.py`: `handle_audio()` (the `/api/audio-<action>` routes), `audio_swap()` (the swap key) and `start_audio()` (pop-up + rules). |

## Still in VaultHub (reuse from there)

- `src/audiomix.py`: the sound engine (Windows Core Audio through ctypes: devices, per-app volumes, A/B
  output per app, levels, presets, prefs, `Rules`). VaultHub still uses it for the phone app's Mixer and
  mic button (`src/phonelink.py`) and for "Start VaultHub with Windows" (`audiomix.set_startup`, from
  Remote and Storage). `rules.wake()` is no longer called by VaultHub.
- `src/obsctl.py`: `audio_state()` / `audio_set()` (the OBS tab).
- `src/appwindow.py`: `volume_popup()`, `volume_popup_height()`, `set_tray_keep()`, `tray_click`
  (the pop-up window and the icon by the clock). VaultHub no longer turns these on.
- Hotkeys: the page used window hotkeys 400 (swap key) and 401+ (mixer shortcuts), sent with
  `lvSendHotkeys()` in livecon.js. Those lines were removed from livecon.js.
- Saved settings: `settings.json` > `audio` (presets, names, order, hidden, swap pair, rules, popup,
  startup) and the window prefs `auKeys`, `auSwapKey`. They are left as they are on people's PCs.
