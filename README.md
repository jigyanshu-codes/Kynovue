# Kynovue

A fast, keyboard + mouse friendly terminal streaming interface paired with a clean frameless `hls.js` player window — runs natively on **macOS, Linux, and Windows** directly from your own IP.

---

## Quick Install (1 Command)

### Windows (PowerShell)
```powershell
irm https://raw.githubusercontent.com/jigyanshu-codes/Kynovue/main/install.ps1 | iex
```

### macOS & Linux
```bash
curl -fsSL https://raw.githubusercontent.com/jigyanshu-codes/Kynovue/main/install.sh | sh
```

Then open any terminal and run:
```bash
kynovue
```

---

## Manual Install

```bash
git clone https://github.com/jigyanshu-codes/Kynovue.git
cd Kynovue
npm install
npm link
kynovue
```

**Requirements:** Node.js 18+ and a modern browser (Brave, Chrome, or Edge for the frameless app window).

---

## Commands

| Command | Description |
| :--- | :--- |
| `kynovue` | Launch the full poster-card TUI |
| `kynovue search <query>` | Search movies & series from the CLI |
| `kynovue play <id>` | Open a title directly in the player window |
| `kynovue login` | Open a browser window to refresh your session |
| `kynovue status` | Check session mode, player browser, and data directory |

---

## TUI Controls (Keyboard & Mouse)

| Action | Keyboard | Mouse |
| :--- | :--- | :--- |
| Move across cards | `←` `→` or `h` `l` | Scroll wheel / Click card |
| Switch category row | `↑` `↓` or `j` `k` | Click category pill |
| Open title details | `Enter` | Click hero / double-click card |
| Quick play | `p` | Click **`▶ PLAY`** |
| Search | `/` | Click search bar |
| Toggle poster style | `v` | — (`CARD` / `ASCII` / `HALFBLOCK` / HD) |
| Switch season (series) | `s` | Click season header |
| My List | `m` | Click **`+ My List`** |
| Refresh session | `r` | — |
| Back / Quit | `Esc` / `q` | Click **`Esc Back`** |

### Now Playing Remote Controls
When a title is playing in the app window, the terminal shows live playback progress, an animated cat, and remote controls:
- `Space` — Play / Pause
- `←` / `→` — Seek `-10s` / `+10s`
- `x` — Close player window
- `Esc` — Return to Episodes immediately

Closing the player window automatically returns the terminal back to your episode list.

---

## Poster Display Modes

- **Auto-detect:** Real HD inline posters in **Kitty, Ghostty, WezTerm, and iTerm2**; sleek dominant-color typographic cards everywhere else.
- Press **`v`** inside the TUI to cycle modes anytime, or override via:
  ```bash
  KYNOVUE_POSTER_MODE=ascii kynovue     # card | ascii | halfblock | kitty | iterm2
  ```

---

## Local Data

All user data stays strictly on your machine inside `~/.kynovue/`:
- `config.json` — Optional session settings
- `history.json` — Continue Watching history
- `mylist.json` — Saved My List titles
