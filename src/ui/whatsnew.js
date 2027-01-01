// "What's new": shown once after the app updates, and any time from the question mark at the top.
// Add the new version at the top of CHANGES with each release.

const CHANGES = [
  { version: "4.4.2", items: [
    "Remote: Game mode on a Mac now locks the mouse for real, also with just the trackpad.",
  ] },
  { version: "4.4.1", items: [
    "Remote: fixed VaultHub crashing on the controlled PC when you connected to it a second time (the PC then showed as offline).",
    "Remote: Game mode now really locks your mouse into the game when you control from a Mac, so you can turn all the way round in games like Red Dead. If the lock ever fails, you'll see a short message telling you to click the picture.",
  ] },
  { version: "4.4.0", items: [
    "Calls connect much faster: no more long wait on \"Connecting...\" when you join or answer a call.",
    "Remote: new Admin rights switch (Remote > This PC). Turn it on and your other PCs can use admin windows there too, like Task Manager and installers, and open admin programs from the gear menu. Windows asks you once when you turn it on.",
    "Remote: made someone an admin? They now get the Remote page within a few minutes, no need to log out and in again.",
    "Making the window bigger or smaller is much smoother now: everything snaps along with the edge instead of sliding behind it.",
    "VaultAudio 1.1: headphone EQ is set up in one click (Headphones, Set it up for me), turning up Bass no longer makes everything quieter, and the new Boost makes your headphones louder than Windows' 100%. Every voice effect also has a new Intensity slider: drag it right for way over the top, funny voices. Update it from Apps.",
  ] },
  { version: "4.3.0", items: [
    "Remote: copy files and folders between your PCs while you're connected. Press Files at the top, or drop them on the picture. Press Ctrl+C on files on the other PC to get them here. Update VaultHub on both PCs first.",
  ] },
  { version: "4.2.0", items: [
    "VaultAudio is here: our app for your voice and your volumes. Get it from Apps (Windows only).",
    "It cleans up your mic, has an EQ and 27 voice effects, and gives every app its own volume. Pick VaultAudio Mic in Discord and OBS, and your friends and viewers hear the result.",
    "It's the first version, so try it before you go live. It comes with VB-CABLE, a free sound driver by VB-Audio, and Windows asks for permission when you install it.",
  ] },
  { version: "4.1.0", items: [
    "VaultServer is here: a small app that turns a PC into your server. Get it from Apps, on the PC that should stay on.",
    "It shares your files, runs your game servers and starts them again by itself after a restart, a crash or an update. You still use everything from Storage and Servers/Mods on your other PCs.",
    "Making a PC a server now happens only in VaultServer. Do you have one already? It keeps working, and moves over when you set up VaultServer: your worlds, mods, files and allowed PCs come along.",
    "\"Start VaultHub with Windows\" works again.",
  ] },
  { version: "4.0.0", items: [
    "VaultHub has a whole new look. Moving sand dunes behind the pages, white instead of yellow, big clean titles and smooth animations everywhere. Switch between dark and light to see the sun set and rise.",
    "New side bar: fewer things to look at, and one group open at a time. Press a + at the top to pin the pages you use most, or right-click a page to pin or hide it. Prefer a bar at the top? Settings, Appearance, Menu.",
    "Switching pages and folding the side bar are smoother: no more blink between pages, and less lag.",
    "Click \"3 online\" at the top to see who's on, and send them a message.",
    "Customize on Home and the Live console is one calm panel: switch boxes on or off, pick a size, drag to change the order, and undo a mistake. Add a box from a gallery with a picture of each, and see where it lands first.",
    "Convert is one page now. Paste a link or drop videos, songs, pictures or whole folders in the same place.",
    "MyVault is a calm list with the copy buttons always there, logos for your sites, and quick copy with Ctrl+C.",
    "Remote: your PCs are on the left and the one you pick is on the right. Copy and paste works between them, and you can lock, sleep or restart one without connecting.",
    "Remote: help a friend. Pick them in the list, they get a pop-up and press Allow, every time. They choose if you can only look or also use the mouse and keys.",
    "Storage is much tidier too, and folders can have their own color.",
    "Servers/Mods is one page with 5 tabs instead of 8. You see how friends join and who has played, even when the server is off.",
    "Chat: invite friends to your game server, mute a chat, and see everyone in a server on the right.",
    "Live has 4 tabs, channel points sounds, and buttons to raid a friend or shout someone out. Sign in to Twitch again once to use them.",
    "Projects: draw on the video with your note, and go through the fixes one by one. Recording: trim clips and make them vertical.",
    "Resolve has a new editing desk with better subtitles: word by word, a color per person and better timing.",
    "Docs, Boards, Library, YouTube, Account and Settings are redone too, and most small annoyances are gone.",
    "Installing an update while VaultHub is open no longer gets stuck on ffmpeg.exe.",
    "The Audio page moved out, because it's becoming its own app. See the new Apps page for what's coming.",
  ] },
  { version: "3.24.2", items: [
    "Storage without Tailscale: big files download and upload several times faster. Update both this PC and your server PC to get it.",
    "Storage: folders with many small files are much quicker too, because a few files come at the same time.",
  ] },
  { version: "3.24.1", items: [
    "Storage without Tailscale is a lot faster. Folders with many pictures and the Game servers tab no longer get stuck loading.",
    "Storage: it no longer disconnects during big uploads on slow internet, and if the connection drops it comes back by itself. Update your server PC too.",
    "Storage: a download that gets cut off goes on where it was. Before, half a file could be saved as if it was done.",
    "Storage: files you delete really stay 30 days in the server's bin now. Older files were removed right away.",
    "Fixed in Storage: jumping back to the folder you just left, uploads that hung with no server, false \"server PC is offline\" alerts, and videos not playing on Mac.",
  ] },
  { version: "3.24.0", items: [
    "Home does more now. One box converts a link or searches your docs, boards, games and pages, and you pick your own shortcut buttons under it. Changed your Home before? Press Customize and pick Everyday to get the new one.",
    "Home: pick up where you left off with your latest files, docs, boards and projects, and see your game servers with Start and Copy address.",
    "A cleaner look: every page got its own tidy layout, and the side bar is sorted into Create, Stream and Your PCs.",
    "Storage is simple again: what's used, what's free and your files, as cards or as a list.",
    "Convert shows your latest files under the link box.",
    "Fixed: parts of VaultHub could be missing after a slow start.",
    "Fixed: the Audio page didn't open on a PC without speakers or a mic, and Library was missing from search.",
  ] },
  { version: "3.23.0", items: [
    "Storage works without Tailscale now. Your PCs find your server PC through your VaultHub account and connect straight to it. Open Storage on any PC, press Connect, and allow it once on the server PC.",
    "Storage: drop whole folders on Files (like a video project with its footage), and download a whole folder with the download button on it.",
    "Mac: closing VaultHub or pressing Cmd+Q no longer freezes for a few seconds. It disappears right away and finishes up in the background.",
  ] },
  { version: "3.22.0", items: [
    "VaultHub is on Mac now! Download VaultHub-Mac.dmg from the same page as the Windows version (Apple silicon Macs). Almost every page works: Live, Clips, screenshots, Servers, Storage, Remote (control your PCs from the Mac), calls and more. The Audio page is Windows only for now.",
    "Fixed: connecting Bitwarden in MyVault could fail, because Bitwarden renamed its download files.",
    "Fixed: Storage's pick folder and upload buttons could fail.",
  ] },
  { version: "3.21.0", items: [
    "Servers: mod settings are easy now. Each setting shows as a switch, slider or list with its name in plain words, plus search and a Reset button. The plain file is still there under File.",
    "Servers: Distant Horizons gets a setup guide. It shows what's done, the settings that matter, and a button that builds the far land ahead of time with a progress bar.",
  ] },
  { version: "3.20.1", items: [
    "Storage: the \"old PC\" is now called your server PC everywhere.",
    "Game servers on your server PC now use their own playit.gg, so your main PC doesn't need playit open. Approve it once from your main PC, and a server you move keeps its address.",
    "Fixed: the Minecraft map (BlueMap) stuck on \"You must accept the required file download\". VaultHub now says yes for you and restarts the map.",
  ] },
  { version: "3.20.0", items: [
    "Storage has a brand new look: a live storage ring, data flowing between your PCs, your files as a list with a big preview, gauges and a drive map in Console, and Settings as its own tab. Smooth animations that stay light on your PC.",
    "Smoother pages everywhere: parts slide in when you open a page, and the tab highlight at the top of a page glides to the tab you pick. Nothing extra runs while the app sits still.",
    "Fixed: setting your old PC's Sleep to Never now really keeps it awake. It used to fall asleep after a while anyway.",
    "Fixed: changing the power plan no longer brings back the old sleep time, and Windows' hibernate timer is turned off too when Sleep is Never.",
  ] },
  { version: "3.19.0", items: [
    "Servers: new Lag finder tab. It looks inside your running Minecraft server and tells you in plain words what slows it down (piles of items, villager or mob farms, memory, mods), where in the world it is, and gives one-click fixes.",
    "Storage: new See its screen button opens your old PC in Remote, without anyone having to press Allow over there.",
    "Fixed: dropping a world .zip on a server no longer also starts Convert. VaultHub now spots world zips by what's inside, and you can drop files on Storage > Game servers too.",
    "Servers and Storage: smoother and lighter (less work every few seconds, big uploads handled better) plus a few safety fixes.",
  ] },
  { version: "3.18.6", items: [
    "ARK servers: clear steps for friends to join through Steam's Favorites list (the old Join button didn't work over playit.gg). New button opens Steam's server list.",
  ] },
  { version: "3.18.5", items: [
    "ARK servers: the Map setting now shows the map your server really uses (it always showed The Island before).",
  ] },
  { version: "3.18.4", items: [
    "ARK servers: fixed friends getting \"Unable to query server info\". VaultHub now gives ARK a second free playit.gg address for Steam's server info and makes the port numbers match.",
    "ARK servers: new Join from this PC button, plus a line friends can paste into Windows+R to join.",
  ] },
  { version: "3.18.3", items: [
    "ARK servers: the free playit.gg address now works on free accounts (it uses UDP, which is all ARK needs). Friends join by pressing Tab in ARK and pasting the open command VaultHub shows.",
  ] },
  { version: "3.18.2", items: [
    "ARK servers: fixed the server staying on \"Starting\" for ever. VaultHub now also checks if ARK answers, and reads its log properly.",
    "ARK servers: no more empty black window while the server runs.",
    "ARK servers: better at getting the free playit.gg address, and if it can't, it tells you how to add it on playit.gg in a few clicks.",
  ] },
  { version: "3.18.1", items: [
    "ARK servers: fixed setup getting stuck in a loop with \"Missing configuration\" from Steam, and the progress bar no longer jumps backwards.",
    "ARK servers: fixed \"XAPOFX1_5.dll was not found\". VaultHub now installs DirectX and Visual C++ 2013 from Microsoft the first time (Windows asks for permission once).",
  ] },
  { version: "3.18.0", items: [
    "Game servers: make your own ARK: Survival Evolved server. Pick ARK under New server, choose a map, and VaultHub downloads the free server from Steam for you.",
    "Add ARK mods by searching right in VaultHub (most popular first), then turn them on or off and change their order. Friends get the mods when they join.",
    "Friends join through a free playit.gg address. Change the map, password, difficulty, XP, taming and more in Settings.",
  ] },
  { version: "3.17.2", items: [
    "Game servers: fixed \"a secure connection couldn't be made\" on PCs that are missing some web certificates, like a freshly set up old PC.",
  ] },
  { version: "3.17.1", items: [
    "Game servers: downloads that drop (like Java the first time a server starts on a new PC) now carry on where they stopped instead of failing.",
  ] },
  { version: "3.17.0", items: [
    "New Storage page (Beta, only for the owner for now): turn an old PC into your own storage server and reach it from anywhere through Tailscale.",
    "Browse, upload and download files, and see the server's processor, temperature, drives and power from the Console tab.",
    "Photos and videos show real pictures, and you can play a video or flip through photos straight from the server without downloading.",
    "Game servers can run on your old PC: pick Old PC when you make a new server, or move one you have from its Settings. You still run it from here.",
    "Console has Settings now: change the old PC's sleep, screen, power plan, weekly restarts and more from here, wake it up, and get alerts when it's hot, full or offline.",
    "A Game servers tab in Storage: see your old PC's servers, start and stop them, and type commands in their console.",
    "On the old PC itself, Storage is now its own home screen: who's using it, live stats, its game servers and its settings.",
  ] },
  { version: "3.16.1", items: [
    "Remote: the screen size button in the bar works again.",
  ] },
  { version: "3.16.0", items: [
    "A fresh new Remote page. Each PC gets a card with a picture from the last time you used it, and This PC is now a small switch at the top.",
    "Connecting shows each step as it happens. If a PC doesn't answer, it tells you why and has a Restart Remote on it button, which often fixes a PC that got stuck after VaultHub restarted.",
    "While you control a PC, a slim bar floats at the top and slides away when you don't need it.",
    "This PC's settings open in a side panel, with a new Start VaultHub with Windows switch so Remote is ready after a restart.",
  ] },
  { version: "3.15.0", items: [
    "Servers is now Servers/Mods. The new Mods side gets mods from Thunderstore for games like R.E.P.O., Lethal Company and Valheim, with pictures, categories and one-click installs.",
    "Share a mod pack with a code: friends type it and get the exact same mods, and everyone gets new mods before they play.",
    "If the game closes right after starting, VaultHub offers to go back to the mods it last ran fine with.",
    "Update all mods in one click, see what changed, and undo it if something breaks.",
  ] },
  { version: "3.14.0", items: [
    "New Servers page (beta): make your own Minecraft server in a few clicks, with Fabric, Forge or Paper for mods and plugins. A short guide shows you how.",
    "Friends anywhere join with a free address from playit.gg (no card, no router setup). See who's online and get a pop-up when a friend joins.",
    "Add mods from Modrinth or drag in your own, change their settings, and make a modpack for friends. If the server crashes, VaultHub tells you why in plain words.",
    "Players, Map and World tabs: play time and stats, a live 3D map, and download or swap your world. Plus backups, a resource pack and your own server picture.",
    "Add friends as managers so they can run your server from their own VaultHub while your PC is on.",
  ] },
  { version: "3.13.1", items: [
    "Games should feel smooth again with VaultHub open. The Clips recorder now keeps the picture on your graphics card instead of copying every frame back and forth, which could make games stutter even with good FPS.",
    "The screenshot bar now always opens on your main screen.",
  ] },
  { version: "3.13.0", items: [
    "Screenshots! Press Ctrl+Shift+S anywhere, even in a game. Drag a box, click a window, or press Enter for the whole screen. It's copied right away, so you can paste it anywhere.",
    "A small pop-up shows your screenshot. Click it to open the editor: draw, add text, arrows, boxes and circles, crop it, or blur out names and passwords. Then copy it, save it, or delete the saved file.",
    "Change the key, the folder and more in Settings > Screenshots.",
    "Another full check-up of the whole app: every page clicked through, refreshed, and tried in small and big windows.",
    "Refreshing no longer flashes Home first: you see the page you were on right away, and the highlight in the side bar doesn't slide in from the top.",
    "F5 now loads the page you're on again (Docs, Boards, Live, Audio and the rest), not just Home and the Library.",
    "A document you had open in Docs opens again after a refresh, just like a board.",
    "Live: after a refresh the Console always draws fully, instead of sometimes stopping half way.",
    "Clips: the setup card no longer fades in again every few seconds.",
    "Home: the Your Twitch card no longer says Offline twice, and VaultHub checks for news a bit less often when nothing is going on.",
  ] },
  { version: "3.12.2", items: [
    "Live: the Game auto-detect, Earnings and Mic sound cards no longer sit on top of the Chat card.",
    "Switches that are off are easy to see again, all over the app.",
    "Live: the Co-stream name box fits, the Pre-stream check button shows once, and the mic picker matches the rest.",
  ] },
  { version: "3.12.1", items: [
    "A calmer, cleaner look all over: small labels are no longer in shouty capitals.",
    "Home tells you plainly when it can't get your channels' numbers, instead of showing an empty count.",
    "Live: the Check again and Done buttons of the pre-stream check no longer fall off the bottom of smaller windows, Esc closes the title editor, it says LIVE as soon as Twitch does, and the number boxes no longer leave one box alone on a second row in a narrow window.",
    "Little fixes: no stray empty strip under an empty Library, focus outlines show up right away when you use the keyboard, and the Audio page stops asking for sound levels when there's nothing to show.",
  ] },
  { version: "3.12.0", items: [
    "VaultHub is on your phone! Open the ? menu and pick Get the phone app, scan the code and add it to your home screen.",
    "Phone app: it now uses the same colors as VaultHub on your PC, swiping back is smooth again, and the tab bar has a new glassy look.",
    "Get a ping on your phone when a friend goes live (phone app: More > Friends going live). VaultHub on your PC tells your friends when you go live in OBS.",
  ] },
  { version: "3.11.1", items: [
    "Live preview: no more black box while you stream. It now picks a version of your stream that every PC can show, and if the picture still doesn't come through, it tells you and gives you a button to watch on Twitch.",
  ] },
  { version: "3.11.0", items: [
    "Phone app: the Live tab now has a Stream deck (Clip that, mute your mic, run an ad, go live, scenes), a Dashboard (viewers, stream health, chat where you can delete, time out or ban) and a Mixer for your PC's sound.",
  ] },
  { version: "3.10.1", items: [
    "A big check-up of the whole app: every page clicked through, sped up and tidied.",
    "In a narrow window (like half a screen), the bar at the top of Live, Convert and the other places stays on one line.",
    "In a short window, every place in the side bar fits again.",
    "VaultHub opens on the Audio page again if that's where you left it.",
    "New installs: the welcome tour and What's new no longer pop up on top of each other.",
    "Stream mode: Esc finishes Edit layout, like it does in the normal console.",
    "Live: if Twitch can't send your title for a moment, VaultHub waits a bit before asking again, instead of asking non-stop.",
    "Live: while OBS is closed, VaultHub checks for it calmly in the background, so it uses less of your PC.",
    "Convert: in a narrow window the Convert button stays in view.",
  ] },
  { version: "3.10.0", items: [
    "Stream mode: in Live, open the ··· menu and pick Stream mode. Choose a monitor and VaultHub fills it, laid out to fit its shape: tall, wide or ultrawide.",
    "Only want half the screen? Pick Top half, Bottom half, Left half or Right half, and there's room for Discord next to it.",
    "Make it yours: ··· > Edit layout, then drag any box where you want it (drop it on another box to swap them), pull a corner to resize, or add and remove boxes.",
    "New Soundboard box, so your sounds are one click away while you stream.",
    "Bigger text for chat and numbers, so you can read it from your chair, and Stream mode can start by itself when you go live.",
    "Pre-stream check: far fewer false alarms. It waits for OBS properly, finds your mic wherever it is, and only says \"too loud\" when it really is.",
    "Remote: connecting again after a drop or disconnect works now. Your PC used to show Ready but turn you away.",
  ] },
  { version: "3.9.0", items: [
    "Live works with Streamlabs Desktop too. In Live > Set up, pick Streamlabs Desktop and paste its API token (Streamlabs: Settings > Remote Control). Scenes, sound, recording, stream health and Add to Streamlabs for alerts and overlays all work.",
    "A tidier Live console: one status strip on top, Pre-stream check and Chat overlay up front, and the rest in the ··· menu.",
    "Customize is now a simple panel on the side: switch cards on or off, pick a size, drag to reorder, or start from Simple, Gaming or Everything.",
    "Chat overlay: no more outline left behind after messages fade away.",
    "Live preview: your stream shows up again (Twitch moved its video to new addresses).",
    "Live: Esc or a click outside closes the Set up box, and Twitch stats still show when Twitch is slow with your past streams.",
  ] },
  { version: "3.8.0", items: [
    "The Audio mixer is now one board: your mics, your apps and your speakers or headphones side by side, each with a volume, a mute and a level meter.",
    "Pick where each app plays with the A and B buttons, like the game on your headphones and music on your speakers.",
    "Hide anything you don't need with the little x, and bring it back with the + at the end of its row.",
    "Make your own presets: + New preset saves how everything sounds right now. Rename, update or delete them with Edit.",
    "Shortcuts: give any mic, app, speaker or preset a key, like Ctrl+Shift+M to mute your mic. They work in games too.",
    "Play/pause and skip buttons on Spotify (and other music apps), right on its strip.",
    "Rename any strip with a double-click, and drag strips by their icon into your own order.",
    "Mic test: record yourself for 10 seconds and hear how you sound.",
    "The Volume pop-up has a fresh look: a big main volume on top, and each app with its logo, name and slider.",
    "The Mic and Smart rules tabs are gone to keep Audio simple. Audio > OBS stays, just for OBS's own sound sources.",
  ] },
  { version: "3.7.0", items: [
    "New Audio page in the side bar. The Mixer has a volume and a mute for every app, with level meters, and presets like Gaming and Just chatting that set everything in one click.",
    "Volume pop-up by the clock: turn it on in Audio and click VaultHub's icon by the clock for a slider for each app, like EarTrumpet. VaultHub can start with Windows for it.",
    "Audio > OBS: the volume, mute and tracks of every OBS sound source, and \"hear it\" for each one. Audio > Mic: noise suppression, gate, compressor, an EQ and Hear myself for your mic in OBS.",
    "Audio > Smart rules: lower the music when you talk, quiet the game when friends talk in Discord, mute Discord on stream when you go live, and more. All off until you turn them on.",
    "Audio > Devices: switch between headphones and speakers (with a swap key), and keep your mic from being switched.",
  ] },
  { version: "3.6.3", items: [
    "Chat overlay: messages fade out more smoothly now, and the thin outline around the overlay is gone.",
  ] },
  { version: "3.6.2", items: [
    "Live: the pre-stream check now catches a mic that's on the wrong audio track in OBS, so viewers can actually hear you. Press Fix it and your stream gets its own track with all your sound. Your recording tracks stay just how you set them.",
    "Tidied up a lot of old code behind the scenes. Everything looks and works the same.",
  ] },
  { version: "3.6.1", items: [
    "Playing a song in the Library uses a lot less CPU now. The player bar no longer redraws 60 times a second.",
    "On PCs without a real graphics card (like a virtual PC), VaultHub turns off the see-through blur so it stays light. Everything else looks the same.",
    "Home, MyVault and Clips stop checking for updates while you're on another page or the app is minimized.",
  ] },
  { version: "3.6.0", items: [
    "Live: new Chat overlay. Your Twitch chat shows right on top of your game, see-through, and your clicks go straight to the game. Turn it on at the top of the Live page, and press Ctrl+Shift+C to hide or show it.",
    "Chat overlay and the chat on your stream in OBS: type how many seconds messages stay, and they fade out smoothly after that.",
    "Live: new Twitch stats page. Followers over time, subscribers, average viewers, your past streams and top clips, for 7, 30 or 90 days.",
    "Home: Your Twitch shows your followers, subscribers, average viewers and latest streams. Click it to open Twitch stats.",
  ] },
  { version: "3.5.1", items: [
    "Clips: fixed clips coming out empty (0:00, no picture). If a game stops the recording, VaultHub now starts it again by itself, and it never saves an empty clip.",
    "Clips and Live: the right game is named now. The game you're playing wins over other programs, like Wallpaper Engine.",
    "Live: signing in with Twitch is all you need now. Before, if you didn't also type your channel name, chat stayed empty and the pre-stream check said Twitch wasn't set up.",
    "Live: the stream preview loads more reliably, starts as soon as OBS is streaming, and tries again by itself instead of getting stuck on \"Loading\".",
    "Live: simpler Set up, with two steps (Twitch, then OBS) that show when each one is done.",
    "Live: chat keeps showing messages even if Twitch turns down your sign-in, and the Twitch/YouTube buttons only show if you use both.",
  ] },
  { version: "3.5.0", items: [
    "Clips work without OBS now. VaultHub records the last moments by itself, so you only pick a key and press it. Your graphics card does the work, so games stay smooth.",
    "Clips: choose how long a clip is (15 seconds to 2 minutes) and add your mic if you want your voice in it. Prefer OBS? You can still pick it.",
    "Live: narrow cards on the Console look right again. Text and buttons stack neatly instead of getting squeezed.",
  ] },
  { version: "3.4.1", items: [
    "Remote: new Instant mouse. You see your own arrow, so it moves the moment you move instead of trailing behind. It switches off in Game mode.",
    "Remote: new screen size button at the top. Pick a smaller size for a big screen so everything is easier to see, and the picture gets smoother too. The normal size comes back when you disconnect.",
    "Remote: mouse moves are sent right away now, for a snappier feel.",
  ] },
  { version: "3.4.0", items: [
    "New Clips page (Recording > Clips): pick a key, and pressing it saves the last 30 seconds or so as a clip, even in a game. A small \"Clipped!\" pop-up shows at the top of your screen.",
    "All your clips live in one place on your PC, named after the game. Watch them, star the best ones, sort by game, or drag one straight into Resolve or Discord.",
    "Live: put your chat on stream. Alerts page > Chat on your stream > Add to OBS.",
    "Live: smoother while you stream (lighter on OBS, fewer pop-ups when chat says your name), and a Test in OBS button on every alert.",
    "Live: Stream health is one calm line when all is good, and the Console is simpler when you're offline.",
  ] },
  { version: "3.3.3", items: [
    "Live: fixed your Twitch title being stuck on \"Loading your title...\" on the Console.",
    "Live: the ad timer settings save properly again, and the Answer, Timeout and Ban buttons in chat look right again.",
    "Fixed the recent list on Home and the dates in your conversion history.",
  ] },
  { version: "3.3.2", items: [
    "MyVault: fixed \"Couldn't find Bitwarden's tool\" when connecting. VaultHub now finds Bitwarden's newest tool a more reliable way.",
    "MyVault is Bitwarden only now: it opens on Connect your Bitwarden, and an old MyVault on the PC gets moved over (or deleted if you forgot its PIN).",
  ] },
  { version: "3.3.1", items: [
    "Search (Ctrl+K) got a cleaner look. It starts with the pages you used last, and the highlight slides smoothly between rows.",
    "Live: alert sounds now play for you too, not just on stream. Add to OBS turns this on, and there's a \"Can't hear the sounds? Fix it\" link if you added alerts before.",
  ] },
  { version: "3.3.0", items: [
    "MyVault now works with Bitwarden. Connect your account and your passwords sync to your phone and browsers too. Already using MyVault? It moves everything over for you.",
    "MyVault: folders and favorites. Star the ones you use most, and sort the rest into folders like Gaming or Streaming.",
    "MyVault: checks if any of your passwords showed up in a data leak, without sending your passwords anywhere.",
    "MyVault locks itself when you go live, and a quick PIN can open it again while VaultHub stays open.",
  ] },
  { version: "3.2.6", items: [
    "Bug sweep: we clicked through every page and button. The old gray Windows pop-up boxes are gone. Errors now show as a small message at the bottom instead.",
    "Chat: leaving a group asks with a second click on the button, like deleting does elsewhere.",
  ] },
  { version: "3.2.5", items: [
    "MyVault: Fill now types your login into websites. Before, Chrome and Edge sent it to their menu button instead.",
    "Remote: you can now set a password on a PC (letters are fine too). Type it to connect from anywhere, no one has to be home to press Allow.",
  ] },
  { version: "3.2.4", items: [
    "MyVault: fixed the Google Authenticator import. The webcam now starts right inside VaultHub, so you just hold the QR code up to it.",
    "MyVault: the page no longer refreshes every few seconds, so buttons don't miss your clicks.",
  ] },
  { version: "3.2.3", items: [
    "MyVault: new Camera app button in the Google Authenticator import. Take the photo in the Windows Camera app and it comes over by itself, then the photo is deleted. The import also stops waiting forever when the webcam won't start.",
  ] },
  { version: "3.2.2", items: [
    "MyVault: you can now pick which webcam to use when bringing codes over from Google Authenticator. The app remembers your pick, and it never gets stuck on \"Starting the webcam\" anymore.",
  ] },
  { version: "3.2.1", items: [
    "MyVault: the Google Authenticator import no longer gets stuck on \"Starting the webcam\". It skips OBS's virtual camera, lets you switch cameras, and tells you what's wrong if the webcam is busy or blocked.",
  ] },
  { version: "3.2.0", items: [
    "New: MyVault, at the top of the side bar. Your passwords, 2FA codes and notes behind a 6-number PIN, kept only on this PC. It can bring codes over from Google Authenticator, tells you about weak passwords, and offers to fill in logins for Steam, Epic and websites.",
    "Live: new Input overlay. Your keys, mouse or controller light up on stream as you press. Pick Keycaps, Glass, Outline, Controller or Key pops, then press Add to OBS.",
    "Convert: new Save to Library option. Paste a link and it goes right into the Library, without saving anything on your PC.",
    "The phone app can now send links to your PC, add Steam games, control OBS and type on Remote.",
  ] },
  { version: "3.1.2", items: [
    "Remote: new Game mode. Your mouse stays locked in the game and every key goes to the other PC. Hold Esc to get your mouse back.",
    "Remote: smoother on laptops. Windows no longer slows it down on battery, and Auto switches to a steady 30 fps when the other PC struggles.",
    "Remote: uses the graphics card to make the picture more often, and shows when the other PC is on battery.",
    "Remote: admins can use it too, with the PCs on their own account.",
  ] },
  { version: "3.1.1", items: [
    "Remote: a smoother, less laggy picture that starts sharp right away.",
    "Remote: the delay at the top is now the real one, and Picture & keys shows where it comes from.",
  ] },
  { version: "3.1.0", items: [
    "Live: new Pre-stream check. One click checks OBS, your mic, your Twitch title, alerts and your internet, with a tip or a fix for anything wrong.",
    "Calls: the call now sits at the bottom of the side bar, and there are sounds when people join, leave, mute, deafen or share.",
    "Calls: our own Share your screen window with live previews, and no more \"is sharing your screen\" bar.",
    "Test your microphone now lets you hear yourself, and there's a new Hear my own microphone switch.",
    "Remote: you can now hear the sound from the PC you control.",
  ] },
  { version: "3.0.0", items: [
    "VaultHub 3.0! Every page got a cleanup: calmer, tidier and easier to use.",
    "Home starts clean now. Press Add widgets to put on what you want, in small, medium or large.",
    "Live: alerts for follows, subs and raids now pop up right on your stream in OBS, and messages can be read out loud.",
    "Boards: lists can do things by themselves when a card lands in them, like mark it done or add a label.",
    "Remote: faster and sharper, and now with your PC's sound.",
    "Settings: Sound is split into Sound and Voice & calls, so things are easier to find.",
    "Lots of fixes: settings and sound devices are remembered, and the online count shows people, not PCs. Film assets is gone.",
  ] },
  { version: "2.43.1", items: [
    "Live: no more little freezes. VaultHub kept reading all your saved streams again for the Earnings card and the recap. Now it reads each one only once.",
    "Customize on the Live page: every card keeps its bar with the dots, sizes and X now (some lost it after a second). Done always closes Customize.",
  ] },
  { version: "2.43.0", items: [
    "Live: new card, Game auto-detect. Start a game and your Twitch game changes by itself. Pick \"Ask me first\" if you'd rather press a button. Wrong guess? Pick the right game once and it remembers.",
    "New card: Earnings. A rough estimate of what this stream and this month made from subs, bits and ads, in kroner (or any money you pick).",
    "New card: Mic sound. One click gives your mic the filters big streamers use in OBS: noise removal, silence between words, even volume and no crackling on loud laughs. Pick how noisy your room is and how loud your mic is.",
    "YouTube player: new Quality button next to speed. Pick Auto, 4K, 1440p, 1080p, 720p, 480p or 360p, and VaultHub remembers it (Q opens it).",
  ] },
  { version: "2.42.0", items: [
    "Live: when your stream ends, a recap pops up. How many watched (compared to last time), new followers, new chatters, your top chatters, clips, the best moments and whether the stream had problems.",
    "Copy recap for Discord puts a short summary on your clipboard, ready to paste. Every recap is saved in Stream stats too.",
    "New card: Co-stream. Streaming with friends? Add their Twitch name and their chat shows up in your Chat card, mixed in with a colored tag or side by side.",
    "You can write in your friend's chat right from the console, and friends on VaultHub with Twitch on their profile are one click away.",
    "Signing in to Twitch is now one button: press Sign in with Twitch, then Activate and Authorize on Twitch. No more making your own Twitch app or copying a Client ID.",
    "Calls: new noise suppression choice, DeepFilter. It's a stronger, free AI (DeepFilterNet) that takes away more background noise and keeps your voice sounding natural.",
    "Pick it in Settings › Sound or in a call's sound menu. It uses more of your computer than Strong and takes a second to start. If it can't run on a PC, VaultHub uses Strong instead.",
  ] },
  { version: "2.41.0", items: [
    "Projects (Beta): footage now goes straight from PC to PC. Nothing is stored online, so there's no size limit and it's free. No more Backblaze setup.",
    "New clips come to your PC by themselves while you and your friends have VaultHub open. If two friends have a clip, you get it from both at once.",
    "A download that stops picks up where it left off, and every file is checked when it arrives, so Resolve never opens a broken clip.",
    "It slows down by itself while you're live or in a call. Change that, or set a speed limit, in Sharing settings (the ⋯ menu on a project).",
    "New: Shot list. Write down the clips you still need and who should film them. Press Add clip on a shot and it ticks itself off.",
  ] },
  { version: "2.40.0", items: [
    "New (Beta): Projects. Edit videos together with friends. Each video gets a shared folder with everyone's footage, every saved cut, notes and music from the Library.",
    "Press Edit in Resolve and VaultHub downloads what you need and makes a timeline for DaVinci Resolve (File › Import › Timeline). Your friends' notes show up as markers.",
    "When you're done, export the timeline from Resolve and press Upload new cut. Only one person edits at a time, so nobody's work gets overwritten.",
    "Watch each cut in the app and click to leave a note at the exact second.",
    "A cleaner YouTube player: videos now open in a dark full-window view, without YouTube's title, share buttons and \"More videos\" in the way.",
    "New controls: a yellow progress bar you can click or drag, play/pause, skip 10 seconds, volume, speed, captions and full screen. They hide while you watch and come back when you move the mouse.",
    "Player shortcuts: Space to pause, arrows to skip or change the volume, M to mute, F for full screen, C for captions, Esc to go back.",
  ] },
  { version: "2.39.0", items: [
    "Servers: drag channels to move them, like on Discord. Drop one on a category name to move it there.",
    "Drag yourself into another voice channel to switch. The owner and mods can drag other people into another voice channel too.",
    "When someone leaves a voice channel, they're gone from the list right away (it could take up to half a minute before). Closing VaultHub takes you out of the call straight away.",
    "Fixed: moving channels up and down in server settings didn't save.",
    "Remote: clicking near the top of the other PC's screen (like a browser's tabs or title bar) no longer stops the session. Only a real click on Stop on that PC, or Ctrl+Alt+End, stops it.",
    "Remote: the page no longer opens empty when VaultHub starts on it.",
    "Check for updates works again when GitHub is busy, and Settings tells you if the check couldn't get through.",
    "You stay signed in to Twitch in the Live console after an update or restart.",
  ] },
  { version: "2.38.1", items: [
    "Remote: PCs no longer say \"key changed\" after VaultHub restarts or updates. Allow each PC once more with the 6-digit code, and after that it stays allowed.",
  ] },
  { version: "2.38.0", items: [
    "Calls: your picture lights up green while you talk, like on Discord, in the call card, voice channels, the members list and the video tiles.",
    "When you share your screen, you now see it too (\"Your screen\"), so you know what friends are watching. If a friend shares at the same time, switch between the two at the top.",
    "The call card at the top no longer covers the page: the page moves down under it.",
    "Sharing your PC's sound is asked only once now, with the \"Share system audio\" switch in the Windows window.",
    "Remote: switching to another screen no longer gets stuck on \"Connecting\". If the home PC's screen sender ever stops, VaultHub starts it again by itself within half a minute.",
  ] },
  { version: "2.37.0", items: [
    "Servers in Chat: make a home for your crew with text and voice channels, roles with colors and permissions, and invites by name or code.",
    "Auto-posts: VaultHub posts by itself in the channel you pick when someone uploads, goes live, hits a subscriber milestone, shares a POV, adds a sound or posts a game, with your own message.",
    "Voice channels: click and you're in, with no ringing. A \"Voice connected\" bar lets you keep chatting elsewhere.",
    "Zoom in on a shared screen in calls with the mouse wheel or + and -, and drag to look around.",
    "New Remote place (owner only): use your own PCs from anywhere with your mouse, keyboard and sound. The first time, you allow each PC on that PC with a 6-digit code; a yellow bar shows while it's controlled and Ctrl+Alt+End stops it.",
    "Fixed: you could get stuck as \"already in a call\" after the app closed during a call.",
  ] },
  { version: "2.36.0", items: [
    "Multistreaming in the Live console: stream to Twitch, YouTube, Kick and TikTok at the same time, with a switch for each site. OBS sends one stream to VaultHub, and VaultHub passes it on (it doesn't encode it again, so it hardly uses your PC).",
    "VaultHub sets up OBS for you: turn multistreaming on and OBS sends to VaultHub, turn it off and OBS goes straight back to Twitch. No OBS settings to change by hand.",
    "Upload speed check: see how many sites your internet can handle, and a clear warning with one-click buttons if it gets too slow while you're live.",
    "While you multistream, closing VaultHub asks first: keep streaming, hide it to the little icon by the clock, or close and stop the stream.",
    "New Ad timer card: see when your next Twitch ad break comes, run it yourself at a good moment or snooze it. It can tell chat a minute before and switch OBS to your BRB scene during the ads. (Sign in to Twitch again once so VaultHub may see your ads.)",
    "Scrolling in Settings or a popup no longer scrolls the page behind it.",
  ] },
  { version: "2.35.0", items: [
    "New Trash bin in Settings > Trash: deleted documents, boards and Library sounds wait there for 30 days. Put them back with one click, or delete them for good. After 30 days they go away on their own.",
    "Shared documents and team boards you delete go to your Trash too, and sounds deleted from the Library go to the owner's and admins' Trash (with their stars and playlists, if you put them back).",
    "Desktop notifications: Windows pop-ups for messages, calls, invites, board cards due soon, new comments on your channel, game sales, friends going live and finished downloads. Click one to jump straight there. They stay quiet while you're live or recording, and Settings > Notifications turns them on or off.",
    "VaultHub opens in its own window again, where you left it, and clicking it again brings that window to the front.",
    "Signing out of Twitch now cancels the login on Twitch too.",
  ] },
  { version: "2.34.0", items: [
    "New Live place in the side bar: a streaming console for Twitch and YouTube. It lights up red with LIVE while you stream.",
    "Console: how many people watch on each site, time live, new followers, subs and Super Chats, and how fast chat is going, all on one page.",
    "A live graph of viewers with marks where raids came in, and your goals for the stream with progress bars.",
    "Stream health from OBS: upload speed, dropped frames, FPS, CPU, graphics card load and plain-word warnings when something goes wrong. It also checks that OBS is recording and how much disk space is left.",
    "Make the Console yours: press Customize to drag cards around, make them wider or narrower, change the chat's height, or take cards off and add them back.",
    "OBS card: see OBS's live picture right in VaultHub, switch scenes with buttons or hotkeys (even in a game), watch and mute your sound sources, start or stop recording, and save replays. OBS can stay minimized.",
    "Clips: clip your Twitch stream with one big button or a hotkey that works even in a game, then copy the link or edit it on Twitch.",
    "Chat modes: turn on slow mode, followers-only, subs-only, emote-only, no repeats or Shield Mode with one click.",
    "New chatters: people chatting in your channel for the very first time get their own list, with a Say hi button so nobody gets missed.",
    "Change your Twitch title, game and tags right from the Console, with a game search and your recent games one click away (sign in to Twitch in Set up).",
    "Preview: watch your own stream right in the Console, with sound, the way viewers see it. It starts muted, so your stream doesn't echo (wear headphones if you turn the sound on).",
    "Twitch and YouTube chat in one box. Write back, delete messages, time out or ban people, and pop the chat out into a small window that stays on top of your game.",
    "Soundboard: put sounds from the Library on buttons and play them with a key, even while you're in a game.",
    "Alerts: a sound and a pop-up for new followers, subs, raids, Super Chats and when someone says your name.",
    "Stream stats: after each stream, see how it went, compared to last time, with the best moments to cut clips from.",
    "All free: no paid services. Set it up with the button at the top right of the Live page.",
  ] },
  { version: "2.33.0", items: [
    "A cleaner app: the side bar now has just 8 places. Convert, Library, Recording (Games and POVs) and YouTube each hold their pages in a bar at the top, so nothing feels like a maze. Ctrl+K still finds every page.",
    "Home has four start buttons for the things you do most.",
    "The Account page is all new: your profile is the page. Click the banner or your picture to change them, and type your status and bio right on it.",
    "Ready-made banners (Galaxy, Sunset, Ocean, Grass, Plain), a colored, glowing or rainbow ring around your picture, and any color you like.",
    "Showcase: pin up to 3 of your videos, sounds or games to the top of your profile.",
    "The Account page has tabs now: Profile, Account, Invites and People. The Save button only shows up when you changed something.",
    "Invite codes: new accounts need a code. The owner and admins make them in Account > Invites and pick how long they work and how many people can use them.",
    "Your devices: see every PC you're logged in on, and log one out (or all the others) in Account > Account.",
    "Safer passwords: new ones need at least 8 characters and can't be a common one. Too many wrong tries lock the login for longer each time.",
    "Your Google and Library sign-ins saved on this PC are now locked with Windows, so other programs can't read them.",
    "Outside web pages now open in your browser, and only VaultHub itself can use your mic and camera.",
    "New Comments page (in YouTube): every comment on your YouTube channel, split into just Unread and Read. The number on the side bar shows how many wait for you.",
    "Answer right there: click Answer, type, and press Send (or Ctrl+Enter). The next comment opens by itself, so you can go down the list fast.",
    "Quick answers: save answers you use a lot, like \"Thanks for watching!\", and add them with one click.",
    "When someone answers you back, the comment goes back to Unread. Press \"Mark as read\" on ones you don't want to answer.",
    "Pick one video, search the comments, let through comments YouTube held back, or hide spam from your channel.",
    "It uses the same Google sign-in as Channel stats. The first time, Google asks one more time so VaultHub can post your answers. It's free.",
  ] },
  { version: "2.32.1", items: [
    "Fixed Customize on Home: the widgets, their buttons and the \"Add a widget\" list look right again (they showed up as big gray boxes).",
    "Customize is tidier: each card gets a small set of buttons in its corner instead of a second title.",
  ] },
  { version: "2.32.0", items: [
    "Stream alerts: when a friend goes live on YouTube or Twitch, you get a ping in the bell, and a Windows notification if the app is behind other windows. Click it to watch.",
    "Who's live right now shows at the top of Home, with the stream's picture, title and how many are watching. Their profile shows it too.",
    "Put your Twitch next to your YouTube channel in Account > Edit profile, so your friends get a ping when you go live.",
    "Don't want the pings? Turn off \"Friends going live\" in Settings > Notifications.",
    "Home is yours now: click Customize to drag widgets around, make them wide or narrow, take them off, or add new ones: Calls, Game sales, Your channel, Recent docs, Due on your boards and Notifications. Each account keeps its own layout.",
    "Files: drop a whole folder (or click \"choose a folder\") to convert everything inside it, subfolders too.",
    "New Watched folders in Files: pick a folder, like where OBS saves recordings, and anything new in it gets converted by itself while VaultHub is open.",
  ] },
  { version: "2.31.0", items: [
    "New themes in Settings: Dim (a softer dark gray) and Warm (cozy brown tones), next to Dark, Black and Light.",
    "Pick any color you like for the buttons and highlights, not just the ready-made ones.",
    "Put your own picture behind every page in Settings > Background. It sits under a soft shade so text stays easy to read.",
    "Chat: answer a message with Reply (it shows what you answer, and a click on it jumps there), or start a thread under a message for a side talk that doesn't fill up the chat.",
    "Pin important messages with the pin button. The pin at the top of a chat shows them all. In the chat with everyone the owner and admins can pin; in groups and private chats everyone can.",
    "Voice messages: click the microphone, talk, and send. Play them at 1x, 1.5x or 2x, and click the waveform to skip ahead.",
    "React with any emoji (there's a search), edit your own messages (or press the up arrow), and delete them like before.",
    "GIFs and stickers: paste a GIPHY or Tenor link, send a GIF from your PC, or pick a sticker like GG, W or LET'S GO. Star GIFs to keep them for later.",
    "Links show a card: YouTube videos and Steam trailers play right in the app, and other pages show their title and picture.",
    "Search a chat for old messages (Ctrl+F), and scroll up to read further back than before.",
    "Set your status at the bottom left: Away, Busy, Recording, Editing, Gaming or Streaming, plus a short line like \"Editing ep 4\". Friends see it next to your name.",
    "Polls: click + next to the message box, ask a question, and everyone votes. You can let people pick more than one answer and end the poll when you're done.",
  ] },
  { version: "2.30.0", items: [
    "New how-to-use tour: it now shows everything added lately, like the Resolve tab, calls, profiles, Boards and Games, POVs and Film assets, Channel stats, Titles & tags and Ctrl+K search. It pops up once after this update, and you can watch it again from the question mark at the top (turn the voice on for a friendly walkthrough).",
    "Calls: click a friend's picture in a call to turn them down or up (to 200%). It's remembered for next time, and you also see how good their connection is.",
    "Signal bars on everyone in a call, and calls hold up better on bad Wi-Fi: sound stays smoother and a dropped connection comes back faster.",
    "Push to talk: pick any key or mouse side button in the call's settings or Settings > Sound. It works while you're in a game too.",
    "Sound board: the new button in a call plays Library sounds for everyone. Your favorites come first.",
    "Record a call: the red button saves everyone's voices as an MP3 in your save folder. Everyone in the call sees that it's being recorded.",
    "Share your PC's sound with your screen, so friends hear your game or music too.",
    "The Friends page is taken out for now, so the side bar is back to how it was (Ctrl+1 to 9 go to the same pages as before 2.29.0).",
  ] },
  { version: "2.29.0", items: [
    "New Friends page (right under Home): see what your friends made and did, newest first, by day. New YouTube uploads, POVs they shared, games they posted, want to record, started recording or finished, sounds they added to the Library and changes on your team boards.",
    "Click a video to watch it (or Download to get it as MP3 or MP4), a game or board to open it, a sound to play it, and anyone's face to see their profile. Click a face at the top to see only what that person did.",
    "Pick Today, This week or the last 2 weeks, filter by Videos, POVs, Games, Sounds or Boards, and turn on Mine too to see your own stuff as well.",
    "The side bar shows how many new things your friends did. New videos from friends and games they start or finish recording also show up under the bell (turn it off in Settings > Notifications).",
    "On someone's profile, See activity opens the Friends page with only them. Friends' videos show up once they add their YouTube channel on their profile.",
    "Calls sound much better: voice now goes at 128 kbps by default (about 4 times what calls used before), and your voice goes first when the internet is busy, ahead of shared screens and cameras.",
    "Pick your own sound quality, from 32 to 510 kbps, in the call's sliders menu or Settings > Sound. It changes right away, even in the middle of a call.",
    "New Music mode: stereo sound with no cleanup, for music, singing or game sound through your microphone. Use headphones with it.",
    "New Titles & tags page (under Tools): type your title and get a score with tips, see how it looks on a phone and in search, get other ways to say it, and grab the tags and hashtags the top YouTube videos for your topic use.",
    "Compare two videos: in Channel stats, put two of your videos (or any YouTube link) side by side and see views, views a day, likes and comments, with the better one lit up and a short summary. Signed in with Google you also get watch time, how much people watched, and their first 30 days as a graph.",
  ] },
  { version: "2.28.0", items: [
    "Notifications: a new bell at the top shows everything new in one place: messages and @mentions, invites to docs and boards, games on sale, new POVs from friends, finished downloads and app updates. Click one to go straight there.",
    "New things also pop up as a little card in the bottom corner, and as a Windows notification when VaultHub is behind other windows or minimized. Click it to jump right in.",
    "Need quiet? The moon button under the bell turns on do not disturb for an hour. Pick what can notify you in Settings > Notifications.",
    "Side bar: click a group's name (Convert, Create, Tools) to fold its pages away, and click again to bring them back. VaultHub remembers it. The page you're on always stays visible, and a folded group shows a dot when something inside is new.",
  ] },
  { version: "2.27.0", items: [
    "New Channel stats tab (under Tools): paste your channel link to see your subscribers, views, newest uploads with likes and comments, how each one does next to your usual, and your top videos. A graph fills in day by day.",
    "Want more? Sign in with Google on the Channel stats tab to see watch time and where your viewers come from (search, Shorts feed, suggested videos). The tab walks you through the one-time setup.",
    "Find music: the Library's Find sounds window (now Find sounds & music) has a Music tab. Pick a mood like Chill or Epic, listen, and download copyright-free songs or add them to the Library. 'Safe for monetized videos' is on by default, and songs that need credit have a Copy credit button for your video description.",
    "Search everything: press Ctrl+K (or click Search at the top of the side bar) to jump to any page, document, board or game. Paste a link in it to convert it right away.",
    "Keyboard shortcuts: Ctrl+1 to 9 go to the pages in the side bar, Alt+Left and Alt+Right (or your mouse's side buttons) go back and forward, Ctrl+N makes something new on the page you're on, and Ctrl+, opens Settings.",
    "Press Ctrl+/ (or find Keyboard shortcuts under the ? button) to see every shortcut in the app.",
  ] },
  { version: "2.26.1", items: [
    "Library: the waveform in the player at the bottom shows again on smaller windows, and so do the small ones in the list.",
    "The player bar fits small windows now, so the volume slider no longer runs off the edge.",
    "The Library opens about 3 times faster, and a waveform that can't load stops blinking.",
    "Popups and the tour fit better on short windows, and Docs scrolls a bit smoother.",
  ] },
  { version: "2.26.0", items: [
    "Profiles: click anyone's name or picture (in the chat, Boards, Games, POVs, Docs, the Library and calls) to see their profile.",
    "A profile shows their banner, bio and status, whether they're online or in a call, their newest YouTube videos (they play right in the app), and the games, POVs and sounds they shared.",
    "Message, call or invite a friend to one of your team boards straight from their profile.",
    "Make yours: on the Account page, pick a banner, your color, a status line, a few words about you and your YouTube channel, and choose what friends can see.",
    "Check for updates: when you click Check now in Settings and there's a new version, Settings closes so you can see the update right away.",
  ] },
  { version: "2.25.0", items: [
    "Watch videos right here: clicking a friend's new video now plays it inside VaultHub instead of opening your browser. Press Esc or the X to close it.",
    "Slow motion or faster: pick a speed from 0.25x to 2x under the video. The gear button in the player also has the quality.",
    "Works on Home (newest uploads and activity), on the Stats page and in Games (the video you made, and the YouTube videos about a game).",
    "If a video's owner only lets it play on YouTube, you get a button to open it there instead.",
    "Settings > Sound: pick your speakers or headphones and your microphone, test them, and choose noise suppression. Calls use the same choices, and the app's sounds play on the speakers you picked.",
  ] },
  { version: "2.24.3", items: [
    "Fits small screens: on a laptop or a small window, the side bar names (Convert, Create, Tools) are no longer cut in half.",
    "Home: the newest uploads line up neatly on smaller screens, and the Watch and Convert buttons stay inside their cards.",
    "Docs, Resolve, Library, Games and Film assets also make better use of the room on small screens, so nothing gets squashed or cut off.",
  ] },
  { version: "2.24.2", items: [
    "Calmer side bar: the highlight no longer stretches and wobbles when you switch pages.",
    "It slides quickly to a page close by, and simply fades in on a page further away instead of flying past everything.",
  ] },
  { version: "2.24.1", items: [
    "Smoother Library: with lots of sounds, typing in search used to stutter. Now it stays smooth, and the Library opens faster.",
    "History opens faster when you have a long list of downloads.",
    "The side bar does less work in the background (it looks the same), so everything moving on the page has more room to stay smooth.",
    "Resolve: the Add a video button was squashed flat. It's a proper button again.",
  ] },
  { version: "2.24.0", items: [
    "New Resolve tab (beta, still being worked on): add a video, watch it right away, then pick what VaultHub should do with it.",
    "Subtitles: VaultHub listens to the speech and writes it down, all on your PC (on an NVIDIA graphics card it's many times faster). It finds the sound track with your voice, learns names you type in, and lines up each line with when you really talk.",
    "Read along with the video in VaultHub, fix words and nudge lines, then click Put in Resolve. In Resolve, File › Import › Timeline gives you your video with every subtitle as Text+, ready to style and animate.",
    "Cut the silence: makes a timeline without the quiet parts (every cut can still be changed in Resolve), or a new video if you like.",
    "Fix for Resolve: videos from OBS, games and phones become a .MOV that Resolve edits smoothly, with the sound in sync and every sound track kept separate.",
    "Project folder: make a folder for your video with Footage, Audio, VFX and more. While it's on, the things you download or make in VaultHub land in the right place.",
    "Boards: use your own picture as a board's background. Open the board's menu, then Change background, and click + or drop a picture there. On team boards everyone sees it.",
    "Boards: delete a board for good right from its tile on the Boards page (hover it and click the bin), or from the board's menu.",
  ] },
  { version: "2.23.0", items: [
    "Docs: editing a PDF works better with any PDF. Icons made of several parts (like a person icon) are now picked up as one piece, and picking something up never changes how it looks.",
    "Text you change takes the same room as the old text, so the line doesn't shift, and bold words in a line stay bold.",
    "The PDF toolbar got a cleaner look: it's solid, the labels have room, and Copy and Delete for pictures are up there now.",
  ] },
  { version: "2.22.1", items: [
    "Faster and smoother all over: the Film assets tab uses far less power while it sits there, and the app checks for news less often when it's minimized.",
    "The app reuses its own files instead of loading them again, and Docs, PDF editing and the Library do less work while you type, drag or play.",
    "Boards: dragging cards no longer drops the wrong one, and a friend's edit no longer throws away what you're typing.",
    "POVs: only friends you sent a video to can download it, and cancelled or expired downloads clean up after themselves.",
    "Lots of smaller fixes in Docs, Games, Film uploads and calls.",
  ] },
  { version: "2.22.0", items: [
    "POVs: friends pass videos on. Once you've downloaded a video, you can send it to others too, while VaultHub is open and its timer runs.",
    "So when the one who recorded it has their PC off, you can still get it from a friend who already has it. The card says who is ready to send.",
  ] },
  { version: "2.21.1", items: [
    "POVs is simpler: click \"New video\", give it a name, pick how long it stays up, choose the file and click Save. No sessions to make first.",
    "All the videos are in one list, newest first. A download is saved with the name it has in the list.",
  ] },
  { version: "2.21.0", items: [
    "New POVs tab: recorded a game together? Make a session, and everyone adds their own recording so the others can download their POV.",
    "Nothing gets uploaded, so it's free and any size works: the video goes straight from your friend's PC to yours. They need VaultHub open while you download (a green dot shows when they're ready).",
    "When you add your POV you pick how long it stays: 1 hour, 6 hours, 1 day, 3 days, 1 week, or until you remove it. Then it's gone from the tab by itself (the video stays on your PC).",
    "A download that stops (internet gone, app closed, or you clicked Pause) goes on from where it was.",
  ] },
  { version: "2.20.0", items: [
    "Docs: in a PDF you can now edit everything, not just the text. Click an icon, a dot (like the rating dots on a CV) or a picture to pick it up.",
    "Then drag it somewhere else, give it a new color, make it bigger or smaller with - and +, copy it or delete it. Two new grays are in the colors, handy for \"empty\" rating dots.",
  ] },
  { version: "2.19.2", items: [
    "Docs: in a PDF you opened \"just as it looks\", text you already changed can be clicked and changed again. Before, clicking back into it sometimes did nothing.",
  ] },
  { version: "2.19.1", items: [
    "Docs: centered (and right-side or indented) lines stay that way when you go to another page and come back, and when you save. Lines that already lost it need to be centered once more.",
  ] },
  { version: "2.19.0", items: [
    "Docs: a PDF can now open just as it looks, like in Edge. When you import one, pick \"Keep how it looks\" and click any text to change it.",
    "You can also add new text, draw, highlight, erase and add pictures on top of the PDF, then click \"Download PDF\" or print it.",
    "Want normal text you can restyle freely instead? Pick \"Turn into a document\" when you import, or use Tools > \"Turn it into a normal document\" later.",
    "PDF imports that turn into a document got better too: two-column pages (like a CV with a sidebar), bold text, numbers and centered lines come out right more often.",
  ] },
  { version: "2.18.0", items: [
    "Docs: you can import a PDF now. Click \"Import a PDF\" on the Docs page (or drag a PDF onto it) and it turns into a normal document you can change however you like: text, headings, lists, tables and pictures.",
    "Movie scripts in a PDF come in as a real script, with scenes, characters and dialogue in the right places.",
    "Inside a document, File > \"Import a PDF as a page\" adds a PDF as a new page.",
    "It all happens on your computer, nothing gets uploaded. A scanned PDF (a photo of paper) comes in as a picture, since there's no text in it to edit.",
  ] },
  { version: "2.17.4", items: [
    "Docs: changing the text size on an empty line (or with just the text cursor somewhere) works now. Before, the size jumped back, for example to 48 under a big title, and what you typed came out the wrong size.",
    "Docs: double-clicking the size box to pick the number no longer makes the new size go nowhere.",
  ] },
  { version: "2.17.3", items: [
    "Docs: copying a centered (or right-side) line and pasting it on another page keeps it centered. Before, it showed up on the left while the buttons said it was centered, and you couldn't change it. Lines that already got stuck like that fix themselves when you open the document.",
    "Docs: copied text no longer brings the page's colors and font along, so it matches the rest of your document.",
    "Settings: the X in the corner works when you click right in the middle of it.",
  ] },
  { version: "2.17.2", items: [
    "Bug fixes: a change on a board is no longer lost if you close the board right after making it (or close the app). If saving fails for a moment, it tries again by itself.",
    "Games without a picture now still show their Recording, Done and sale tags.",
    "Games are smoother: the list doesn't redraw itself every 30 seconds when nothing changed, the \"New sale!\" tag pulses without slowing the page, and games Steam can't read aren't asked about over and over.",
    "Film assets: clips added right as the app finished the last one could get stuck on \"waiting\". Fixed.",
    "Calls let go of everything properly when they end, so many calls in a row don't slowly use more of your computer.",
    "Home opens a bit faster.",
  ] },
  { version: "2.17.1", items: [
    "Game prices in the Games tab are always in Norwegian kroner (NOK) again, no matter who posted the game. Older games switch over by themselves.",
  ] },
  { version: "2.17.0", items: [
    "Sale alerts in Games: when a game in your list goes on sale (or turns free), the Games tab gets a little number and a banner shows you which ones. Cards get a \"New sale!\" tag.",
    "Watch the Steam trailer right inside the game window, before the pictures.",
    "YouTube check: see how big a game is on YouTube (how many views gameplay videos get) and sort the list by \"Biggest on YouTube\".",
  ] },
  { version: "2.16.0", items: [
    "New Games tab! Paste Steam links of games you might record for YouTube, and they show up as cards with the Steam picture, price, description and reviews.",
    "Paste a whole bunch of links at once (straight from Discord) and add a note about why you posted a game.",
    "Give a thumbs up to games you want to record, and mark each game as Idea, Recording or Done. When it's done, add the YouTube link.",
    "Open a game to see its pictures, talk about it with your friends and open it in Steam. Filter by Free, On sale or Co-op, and see sales right away. Prices update by themselves.",
  ] },
  { version: "2.15.0", items: [
    "New Film assets tab, like ActionVFX! Explosions, fire, smoke, sparks, muzzle flashes and more, in packs you can share with your friends.",
    "Put your mouse on a pack to watch its preview, open it to see every clip, and download the whole pack or just one clip, ready to drop into Resolve or Premiere.",
    "The owner and admins make packs with + New pack and drop clips in. The app makes the previews by itself, and big files are fine.",
    "The clips go in the owner's own free Backblaze storage (10 GB free). The owner sets it up once in the Film assets tab.",
  ] },
  { version: "2.14.0", items: [
    "Smoother everywhere! Folding the side bar is now one clean move: the icons stay put, the names fade and the highlight glides along.",
    "Fixed the highlight sliding down from the top when you resize the window.",
    "Switches now use your color instead of green, so everything matches.",
    "Tidier Boards and Home: new dashed \"Create new board\" tiles, matching Log in buttons, and a calm grey dash while the channels load.",
  ] },
  { version: "2.13.0", items: [
    "Turn on your camera in calls with the new camera button. Everyone in the call shows up as a tile, and a green outline shows who's talking.",
    "When someone shares their screen, the cameras sit in a row under it. Make it all small in the corner any time.",
    "AI noise suppression: keyboard clicks, fans and background noise get taken away, so only your voice comes through. It's on by default.",
    "Pick how strong it is (Off, Standard, Strong or Max), and which camera to use, with the sliders button in a call.",
  ] },
  { version: "2.12.0", items: [
    "New Boards tab, like Trello! Make boards with lists and cards, and drag the cards along as things get done. Start empty or with a ready setup, like YouTube video.",
    "Open a card to give it labels, a due date, a description, checklists, links, a cover color and comments. Use the pencil or right-click a card for quick changes.",
    "Team boards: pick Team when you make a board and invite your friends. They get an invitation in their Boards tab, and everyone's changes show up for the others in a few seconds.",
    "On team boards you can put people on cards, see who's looking at the board right now, and filter to only your cards.",
    "Boards that are Just me stay on your computer, and nobody else can see them.",
  ] },
  { version: "2.11.0", items: [
    "Group calls! Press Call in a group chat and everyone online can join. Already a call going? The button says Join call. Up to 9 people.",
    "See who's talking: a green ring lights up around their picture.",
    "New Deafen button: you hear nobody and nobody hears you. Everyone can see when someone is muted or deafened.",
    "Pick your microphone and your speakers or headphones with the sliders button in a call. The app remembers them.",
    "Screen sharing got options: pick 360p up to 1440p and 15, 30 or 60 fps, switch to another screen with Change screen, and pick whose screen to watch when more than one person shares.",
  ] },
  { version: "2.10.0", items: [
    "Calls! Open a private chat and press Call at the top to talk to your friend.",
    "Share your screen in a call: press the screen button and pick a window or your whole screen. Their screen opens big, and you can make it small or full screen.",
    "Someone calling you? A card pops up with Answer and Decline, even when the chat is closed, and the app blinks in the taskbar.",
    "Mute yourself any time, and see how long you've been talking. Missed calls show up in the chat with a Call back button.",
  ] },
  { version: "2.9.0", items: [
    "Playlists in the Library! Make your own lists of the sounds you use most. Only you can see them.",
    "Click the new playlist button on any sound to put it in a playlist, or to make a new one right there.",
    "Invite friends to a playlist: they can see it and add sounds to it too. Rename it or delete it any time.",
    "Press Play on a playlist to start it, and skip through its sounds with the player bar.",
  ] },
  { version: "2.8.0", items: [
    "Folders in Docs! Press New folder to keep a project together, and put folders inside folders too.",
    "Drag a document onto a folder to put it in there, or use ··· and Move to folder.",
    "Keep everything for one film in one document: press + above the page and add a movie script, a shot list or notes. Each one gets its own tab and its own guide.",
    "A new kind of document: Story and ideas, for writing down your story and everything you think of.",
    "Your Docs settings (like the dark page) are now remembered after you close the app.",
    "Make a copy now keeps all the pages of a document.",
  ] },
  { version: "2.7.0", items: [
    "A new, simpler look! All the pages are now in a sidebar on the left, sorted into Convert, Create and Tools.",
    "Fold the sidebar with the button next to the name to make it just icons, and open it again the same way.",
    "The version you're on now shows right under VaultHub.",
    "A tidier Settings window with pages on the left: General, Appearance, Sound and Performance.",
    "The chat now opens next to the sidebar, so your pages stay one click away.",
  ] },
  { version: "2.5.1", items: [
    "Smoother everywhere: scrolling, the chat and long download lists take a lot less work now, and the app rests when it's minimized.",
    "Waveforms in the Library show up much faster, because everyone shares them.",
    "Your save folder isn't forgotten any more when its drive (like a USB stick) is unplugged.",
    "Updates are safer: a download that gets cut off is never installed, and the app closes properly first.",
    "Half-made files from stopped downloads get cleaned up in every folder, not just the main one.",
    "Closing the trim editor stops a clip that's still downloading.",
    "Lots of chat and group fixes, like leaving a group that's gone, and old chat pictures getting cleaned up.",
    "Docs: a picture that's too big to share now says so, and you're asked before leaving with changes that didn't send.",
  ] },
  { version: "2.5.0", items: [
    "Genres in the Library! Pick Music, SFX or Ambience and a list of genres shows up on the left, like Action, Chill or Whooshes.",
    "Put a sound in a genre with the pencil button, or pick the genre when you upload.",
    "Memes and Other are gone: meme sounds are now in SFX under Memes, and the rest is in SFX.",
    "A new, clearer glass look: see-through glass with bright edges, all over the app.",
  ] },
  { version: "2.4.0", items: [
    "A new logo: a white V on black.",
    "The chat is a whole page now, like Discord. Open it with the new chat button at the top.",
    "On the left you'll find the everyone chat, your groups and your private messages.",
    "Make your own groups with the + next to Groups, and only the people you pick can see them. Add more people later, rename the group or leave it from the buttons at the top.",
    "Give a group its own picture: open Group settings and click the picture.",
    "Start a private chat with anyone using the + next to Private messages.",
  ] },
  { version: "2.3.0", items: [
    "The app has a new name: VaultHub! Your settings, login, docs and history all stay.",
    "Drag a page onto another page in Docs to put it under that page. Drag near the top or bottom edge to move it above or below instead.",
    "Links in docs show a hand when you point at them, and one click opens them.",
    "Black text is now easy to read on the dark page: it turns white (coloured text keeps its colour).",
    "The tour has a new Docs part, and it opens once for everybody after this update. Watch it again any time from the question mark at the top.",
  ] },
  { version: "2.2.0", items: [
    "Collab docs are live now: you see the other person typing right away, and there's no Save button to press any more.",
    "Pages in a document: add pages with the + on the left side, and pages under a page with the ··· button.",
    "Comments in Collab docs: select some words and press the yellow bubble (or Ctrl+Alt+M). Everyone can reply, and you can mark a comment as done.",
    "The new moon button at the top switches the page to black (dark page) or back to white. It's just for you, others keep their own look.",
    "Who's online in a document only shows at the top now, not twice.",
  ] },
  { version: "2.1.0", items: [
    "New document now asks what you want to write: a movie script, video script, shot list, storyboard and more.",
    "Every new document starts completely empty. A short guide next to the page explains how to write that kind of document.",
    "Shot lists, storyboards and call sheets can add an empty table with the right columns in one click.",
    "Close the guide with the X, and bring it back with View, Writing guide.",
  ] },
  { version: "2.0.0", items: [
    "New Docs tab: write documents and movie scripts right in the app, with a page that looks like Google Docs.",
    "Local docs stay private on your computer. Collab docs let you invite people with an account, and only the people who joined can see them.",
    "Templates for a movie script, video script, treatment, storyboard and call sheet, plus fonts, page setup (Letter or A4, margins, paper colour) and zoom.",
    "Docs only save when you press Save or Ctrl+S. If you leave with changes, the app asks if you want to save.",
  ] },
  { version: "1.35.0", items: [
    "A fresh Apple-inspired look: a cleaner font, big bold headlines and Apple's own soft greys in dark and light mode.",
    "The Library list is one neat rounded card with thin lines between sounds, like the iPhone Settings app.",
    "On/off options are now iPhone-style switches, and Settings is laid out in tidy grouped rows.",
    "Rounder buttons and softer corners everywhere, plus easier-to-read links in light mode.",
  ] },
  { version: "1.34.0", items: [
    "Liquid glass everywhere: cards, buttons, menus, popups, the chat and the player are all frosted glass now.",
    "The player floats at the bottom of the Library as a glass bar, and the page softly blurs behind popups.",
    "Fixed: the tab bar no longer covers Settings or other popups, and the chat no longer hides the player's buttons.",
    "Fixed: in a small window the Library categories scroll sideways instead of getting cut off, plus a few smaller fixes.",
  ] },
  { version: "1.33.0", items: [
    "New tabs: a floating glass bar at the top (like Artlist) that's much easier to see, and it stays with you when you scroll.",
    "Every tab has its own little icon, and a glass bubble slides smoothly to the one you pick.",
    "In a small window the tabs show just their icons. Point at one to see its name.",
  ] },
  { version: "1.32.0", items: [
    "The Library checks its sounds for you: anything that turns out to be a known song says \"Most likely copyrighted\" right under its name, with the song and artist.",
    "It happens in the background and is shared, so a sound is only ever checked once for everyone.",
    "The Copyright tab is still there for your own files, and the shield button on a sound still checks it right away.",
  ] },
  { version: "1.31.0", items: [
    "New Copyright tab: drop in a song or sound and the app tells you if it's a known (copyrighted) song, with the title and artist. You can also check any Library sound with the shield button.",
    "No more double uploads: the Library won't take a sound with the same name, or the exact same file, as one that's already there.",
    "Dragging a sound into your editor now shows a little card with its waveform instead of a plain file, with smooth lift and drop animations.",
  ] },
  { version: "1.30.0", items: [
    "Lelons Converter is now called Ultimate Recording! Same app, same account, same settings and history, just a new name.",
    "The new shortcut is on your desktop and in the Start menu. The old ones are removed for you.",
    "An even better tour voice: warmer and much more like a real person, with friendlier words.",
  ] },
  { version: "1.29.0", items: [
    "The Library has cleaner categories: pills at the top (like Artlist), and \"Uploaded by\" is now one small button next to Sort. The list gets the whole width.",
    "The player bar now only shows in the Library, so it never covers the other tabs. Leave the Library and the sound pauses; come back and press play to go on.",
    "The tour has a new, much more natural voice. Turn on \"Voice\" in How to use to hear it.",
    "Lots of small fixes: the Find sounds player, jumping in a sound, settings sometimes not saving on Windows, the chat taking a moment when switching, \"typing...\" staying after you closed the chat, and a faster Library search.",
  ] },
  { version: "1.28.0", items: [
    "A player at the bottom, like Artlist: see what's playing, pause and go on where you were, skip to the next sound, jump around in the waveform, star it, download it and set the volume.",
    "Sounds keep playing when you close the chat, a profile or Find sounds. Press Space to pause.",
    "Help, Send feedback and Settings are now icons at the top. Updates moved into Settings.",
    "A cleaner installer: no more long list of files, just a simple progress bar.",
  ] },
  { version: "1.27.0", items: [
    "The chat shows when someone is typing, and little faces show who has seen your message.",
    "Home has a new Activity list: new sounds (play them right there), new people, new videos and channels hitting a big number.",
    "The app opens instantly: it shows what you saw last time straight away, and updates it in the background.",
    "A cleaner look: Settings has its own button at the top, and the Library shows fewer buttons until you point at a sound.",
  ] },
  { version: "1.26.1", items: [
    "Playing a sound in the Library no longer jumps you back to the top. The same fix is in every list in the app.",
    "Find sounds doesn't flicker anymore while you type or play sounds.",
    "Only one sound plays at a time now. Starting a new one stops the other.",
    "Clicking two sounds quickly no longer shows a wrong \"check your internet\" message.",
    "Home, History, the chat and Stats update without everything fading in again, so clicks don't get lost.",
    "Double-clicking Convert or Download only starts it once.",
    "Stats loads faster and keeps updating after you minimize the app.",
  ] },
  { version: "1.26.0", items: [
    "Find sounds: search free sound effects and meme sounds right from the Library. Listen, download, or add them to the Library in one click.",
    "Channel stats: click \"See stats\" on Home for charts of how our channels are growing, a leaderboard and the most watched videos.",
    "Fixed the tour playing scenes on top of each other when you watched it again.",
  ] },
  { version: "1.25.0", items: [
    "A new animated tour that shows how to use the app. Watch it again any time with \"How to use\" at the bottom.",
    "Turn on \"Voice\" in the tour and it reads itself out loud.",
  ] },
  { version: "1.24.0", items: [
    "A volume slider! Click the speaker at the top (or go to Settings). It works for every sound in the app.",
    "Uploaded a sound to the wrong category? Click the pencil on it to change its name or category.",
    "A refresh button at the top (F5 works too) loads the page you're on again.",
    "The app now asks where to save every time you convert or download. Want it to always save in one folder? Pick that in Settings, Where to save.",
  ] },
  { version: "1.23.0", items: [
    "A new Home page! It's the first tab now.",
    "Live subscriber counters for all our YouTube channels, plus the total. The numbers roll up when they change.",
    "The newest uploads from our channels: watch them, or convert them in one click.",
    "See who's online, the newest sounds in the Library and the latest chat messages, right on Home.",
    "Your own stats (files converted, minutes, favorite format) and your recent downloads, ready to drag into your editor.",
    "Paste a link on Home and it starts converting right away.",
  ] },
  { version: "1.22.0", items: [
    "Make the whole app bigger or smaller: Settings, Size. Or hold Ctrl and scroll, or press Ctrl and + or -. Ctrl and 0 goes back to normal.",
    "You can always see who uploaded a sound in the Library now, even in a small window.",
    "A cleaner look: softer corners, less clutter and a roomier layout on big screens.",
    "Smooth animations everywhere: popups glide in, the chat slides open, a line follows the tab you pick and new messages float in.",
    "The window's title bar now matches your theme.",
  ] },
  { version: "1.21.0", items: [
    "Send Library sounds in the chat with the new chat button on a sound, or a trimmed clip with \"Send to chat\" in the trim editor. Others can play them or drag them into their editor.",
    "React to messages with emojis, and @mention people (type @ to pick a name). Mentions light up and ding.",
    "Private messages: click someone's name, then \"Send a message\". Only you two can see it.",
    "Profiles: click a name or picture to see someone's role, when they were last online, and their newest sounds.",
    "Paste a bunch of links at once (or a few playlists) and convert them all in one go.",
    "A soft ding for new messages. You can turn it off in Settings.",
  ] },
  { version: "1.20.0", items: [
    "Live chat! Click \"online\" at the top right to chat with everyone who has an account.",
    "See how many people have the app open right now, and who.",
    "Themes: pick Dark, Black or Light, and your own color, in Settings (at the bottom).",
    "A Hardware acceleration switch in Settings. It's on by default; turn it off if videos come out broken or the app looks glitchy.",
    "The app now remembers your last tab, your Library sort and your Files and Images options after you close it.",
  ] },
  { version: "1.19.0", items: [
    "Send feedback: found a bug or want something added? Click \"Send feedback\" at the bottom (or in the account menu) and write to the owner.",
    "A new Library layout: All sounds, Favorites, the categories and who uploaded them are in a panel on the left.",
    "Sort the Library by favorites, newest, oldest, name, length or uploader.",
    "Bug fixes and a faster, lighter app: it uses less of your PC while it sits open, and cleans up clips and sounds you never dragged anywhere.",
  ] },
  { version: "1.18.0", items: [
    "Drag clips straight out of the trim editor: pick your part, click \"Make a clip to drag\" and drop it into DaVinci Resolve. Move the lines and the clip updates by itself.",
    "Favorites in the Library: click the star on a sound. Your starred sounds show at the top, and the Favorites chip shows only them.",
  ] },
  { version: "1.17.0", items: [
    "This window! After every update it shows what changed. You can open it again with \"What's new\" at the bottom.",
  ] },
  { version: "1.16.0", items: [
    "Drag finished downloads, history items, converted files, pictures and Library sounds straight into DaVinci Resolve, Premiere, Discord or a folder.",
    "Tip: trim, download, then grab it from the Downloads list.",
  ] },
  { version: "1.15.0", items: [
    "Your own Account page: change your picture, username or password, log out, or delete your account.",
    "People and roles moved to the Account page.",
  ] },
  { version: "1.14.1", items: [
    "A round account button at the top right, on every tab, for logging in and managing your account.",
  ] },
  { version: "1.14.0", items: [
    "SFX is now the Library, with real accounts (username and password) instead of a friend code.",
    "Roles: the Owner manages everyone, Admins upload and delete, Viewers listen and download.",
    "Sounds show who uploaded them, and everyone can have a profile picture.",
  ] },
  { version: "1.13.1", items: [
    "A cleaner sound library with a waveform for every sound. Click it to play from that spot.",
  ] },
  { version: "1.13.0", items: [
    "A shared sound library with your friends, with categories like SFX, Music and Memes.",
  ] },
  { version: "1.12.0", items: [
    "Stop button for downloads, a History tab, the window remembers where you left it, and faster trimming.",
  ] },
];

const versionParts = (v) => String(v || "0").split(".").map((n) => parseInt(n, 10) || 0);
function newerThan(a, b) {
  const x = versionParts(a), y = versionParts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

function showWhatsNew(entries, sub) {
  setChildren($("whatsNewList"), entries.map((entry) => {
    const block = document.createElement("section");
    const head = document.createElement("h3");
    head.textContent = "Version " + entry.version;
    const list = document.createElement("ul");
    list.append(...entry.items.map((text) => Object.assign(document.createElement("li"), { textContent: text })));
    block.append(head, list);
    return block;
  }));
  $("whatsNewSub").textContent = sub;
  $("whatsNewAll").hidden = entries.length >= CHANGES.length;
  $("whatsNewPhone").hidden = !entries.some((e) => e.version === "3.12.0");
  $("whatsNewModal").hidden = false;
  $("whatsNewList").scrollTop = 0;
}

let whatsNewChecked = false;
function checkWhatsNew(s) {
  if (whatsNewChecked) return;
  // (3.10.1) The tour's script may not have loaded yet: wait for it, or a new install showed both at once.
  if (typeof tourShowing !== "function" || tourShowing()) return; // after the tour
  whatsNewChecked = true;
  if (s.seenVersion === s.version) return;
  // The tour opened by itself on a new install: that's enough for now.
  if (!s.seenVersion && typeof tourShownNow !== "undefined" && tourShownNow) return void api("/api/seen-version", {}).catch(() => {});
  // Everything since the last version you saw (or just this one, on a new install).
  const fresh = CHANGES.filter((c) => !newerThan(c.version, s.version) && (s.seenVersion ? newerThan(c.version, s.seenVersion) : c.version === s.version));
  api("/api/seen-version", {}).catch(() => {});
  if (fresh.length) showWhatsNew(fresh, `You're on version ${s.version} now. Here's what changed.`);
}

$("whatsNewOpen").addEventListener("click", () => showWhatsNew(CHANGES.slice(0, 3), ""));
$("whatsNewAll").addEventListener("click", () => showWhatsNew(CHANGES, ""));
$("whatsNewClose").addEventListener("click", () => { $("whatsNewModal").hidden = true; });
$("whatsNewModal").addEventListener("click", (e) => { if (e.target === $("whatsNewModal")) $("whatsNewModal").hidden = true; });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("whatsNewModal").hidden = true; });

// (3.12.0) "Get the phone app": a QR code to the phone web app and 3 short steps.
const PHONE_APP_URL = "https://handsomeboyo.github.io/lelons-converter/";
function openPhoneApp() { $("whatsNewModal").hidden = true; $("phoneAppModal").hidden = false; }
$("phoneAppOpen").addEventListener("click", openPhoneApp);
$("whatsNewPhone").addEventListener("click", openPhoneApp);
$("phoneAppClose").addEventListener("click", () => { $("phoneAppModal").hidden = true; });
$("phoneAppModal").addEventListener("click", (e) => { if (e.target === $("phoneAppModal")) $("phoneAppModal").hidden = true; });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("phoneAppModal").hidden = true; });
$("phoneAppCopy").addEventListener("click", () => {
  navigator.clipboard.writeText(PHONE_APP_URL).then(() => { $("phoneAppCopy").textContent = "Copied!"; setTimeout(() => { $("phoneAppCopy").textContent = "Copy link"; }, 1600); }).catch(() => {});
});
