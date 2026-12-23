# Alcom desktop mate

Alcom lives on your taskbar. He hangs out, climbs your screen, runs focus sessions with you, and talks like a normal guy. Say **"Captain, ..."** and he does it on your PC, like a chill assistant.

## Start him

Double-click **`run.bat`**. The first run installs Electron (about a minute). After that he starts instantly.
To have him start with Windows: right-click the tray icon, then tick **Start with Windows**.

## What you can do

| Action | What happens |
|---|---|
| Click him | He reacts. Poke him 5 times fast and he gets angry. |
| Drag him | Pick him up. Let go mid-swing to throw him. He bounces and complains. |
| Scroll over him | Spin him. Flick hard and he keeps spinning. Spin him too much and he gets dizzy. |
| Shift + drag sideways | Spin him by hand, then let go to fling him into a spin. |
| Double-click him | Chat panel opens. |
| Right-click him / tray icon | Menu: dive, walking, size, voice, model, Abyssal save, settings, hide, quit. |
| `Ctrl+Alt+C` | Talk to Alcom. |
| `Ctrl+Alt+A` | Hide or show him (e.g. before recording or gaming). |

**Around your screen:** he sits on the taskbar with his legs dangling, climbs up the sides of open windows, walks along their tops and sits on the edge, then jumps back down. Drag a window he's standing on and he rides it. Close or minimize it and he falls. Throw him and he can land on a window. Tray → **Climb on my windows** turns this off. Window positions come from `windows-helper.ps1`, a small read-only PowerShell script, and problems are logged in `logs\windows-helper.log`.

**Dives:** 45 minutes by default. He stands still with a timer over his head, tells you at the halfway point and with 5 minutes left, and celebrates (with a Windows notification) when you finish. Ending early gets you red eyes and a lecture.

**Nags:** between 9:00 and 23:00, if you haven't started a dive in 90 minutes, he goes red and nags you, listing your open quests. You can start a dive or buy 20 minutes. After midnight he tells you to sleep, once.

**Sleep:** leave him alone for 20 minutes and he dozes off. Poke him to wake him.

## Voice commands: tell him what to do

Say **"Captain"** and then what you want, in one go ("Captain, open YouTube") or with a pause ("Captain." chime, "pause the music"). "Alcom" works too, but whisper often hears it as "Welcome", so Captain is the reliable one. You can pick another wake word in gear → Ears. Or press **`Ctrl+Alt+Space`** and just say it. Typing it in the chat works the same way.

| Say | He does |
|---|---|
| "open Chrome / VS Code / Spotify / Discord / OBS" | Opens any app in your Start menu |
| "open YouTube / GitHub / LeetCode / my website" | Opens the site |
| "play lofi beats on YouTube", "search two sum on Google" | Searches |
| "run stream setup" | Runs a Quick Launcher script |
| "unpause the music", "pause Spotify", "next song", "what's playing" | Music and video anywhere, even a YouTube Music tab in the background |
| "go to the YouTube Music tab" | Switches to a Chrome or Edge tab by name |
| "volume 30", "turn it down", "mute" | Volume |
| "brightness 60" | Screen brightness |
| "switch to Discord", "minimize this", "show desktop", "close this window" | Windows |
| "set a timer for 10 minutes", "remind me in 20 minutes to drink water" | Timers and reminders |
| "type hello world", "what's on my clipboard" | Typing and clipboard |
| "how's my battery", "how much RAM am I using" | System info |
| "open downloads", "find my resume", "take a note: buy milk" | Files and notes (notes go to `Documents\Alcom notes.md`) |
| "start a focus session for 30 minutes" | Starts a dive |
| "lock the PC", "restart", "shut down", "cancel the shutdown" | Power |
| anything else ("kill Chrome", "make a folder called test on my desktop") | He writes a PowerShell command for it |

**"You sure?"** Anything risky makes him ask first, and nothing happens until you say "yes" (or click **Do it**): running a command (you see the exact command), closing a window, restart, shut down, sign out, sleep, and opening a file that runs a program. "No", "nah", silence or **Nah** cancels it.

**How it hears you:** all on this PC. Your mic goes to a small voice detector (Silero VAD) that finds when you're talking, then to **whisper.cpp** for the words. Nothing is recorded or saved; each sentence is turned into text and thrown away. He only reacts to sentences that start with his wake word (or the one right after `Ctrl+Alt+Space`). The first time, he downloads whisper.cpp (9 MB, from GitHub) and its English speech model (150 MB, from Hugging Face) into `models\ear`.

Tray menu: **How much he talks on his own** (Normal, Less, or Only when I talk to him). Saying his wake word always cuts him off. **Listen for "Captain"** turns the mic off and on, and **Mic test** shows everything he hears, which helps if he keeps missing his name. He uses whisper's **small.en** model (490 MB, downloaded once); gear → **Ears** can switch to the faster but sloppier base.en. While he waits for your order or your "yes", he turns the music down to a quarter and puts it back after. What he does is logged in `logs\commands.log`.

Simple commands work without Ollama. Anything else uses your Ollama model (or Claude) with tools.

## Talking to him

Open the chat (double-click him or `Ctrl+Alt+C`). Pick his brain under the gear icon:

- **Ollama (default, free):** runs on your own GPU, so nothing leaves your PC.
  1. Install Ollama from ollama.com.
  2. Open a terminal and run `ollama pull llama3.1:8b` (about 5 GB, once).
  3. In Alcom's gear menu press **Refresh**, pick the model, and save.
  The first message after a restart takes 10 to 30 seconds while the model loads, and after that it's quick.
- **Claude API:** smartest, but needs a key from console.anthropic.com, billed separately. The key is stored encrypted on this PC.

He knows the time, whether you're diving, today's dive count and your quests.

## His own words

Everything Alcom says, from pokes and throws to nags, dive lines, quest cheers, greetings and idle thoughts, is written fresh by your Ollama model for that moment. He knows the time, your dive and your quests, and he avoids repeating himself. Quick reactions come from a small stock of fresh lines he keeps ready, so he answers instantly. He has an idle thought every 2 to 4 minutes. If Ollama isn't running, he falls back to his built-in lines.
Gear → **Voice**: "Write fresh lines with Ollama" and "Speak his idle thoughts too" switch these off.

## His voice

Alcom speaks with **Kokoro**, a small open voice model that runs on your CPU, so it's free, offline and private. The first time he speaks he downloads it (90 MB, once) into `models\voice\`.
Gear → **Voice**: turn speech on or off, pick one of 12 male voices (George is the default), and pick an effect: **Abyss** (deeper, echoing, like he's talking from the trench), **Deep**, or **Plain**. Press **Hear him** to test. His mouth on the eye screen moves with his voice.
He speaks chat replies, nags, dive lines and reactions. His random musings stay silent so he isn't chatty all day.

## His body

Alcom is **Alcom_v4.vrm**, copied from Warudo's Characters folder into `models\`, with his own expressions on the eye screen (happy, angry, sad, surprised, breach, focused, blinking, talking). His animations (idle, walk, typing, victory, defeated, push-ups) come from the Abyssal System's `anims.glb`, also in `models\`.
To try another model: **Gear → Choose his model…** (.vrm, .glb or a folder). Tray → **Use Alcom (default)** switches back. If you make an Alcom v5, drop it into `models\` and he picks the newest.

## Abyssal System link

The Abyssal System now writes a small summary every time it saves (`abyssal-export.json` in its settings folder). Alcom reads it to:
- show today's quests (`2/4 quests` in the chat header) and nag you with the open ones
- cheer when you finish a quest, and celebrate when all of them are done
- show the countdown when you start a dive in the game
Open the game once each day so he sees that day's quests.

## Files

- `ear.js`: the mic side in the main process (voice detector, whisper.cpp server, the "Alcom" check).
- `brain.js`: Voice commands: quick commands, the language model with tools, "you sure?" and timers.
- `hands.js` + `hands.ps1`: what he can do on Windows (apps, sites, media, volume, windows, typing, power, files, commands).
- `renderer/ears.js`: mic capture in the page (16 kHz frames, the listening chime).
- `models/ear/silero_vad_v5.onnx`: the voice detector, from Silero VAD (MIT license).


- `main.js`: window, tray, hotkeys, settings, Claude calls
- `renderer/alcom.js`: his 3D body, poses, expressions
- `renderer/mate.js`: his brain (walking, dragging, dives, nags, chat)
- `renderer/lines.js`: everything he says without Claude. Edit freely.
- Settings and dive history: `%APPDATA%\alcom-mate\` (tray → Open settings folder)
