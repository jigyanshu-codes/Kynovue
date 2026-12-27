# Kynovue Design Direction

- **Product:** Private streaming web interface for browsing and playing films and series with multi-language audio and subtitles.
- **Character:** Focused, cinematic, restrained.
- **World:** Dark screening room: matte graphite walls, zero chrome glare, posters and hero photography carry the color.
- **Dial:** `ENERGY 2 / RHYTHM 2 / MOTION 1`
- **Core Palette:**
  - Background: `#141414` (quiet screening-room neutral)
  - Surface: `#181818`
  - Elevated surface: `#232323`
  - Primary text: `#ffffff`
  - Secondary text: `#b3b3b3` (8.79:1 contrast on `#141414`)
  - Muted text: `#8c8c8c` (5.28:1 contrast on `#181818`)
  - Single accent: `#e50914` (4.79:1 with white text; used for brand mark, active playback progress, and semantic Top 10 marker only)
  - Hairline border: `rgba(255, 255, 255, 0.12)`
- **Typography:** `Netflix Sans` (already bundled locally in `/fonts/`) with Helvetica Neue/system fallback; weights `400`, `500`, `700`; sentence case for section/UI labels; `tabular-nums` for counts and playback timestamps.
- **Glass & Elevation Dose Cap (R-10, R-12):** `backdrop-filter` is limited strictly to the top navigation shell (`.nav-pill-bar` and `.pinning-header.scrolled`). Dropdowns, popovers, and overlays use solid matte graphite surfaces with crisp `1px` hairlines so content stays sharp and fast across low-end GPUs.
- **Accessibility & Focus (R-25, R-32, R-39):** Every interactive element shows `cursor: pointer` (disabled: `cursor: not-allowed`), keeps a high-contrast `2px solid #ffffff` `:focus-visible` ring, includes accessible labels and landmarks (`header`, `nav`, `main`, `footer`), and respects `prefers-reduced-motion: reduce`.
