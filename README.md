# Alcom desktop mate

Alcom lives on your taskbar. He wanders, idles and complains, runs focus dives with you, and talks through Claude.

## Start him

Double-click **`run.bat`**. The first run installs Electron (about a minute). After that he starts instantly.
To have him start with Windows: right-click the tray icon, then tick **Start with Windows**.

## What you can do

| Action | What happens |
|---|---|
| Click him | He reacts. Poke him 5 times fast and he gets angry. |
| Drag him | Pick him up. Let go mid-swing to throw him. He bounces and complains. |
| Double-click him | Chat panel opens. |
| Right-click him / tray icon | Menu: dive, walking, size, voice, model, Abyssal save, settings, hide, quit. |
| `Ctrl+Alt+C` | Talk to Alcom. |
| `Ctrl+Alt+A` | Hide or show him (e.g. before recording or gaming). |

**Dives:** 45 minutes by default. He stands still with a timer over his head, tells you at the halfway point and with 5 minutes left, and celebrates (with a Windows notification) when you finish. Ending early gets you red eyes and a lecture.

**Nags:** between 9:00 and 23:00, if you haven't started a dive in 90 minutes, he goes red and nags you, listing your open quests. You can start a dive or buy 20 minutes. After midnight he tells you to sleep, once.

**Sleep:** leave him alone for 20 minutes and he dozes off. Poke him to wake him.

## Talking to him (Claude)

Open the chat, click the gear, and paste a Claude API key from console.anthropic.com. The key is encrypted with Windows' own protection and only ever sent to Anthropic. The default model is `claude-sonnet-5-5`, and you can change it in the same panel. He knows the time, whether you're diving, today's dive count and your quests.

## His body

If `C:\The_5_Seas\abyssal-system` is there, Alcom wears the **warden armor you have equipped in the Abyssal System**, with its animations (idle, walk, typing, victory, defeated, push-ups). Equip a new set in the Forge and he changes on your desktop within about 15 seconds.
To use a different model: **Gear → Choose his model…** and pick a `.glb` or a folder. Tray → **Wear my Abyssal armor** switches back.

## Abyssal System link

The Abyssal System now writes a small summary every time it saves (`abyssal-export.json` in its settings folder). Alcom reads it to:
- show today's quests (`2/4 quests` in the chat header) and nag you with the open ones
- cheer when you finish a quest, and celebrate when all of them are done
- show the countdown when you start a dive in the game
Open the game once each day so he sees that day's quests.

## Files

- `main.js`: window, tray, hotkeys, settings, Claude calls
- `renderer/alcom.js`: his 3D body, poses, expressions
- `renderer/mate.js`: his brain (walking, dragging, dives, nags, chat)
- `renderer/lines.js`: everything he says without Claude. Edit freely.
- Settings and dive history: `%APPDATA%\alcom-mate\` (tray → Open settings folder)
