# Design system "Academic"

Read before any UI change. Source of truth for values: `public/style.css`. Origin: the Atheneeous mockup (Tailwind); ported to plain CSS, no new dependency.

## Principles
- Brand: parchment, Deep Academy Blue `#1a2b4c`, Ancient Gold `#c89d42`, Athenian Olive `#4a5d4e`. Flat: 1px borders, almost no shadow, no gradients.
- Light theme follows the brand board. Dark theme follows the dark brand board: Midnight Academy `#0B101D`, Scholar Blue-Gray `#161F33`, Athenian Gold `#D4AF37`, Olive-Teal `#2B423D`.
- Navy top bar with a gold rule; owl-and-book mark (`logo.png`, used as a CSS mask); favicon is the gold A (`icon.png`). No motto or tagline on pages.
- Serif for titles, sans for text, mono for numbers.
- Dark mode is required. Phone first (breakpoints 40rem, 52rem).

## Tokens (never hard-code colours)
| Token | Use |
|---|---|
| `--bg`, `--surface`, `--surface-2`, `--line` | page, card, recessed area, border |
| `--text`, `--muted` | main and secondary text |
| `--primary` / `--on-primary` | main action: academy blue in light, gold in dark |
| `--accent`, `--accent-text`, `--accent-bg` | selection, focus, eyebrow, hover |
| `--good`, `--bad`, `--info` (+ `-bg`) | correct, wrong, blue subjects |

Radius: `--r-sm` badges, `--r-md` controls, `--r-lg` cards. Type: `--serif` Newsreader, `--font` Inter, `--mono` JetBrains Mono.

## Components (reuse these classes)
- `header.appbar` > `.brand` + `.tools`: every page. Page tabs are `nav.segmented.tabs` under the bar; account actions live in the avatar menu (`account.js`: `.avatar`, `.menu`).
- `.page-head` with `.eyebrow`, `h1`, `.lead`, `.metrics > .metric`.
- `.segmented` of `.chip` (one-of filter); `.chips` of `.chip` (pills). State via `aria-pressed`.
- `.tile` (quiz card), `.card` (generic panel), `.option`, `.result.good|bad|partial`.
- Group pages: one centered column `.panel` (44rem) holding `.stack` blocks; blog post `.post` with `.votes`; chat `.chat-log` + `.chat-form`.
- Subject colour: set `data-subject` on the element. New subject: add it to the selector list in `style.css`.

## Rules
- Center page content: single panels (profile, dialogs, quiz lists) sit in the middle. Check with a screenshot.
- One primary button per area; others are outlined.
- Correct/wrong always shows an icon or text, not colour alone.
- Tap targets at least `--tap`; keep visible focus.
- Quiz text goes in as text nodes (`el`/`rich`), never `innerHTML`.
- Show only real data. No placeholder metrics.
