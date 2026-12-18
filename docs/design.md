# Mami design: audit and system

The brief: an app that looks like it came from the mountain, not a template. This file is the
audit of where Mami stood, and the system it follows now.

## 1. Audit (before)

| Brief | Before | Verdict |
|---|---|---|
| Piste-map difficulty colours as the functional colour system | Defined in `resort.ts` (green/blue/red/black), used on map and piste badges; stats, run lists and the live screen used the ice-blue accent instead | Partly |
| Topographic contour lines as quiet texture | None; a flat navy gradient | Missing |
| Lift/route line-and-node diagrams | Route steps as a row of badges with "›" | Missing |
| One warm alpenglow accent, used sparingly | Ice-blue accent on everything (buttons, links, tabs, nav, map) | Doesn't comply |
| Designed dark mode, no pure black, no black-on-dark | Navy surfaces, good; pocket mode is pure black (on purpose: OLED, battery); black piste colour `#0B0F19` disappears on dark | Mostly |
| Snow-glare readability | Daylight theme 08:00–17:00 with dark text; `--faint` greys a little weak at arm's length | Mostly |
| Display face for numbers + clean sans, tabular numbers | One face (Inter Tight) for all; tabular numbers on stats; fonts from Google at runtime, so offline on the mountain they fall back to the system font | Partly |
| Optimistic updates, no blocking spinners | No spinners; Firestore writes are local-first; tracking start/stop instant | Complies |
| Skeletons shaped like content | None; screens render from local data at once, the 3D map shows an empty frame while loading | Partly |
| Stale-while-revalidate with "updated N min ago" | Weather and lift status cached; lift rows say "reported 5 min ago"; weather has no stamp | Partly |
| Bottom sheets: swipe to dismiss, interruptible | Modals slide up, no swipe-down; the crew sheet on the map drags | Partly |
| Motion 180–300 ms, ease-out, nothing bouncy | Durations 120/220/420 ms, an overshooting "spring" curve on chips, pins, the nav pop, toasts; Motion springs with bounce | Doesn't comply |
| Haptics with meaning | `vibrate` in 18 places, also on routine moments | Partly |
| Toasts, undo instead of confirm | No `confirm()` anywhere; cancelling a meetup is instant without undo | Partly |
| 48 px tap targets, big start/stop | Most controls 40 px (raised from 36 last night); Start skidag is big | Partly |
| Never lose a day when killed | Native journal + IndexedDB, replayed on relaunch | Complies |
| Live screen as an instrument | Big km number; speed and vertical small; no current-run difficulty colour | Partly |
| Day summary as the shareable moment | A list of stats and runs; "Wrapped" story exists | Partly |
| Designed empty/error states | Plain lines of text | Partly |
| Quiet alpine copy, no exclamation marks | 7 strings with "!" | Doesn't comply |
| PRs celebrated once, tastefully | Gold toast with a sheen for records | Complies |
| One spacing/radius/shadow scale | 10 different corner radii in use | Doesn't comply |

## 2. Tokens (after)

See the top of `src/styles.css`. In short:

- **Ground**: deep blue-grey `--bg`, surfaces step up in lightness, never pure black (pocket mode excepted).
- **Snow / ink**: `--text` snow white on dark, ink `#0a1222` in daylight.
- **Alpenglow** `--glow-accent`: warm dawn pink-orange. Only for the primary action, live recording and personal records.
- **Ice** `--accent`: the quiet selection colour (tabs, links, the map's "you").
- **Pistes** `--piste-green/blue/red/black`: meaning only. The black piste gets a light ring on dark.
- **Type**: Barlow Condensed (display: numbers, headlines; tabular), Inter Tight (body). Both self-hosted so they work offline.
- **Radius**: 6 / 10 / 14 / 20 / pill. **Space**: 4 / 8 / 12 / 16 / 24 / 32.
- **Motion**: 180 / 240 / 300 ms; ease-out for entrances, ease-in-out-cubic for movement; no overshoot. Reduced motion: fades only.
