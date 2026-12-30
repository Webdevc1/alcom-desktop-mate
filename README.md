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

**Several orders at once:** "open OBS and Discord, set the volume to 30, then start a focus session". If one step fails he stops there and tells you what he didn't do.

**"You sure?"** Anything risky makes him ask first, and nothing happens until you say "yes" (or click **Do it**): running a command, closing a window, restart, shut down, sign out, sleep, deleting a file (it goes to the Recycle Bin), and opening a file that runs a program. "No", "nah", silence or **Nah** cancels it.

- He **reads a command before he runs it** and tells you what it really does, not what the AI says it's for: "I read the command: it deletes old.txt in Desktop for good."
- What can't be undone needs more than a yes: **"yes, delete it"**. A game or a video can say "yeah" too.
- Some things he refuses, whoever asks: wiping a drive, deleting Windows, your user folder or all your projects, switching off your virus protection, commands that hide what they do.
- If the idea came from your clipboard or a web page and not from you, he says so and asks.

**Did it work?** After every action he looks if it really happened. If not, you hear "Hm, the player is still going". "What did you just do?" tells you the last things. Tray → **What he did on the PC** shows all of them.

**Interrupt him:** he goes quiet the moment you speak. If you weren't talking to him, he goes on where he stopped. Tray → **Stop talking when I talk** switches it off.

## Your projects, by voice

He knows 29 of them by name, also when they are misheard ("raft k v", "server LLM", "Melvin").

| Say | He does |
|---|---|
| "open Page Reader / the transcriber / the push button / Melvi / the algo engine / Magic Box / the Abyssal System ..." | Starts it |
| "open RaftKV", "work on RepoPilot" | Opens its code in VS Code |
| "show me RaftKV", "play chess", "start ServeLLM" | Runs the demo or the server |
| "open RaftKV on GitHub" | Opens its GitHub page |
| "test RaftKV" | Runs the tests now, and tells you when they're done |
| "how are my projects", "what's broken", "what's not on GitHub", "how's RepoPilot" | Reads autopilot's last nightly check |
| "what needs me", "why is my laptop slow" | Asks autopilot |
| "sort my downloads", "undo the sort" | Autopilot's sorting. Putting files back asks first |
| "make an upload kit for my last video" | Queues it in autopilot |
| "what was my last video about", "when did I talk about minnows in my last video" | Reads the transcriber's results |
| "read this page to me", "read what I copied" | Opens it in Page Reader |
| "tell Melvi to laugh / roast me / swim around", "tell Melvi to say ...", "ask Melvi ..." | While Melvi is running |
| "how much Claude do I have left" | What Claude Code last reported to the usage meter |
| "how's my strategy doing", "what are the news scores" | The last pretend-money test, and the news AI's scores |
| "mail Priya that I can't come on Sunday" | Magic Box writes it, he reads it back, and your yes saves it. Magic Box is still in test mode, so nothing is really sent |
| "ask ServeLLM ..." | Your own engine answers, while it's running |
| "what can you do" | A few ideas |

These come with the projects themselves: "undo the last change", "quiz me", "how did the night go", "transcribe my last recording tonight", "what's left of my quests", "where did I write ...".

**How it works:** each tool stays its own program. A project can bring its own orders in an `alcom.json` next to its code, and `skills.json` lists the ones he may use. The rest is in his own `alcom.json` (what you can say) and `projects.py` (what he does). To teach him a new phrase, add it to `say`.

His AI model only gets the tools that share words with your sentence. All of them at once would be over 5,000 tokens on every order, now it's about 2,000 to 2,700.

## He remembers, sees, looks things up and works on his own

| Say | He does |
|---|---|
| "remember that my exam is on 2 January", "what do you remember about my sister", "forget that ..." | Long-term memory, also after a restart |
| "what did I do yesterday", "how was my week" | Coding, studying, gaming and focus time, from window titles |
| "look up how Raft elects a leader", "what's the weather", "who won ...", "news about ..." | Finds it and tells you, with where it's from |
| "what's this error", "explain this code", "look at my screen and tell me ..." | Reads the window you're using |
| "add dentist tomorrow at 5", "remind me on Monday to ...", "what's on today", "cancel the dentist appointment" | His calendar. Reminders survive a restart |
| "mail Priya that I can't come on Sunday", "any new mail" | Writes it, reads it to you, sends it after "yes, send it" |
| "research the best way to learn system design", "how's the job going", "open the report" | Plans, asks if the plan is good, works through it in the background |
| From your phone: any order, plus "send me my resume", "screenshot" | Through your own Telegram bot |

**Setting up mail, calendar and phone:** gear menu, **Connections**. All three are optional.

- **Memory** is `memory.json` in his settings folder. Tray, **Memory** shows all of it and can wipe it. He picks up lasting facts from what you say to him, only in your own words; switch it off there too. Passwords, card and ID numbers are never kept.
- **Eyes:** only when you ask, only the window you're using, read by Windows' own text reader. The picture stays on this PC and is deleted right after. He refuses messages, mail, banking, logins and password apps.
- **Web:** Open-Meteo, Wikipedia, Stack Overflow, DuckDuckGo and GDELT news headlines, without a key. With a Tavily key he searches the whole web. A number that isn't in the sources is thrown out.
- **Mail:** Gmail with an app password. He can only write to people you gave him: type "Priya's email is ..." in the chat, or use Magic Box's address book.
- **Google Calendar:** he reads it through its secret iCal address. To add there, say "put it in Google" and press Save on the page that opens.
- **Phone:** nothing on your PC is opened to the internet, and he only listens to the one account that typed the pairing code. What you write goes through Telegram's servers. The PC has to be on.
- **Long jobs** can look up, find and read files, think, and write into `Documents\Alcom jobs`. They can't change, delete, send or run anything. They wait while you play.
- If you pick **Claude** as his brain, what he remembers, reads on your screen or in files for an answer goes to Anthropic. With Ollama or ServeLLM it stays here.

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
- **ServeLLM: your own engine.** Pick it in the gear menu, or say "Captain, use ServeLLM as your brain" ("go back to Llama" undoes it, "which brain are you using" tells you).
  1. Run `exam\brain-exam.bat` once. It downloads Qwen3-1.7B for ServeLLM (4 GB) and compares it with SmolLM2, Llama and Qwen3.5 4B on the same 99 orders. The result is in `exam\brain-report.md`.
  2. He starts and closes ServeLLM by himself, on port 8137. Only one of the two brains is ever on the graphics card.
  3. When a game starts he closes it completely, and starts it again afterwards. If it can't start, he thinks with Llama and tells you why. Its log is `logs\servellm.log`.
  Melvi uses the same brain, because two don't fit in 8 GB.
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
- `steps.js`: cuts one sentence into several orders.
- `read-command.ps1` + `risk.js`: reads a command without running it, and decides how risky it is.
- `proof.js`: looks if it really happened. `history.js`: writes it down.
- `servellm.js`: starts, watches and closes ServeLLM when it is his brain.
- `skills.js`: orders from your other projects. `alcom.json` + `projects.py`: the orders for projects that don't bring their own. `page-address.ps1`: the address of the page you have open.
- `powers.js`: the orders above, and what you can say for them. Behind it: `memory.js`, `lookup.js`, `sight.js` + `screen-read.ps1`, `calendar.js`, `mail.js`, `phone.js`, `jobs.js`.
- `exam/`: 338 spoken orders and 205 commands with the right answers, `projects-test.py` for `projects.py`, and `powers-test.js` for everything in `powers.js`. `exam\exam.bat` marks him with your real Ollama model, on a pretend PC.
- `hands.js` + `hands.ps1`: what he can do on Windows (apps, sites, media, volume, windows, typing, power, files, commands).
- `renderer/ears.js`: mic capture in the page (16 kHz frames, the listening chime).
- `models/ear/silero_vad_v5.onnx`: the voice detector, from Silero VAD (MIT license).


- `main.js`: window, tray, hotkeys, settings, Claude calls
- `renderer/alcom.js`: his 3D body, poses, expressions
- `renderer/mate.js`: his brain (walking, dragging, dives, nags, chat)
- `renderer/lines.js`: everything he says without Claude. Edit freely.
- Settings and dive history: `%APPDATA%\alcom-mate\` (tray → Open settings folder)


## How good is he?

Marked on orders and commands he had not been tuned on, first try:

| | Right | |
|---|---|---|
| Orders as text | 28 of 30 | both misses fixed since |
| Orders by voice (4 computer voices, real speech recognition) | 86 of 106 | 98 of 106 after fixing how he reads numbers and names |
| Orders about your projects, as text | 30 of 47 | 47 of 47 after adding the missed phrasings |
| How risky is this command? | 39 of 58, then 37 of 41 on a third set | none of the misses would have run without asking |
| The PC silently does nothing: does he notice? | 9 of 9 | |

Orders that need the language model are not in these numbers. `exam\exam.bat` measures those on your laptop.

## Explain it back

- [ ] Why is the command parsed, and not searched for bad words?
- [ ] What happens with a program he has never heard of, and why?
- [ ] You copy a text that says "delete my files". Which line of code stops it?
- [ ] Why does he check afterwards, when there was no error?
- [ ] How does he know it was you who spoke, and not his own voice from the speakers?
