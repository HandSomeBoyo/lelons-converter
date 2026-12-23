"""The Audio page's server side, as it was in VaultHub 3.24 (main.py). Kept here for the Audio app.

In VaultHub these were methods/functions of main.py: handle_audio() was a method of the web server's
handler (routes /api/audio-<action>), audio_swap() was the swap key, start_audio() started the volume
pop-up by the clock and the Devices tab's two switches (audiomix.rules). The sound engine itself is
still src/audiomix.py (VaultHub's phone Mixer and "Start VaultHub with Windows" use it), and the OBS
part is obsctl.audio_state() / obsctl.audio_set(). The pop-up window is appwindow.volume_popup().
"""

class _Handler:  # (in main.py: the web server's request handler)
    def handle_audio(self, action, data):
        """(3.7.0) The Audio page (ui/audio.js) and the volume pop-up by the clock (ui/audio-popup.js), see audiomix.py."""
        import audiomix
        try:
            if action == "page":
                result = audiomix.page()
            elif action == "levels":  # the meters (mics: the ones shown, kept open so Windows measures them)
                lv = audiomix.backend.levels([str(m) for m in (data.get("mics") or [])][:8])
                result = {k: {a: round(v, 3) for a, v in d.items()} for k, d in lv.items()}
            elif action == "levels-stop":
                audiomix.backend.capture_levels([])
                result = {}
            elif action == "app":
                audiomix.backend.set_app(str(data.get("key") or ""), data.get("volume"), data.get("muted"))
                result = {}
            elif action == "dev":  # (3.8.0) a speaker's, headphone's or mic's own volume and mute
                audiomix.backend.set_device(str(data.get("id") or ""), data.get("volume"), data.get("muted"))
                result = {}
            elif action == "route":  # (3.8.0) play an app on another output (A, B...)
                audiomix.backend.set_app_device(str(data.get("key") or ""), str(data.get("id") or ""))
                result = {}
            elif action == "media":  # (3.8.0) the music strip's play/pause, next and previous
                audiomix.media(str(data.get("key") or ""))
                result = {}
            elif action == "toggle":  # (3.8.0) a shortcut: mute / unmute one strip
                name, muted = audiomix.toggle(str(data.get("target") or ""))
                result = {"name": name, "muted": muted}
            elif action == "master":
                audiomix.backend.set_master(data.get("volume"), data.get("muted"))
                result = {}
            elif action == "devices":
                result = {"devices": audiomix.backend.devices(), "prefs": audiomix.prefs()}
            elif action == "use-device":
                audiomix.backend.set_default(str(data.get("id") or ""))
                if data.get("mic"):  # (the mic you picked is the one "Keep my mic picked" keeps)
                    audiomix.set_prefs({"mic": str(data.get("id") or "")})
                result = {"devices": audiomix.backend.devices()}
            elif action == "swap":  # the swap key: the next of your two picked devices
                result = {"device": audio_swap()}
            elif action == "prefs":
                p = audiomix.set_prefs(data)
                appwindow.set_tray_keep(p["popup"])
                result = {"prefs": p}
            elif action == "preset-new":  # (3.8.0) your own presets
                result = {"prefs": audiomix.new_preset(str(data.get("name") or ""), str(data.get("icon") or ""))}
            elif action == "preset-edit":
                result = {"prefs": audiomix.edit_preset(str(data.get("id") or ""), data.get("name"), data.get("icon"),
                                                        bool(data.get("delete")), bool(data.get("save")))}
            elif action == "preset-use":
                result = {"prefs": audiomix.use_preset(str(data.get("id") or ""))}
            elif action == "obs":  # Audio > OBS: only OBS's own sound sources
                result = {"obs": obsctl.audio_state()}
            elif action == "obs-set":
                result = {"obs": obsctl.audio_set(data)}
            elif action == "popup":  # the volume pop-up by the clock: just the volumes
                m = audiomix.backend.mixer()
                p = audiomix.prefs()
                order = {k: i for i, k in enumerate(p["order"])}  # (3.8.0) the Mixer's own order and names
                m["apps"] = sorted((a for a in m["apps"] if a["key"] not in p["hidden"]), key=lambda a: order.get(a["key"], 1e6))
                m["names"] = p["names"]
                result = m
            elif action == "popup-size":
                appwindow.volume_popup_height(int(data.get("height") or 300))
                result = {}
            elif action == "popup-hide":
                appwindow.volume_popup(None, None, None, False)
                result = {}
            elif action == "open":  # the pop-up's "open the Audio page"
                appwindow.volume_popup(None, None, None, False)
                if appwindow._window and appwindow._window.alive:
                    appwindow._window.show()
                result = {}
            else:
                return self.send_json({"ok": False, "error": "Unknown action."})
        except (audiomix.Error, obsctl.Error) as e:
            return self.send_json({"ok": False, "error": str(e)})
        except (TypeError, ValueError):
            return self.send_json({"ok": False, "error": "Something about that wasn't right. Try again."})
        self.send_json({"ok": True, **result})



def audio_swap():
    """(3.7.0) The Audio page's swap key: switch between your two picked speakers/headphones."""
    import audiomix
    p = audiomix.prefs()
    outs = audiomix.backend.devices()["out"]
    ids = [d["id"] for d in outs]
    pair = [i for i in (p["swapA"], p["swapB"]) if i in ids] or ids[:2]
    if len(pair) < 2:
        raise audiomix.Error("Pick two devices to swap between.")
    now = next((d["id"] for d in outs if d["default"]), "")
    nxt = pair[1] if now == pair[0] else pair[0]
    audiomix.backend.set_default(nxt)
    return next((d for d in outs if d["id"] == nxt), {})


def start_audio(port):
    """(3.7.0) The Audio page: its volume pop-up by the clock, and the Devices tab's two switches."""
    import audiomix
    url = f"http://127.0.0.1:{port}/audio-popup.html"
    folder = os.path.join(settings.DATA_DIR, "webview")
    appwindow.tray_click = lambda: bool(audiomix.prefs()["popup"] and appwindow.volume_popup(url, folder, WINDOW_ICON))
    appwindow.tray_quit = lambda: state.set(quit=True)
    rules = audiomix.rules
    rules.toast = lambda title, text: appwindow.toast(title, text, key="audio")
    rules.live_now = obs_live
    rules.wake()


