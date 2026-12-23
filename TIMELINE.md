# Timeline: Alcom desktop mate

Every change, in the order it happened. Times are IST. Each step matching a commit is marked `(commit)`; the git history has the same order and dates.

| When | What changed |
|---|---|
| 19 Dec, 17:33 | Asked for a desktop mate. Picked: Alcom himself, walking and idling, the Abyssal System link, chatting through Claude, reacting to clicks, as its own app. |
| 19 Dec, 17:34–17:48 | First draft built: a see-through, always-on-top Electron window that lets clicks through everywhere except Alcom. A stand-in warden (eye-screen face, anglerfish lure). Walk, idle, drag, throw, poke. Speech bubbles. 45-minute dives with a countdown over his head. Nags with Start dive / 20 more minutes buttons. A chat panel using the Claude API. Tray menu and the Ctrl+Alt+A / Ctrl+Alt+C hotkeys. |
| 20 Dec, 06:02–06:10 | Installed in `C:\The_5_Seas\alcom-mate`. He now wears the warden armor equipped in the Abyssal System, using the game's own animation retargeting. The Abyssal game writes a save summary, so he shows today's quests, cheers finished ones and follows the game's dives. `(commit)` |
| 20 Dec, 06:24–06:30 | Fixed "can't find node modules": the Electron program had never downloaded. `run.bat` now downloads it, and falls back to the Abyssal game's Electron. Switched his body to **Alcom_v4.vrm** from Warudo with his own expressions (happy, angry, sad, surprised, breach, focused, blink, talking). Matched his T-pose to the clips' A-pose so his arms hang right. `(commit)` |
| 20 Dec, 06:34–06:36 | About 60% bigger. Sizes are now Small, Medium, Large and Huge. `(commit)` |
| 20 Dec, 06:40–06:42 | A free brain: chat through **Ollama** on the laptop's GPU, with a switch between Ollama and the Claude API, a model list and plain-English errors. `(commit)` |
| 20 Dec, 06:54–07:26 | Tuning only, no code: picked `llama3.1:8b` for the RTX 4060 (fully on the GPU) and found RAM at 93%. |
| 20 Dec, 07:28–07:37 | A real voice: **Kokoro** text-to-speech on the CPU in its own process. Abyss / Deep / Plain effects, 12 voices, and a mouth that moves with the sound. `(commit)` |
| 20 Dec, 07:43–07:46 | Everything he says is written fresh by Llama for that moment, with a small stock of ready reactions and no repeats. Falls back to built-in lines if Ollama is off. `(commit)` |
| 20 Dec, 08:03–08:11 | The window covers the whole screen. A read-only PowerShell helper reports where your windows are. He sits on the taskbar, climbs windows, sits on their edges, rides windows you drag, falls when you close them and lands on them when thrown. `(commit)` |
| 20 Dec, 08:12–08:15 | Legs you can see: a knees-up sit on the taskbar, kicking legs on window edges, and he stays above the taskbar. `(commit)` |
| 20 Dec, 12:27 | (from another session) Idle thoughts every 40–80 seconds instead of every few minutes. `(commit)` |
| 20 Dec, 13:08–13:14 | Spin him: scroll over him or Shift+drag. He keeps spinning with momentum, his arms fly out, and too much spinning makes him dizzy. `(commit)` |
| 20 Dec, 13:17 | (from the usage meter session) His own taskbar icon that stacks under the pinned shortcut. `(commit)` |
| 20 Dec, 13:16–13:19 | Advice from what you're doing: he reads the active window's title and how long you've been on it. Tips every few minutes, a new angle when you seem stuck, a warning if you drift to YouTube during a dive, break reminders. Quieter while gaming. Chat knows what you're doing too. Emails and chat-app titles are scrubbed. `(commit)` |
| 21 Dec, 06:04–06:10 | Climbs the edges of the screen (your windows are usually maximized): up the side, hangs from the top, shimmies along it, drops. Push-ups and looking around. Much less pacing and sitting. `(commit)` |
| 21 Dec, 06:24 | Put on GitHub with this timeline. `(commit)` |
| 23 Dec, 18:32–19:20 | **Jarvis mode.** Say "Alcom, ..." (or press Ctrl+Alt+Space) and he does it: opens apps and sites, searches, runs launcher scripts, music and volume, brightness, windows, typing, clipboard, timers and reminders, system info, files and notes, focus sessions, power, and any PowerShell command. Risky things ask "you sure?" first, by voice or with Do it / Nah buttons. Hears you locally with Silero VAD and whisper.cpp; nothing is recorded. Typed chat can do the same things. He talks like a normal guy now, not an ancient warden, and the echoing voice effect is off by default. `(commit)` |
