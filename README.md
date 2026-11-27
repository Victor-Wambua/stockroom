# Stockroom

**Offline-first stock-taking for shops, stores and NGO warehouses.** Scan or tap to count on a cheap phone, merge several phones without a server, and see exactly where the shelves and the books disagree.

[![CI](https://github.com/Victor-Wambua/stockroom/actions/workflows/ci.yml/badge.svg)](https://github.com/Victor-Wambua/stockroom/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Preact](https://img.shields.io/badge/Preact-PWA-673ab8)

**Live demo: <https://victor-wambua.github.io/stockroom/>** (the whole app runs in your browser; click "Load demo data")

![Stockroom on a phone: counting, and the variance report in light and dark](docs/screenshots/hero.png)

> Status: portfolio build. Runs fully in the browser with synthetic sample data. Not tested on a physical phone camera (see [Status](#status-and-roadmap)).

## The problem

A stock-take usually means a closed shop and a day of clipboards. Counts are retyped into Excel, so transcription errors creep in. Two people count the same shelf and nobody notices. When the numbers do not match the books, the reason is found months later, if ever. Many small shops and warehouses also have patchy signal and no budget for a server or a native app.

## What it does

- **Import expected stock from CSV.** SKU, name, barcode, location, expected qty, optional unit cost. Handles quotes, BOM, CRLF, semicolons, tabs, decimal commas, and reports bad rows with line numbers while keeping the good ones.
- **Count by scanning or tapping.** USB and Bluetooth keyboard-wedge scanners, the phone camera (`BarcodeDetector` where the browser has it), search by name, or a large-number keypad. Undo, per-location progress, and a "not counted yet" list.
- **Unknown barcode flow.** Link it to an existing item, or add it as a new item. Both are remembered and travel with the count.
- **Several phones, no server.** Each phone writes an append-only log of count events. Export it as a JSON file (share sheet or download), and the lead phone merges any number of files. Merging is deterministic: same file twice changes nothing, import order does not matter.
- **Conflicts are shown, not hidden.** Two phones with different totals for the same shelf, or two phones adding to it, are listed for review. A decision is saved as a new event.
- **Variance report.** Expected against counted in integer cents, sorted by value at risk, configurable flag thresholds, shrinkage and overage summary, shrinkage by location.
- **Blind recount** of the top variances: the first count and the expected quantity are hidden from the recounter.
- **Exports.** Adjustment CSV (generic columns, ready for an ERP, Excel or accounting import) and a printable report.
- **Shop-floor design.** 360px first, big targets, high contrast, dark mode, beep and vibration toggles, green flash and red shake with a reduced-motion alternative. From 900px wide the four sections move to a left rail, counting shows the entry panel beside your last actions, and the variance report becomes a real table.
- **Installable PWA.** Works offline after the first load, also under a sub-path such as `/stockroom/`.
- **Demo data and labels.** About 300 synthetic hardware-store SKUs with valid EAN-13 codes, and a page of printable EAN-13 labels drawn by the app's own renderer.

| Counting                                       | Merge and review                                                               | Labels                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| ![Count screen](docs/screenshots/02-count.png) | ![Conflicts after merging two phones](docs/screenshots/05-merge-conflicts.png) | ![Printable EAN-13 labels](docs/screenshots/07-labels.png) |

| Variance report (light)                            | Variance report (dark)                                               |
| -------------------------------------------------- | -------------------------------------------------------------------- |
| ![Variance report](docs/screenshots/04-report.png) | ![Variance report in dark mode](docs/screenshots/06-report-dark.png) |

On a laptop or tablet (900px and wider) the same app uses the width:

![Counting on a wide screen: left rail, entry panel and your last actions side by side](docs/screenshots/08-wide-count.png)

![The variance report as a table on a wide screen](docs/screenshots/09-wide-variance.png)

## Quick start

Needs Node 22 or 24.

```bash
git clone https://github.com/Victor-Wambua/stockroom.git
cd stockroom
npm ci
npm run dev            # http://localhost:4250
```

Open the app and click **Load demo data**. Then:

1. **Count** tab. Type or scan a code. Demo codes are on the **Print barcode labels** page of the overview, so you can point a scanner or a phone camera at the screen.
2. On the overview, **Simulate two counters (demo)** merges a synthetic two-person count, so the variance report and the review screen have something to show.
3. **Variance** tab for the report, blind recount and CSV export. **Merge** tab for files and conflicts.

Production build, served under the same sub-path as the live demo:

```bash
npm run build:pages && npm run preview    # http://localhost:4251/stockroom/
```

## How it works

```mermaid
flowchart LR
  subgraph Phone A
    A1[Scan / keypad] --> A2[Reducer] --> A3[(IndexedDB<br/>append-only events)]
  end
  subgraph Phone B
    B1[Scan / keypad] --> B2[Reducer] --> B3[(IndexedDB)]
  end
  A3 -- count file .json --> L[Lead phone: merge = set union]
  B3 -- count file .json --> L
  L --> V[deriveView: pure function of the event set]
  V --> R[Variance report, conflicts, adjustment CSV]
```

- Nothing is stored as "the count". Every scan, keypad entry, undo, new item, barcode link and review decision is an **event** with a hybrid logical clock. The count on screen is a pure function of the set of events (`src/core/derive.ts`).
- **Merge is set union** by event id, sorted by `(clock, device, id)` (`src/core/merge.ts`). That gives commutative, associative and idempotent merging, so there is no sync server and no coordination.
- A new event is always stamped after every event the device has seen, so decisions made after a merge win over what they reviewed.
- Money is integer cents; percentages are integer basis points; sums use `BigInt`.
- A hand-written service worker precaches the build, resolved against its own scope, which is why the app works under `/stockroom/`.

Design decisions and trade-offs are in **[docs/CASE-STUDY.md](docs/CASE-STUDY.md)**.

## Testing

```bash
npm test                      # Vitest unit and property tests (145 tests)
npx playwright install chromium
npm run test:e2e              # Playwright end-to-end (15 tests, builds and serves /stockroom/)
npm run lint && npm run typecheck
```

What the 145 unit tests cover (all run offline, in about half a second):

- **Barcode:** check digits against published EAN-13, EAN-8 and UPC-A examples; a property that any single changed digit is caught; the EAN-13 bar patterns, decoded back by an independent decoder inside the test.
- **CSV:** quotes, doubled quotes, embedded newlines, BOM, `sep=`, semicolons and tabs, unterminated quotes, a round-trip property, and row-level import errors with line numbers.
- **Merge:** fast-check properties for commutativity, associativity, idempotence, grow-only, import-order independence, convergence of the derived counts, and a test that two or three devices driven by the real reducer converge in any exchange order. A deliberately broken merge fails four of them.
- **Variance:** integer arithmetic, rounding, sort order, thresholds, uncounted handling, and a property that all outputs are integers and net equals counted minus expected.
- **Reducer and flow:** validation, undo, clocks that stay ahead after an import, lookup, and the count-screen state machine.
- **IndexedDB layer** on `fake-indexeddb`: persistence across reopen, idempotent writes, cascading delete.
- **Files:** count-file validation against malformed and hostile input, CSV export with formula-injection protection.

The 15 end-to-end tests run in Chromium with a Pixel 7 profile (the wide-screen tests set their own viewport):

- **Full flow:** load demo, count with simulated wedge-scanner typing, export, a second browser context joins from the file and counts, the lead imports (twice), resolves a conflict, and the report is compared with an independent calculation. The adjustment CSV is parsed.
- **Accessibility:** axe-core on every screen and dialog, light and dark: 0 violations (2 tests).
- **Layout and navigation** (8 tests): a page title per view, focus on the view heading after navigating, the skip link, a dialog returning focus to its opener, the first-use explanation on the Count screen, no horizontal scroll at 320px, the left rail and variance table at 900px and 1440px, and axe on the wide layout in light and dark.
- **Offline:** the SW scope, manifest and icons under `/stockroom/`, then `context.setOffline(true)`, reload and use the app.
- **Reduced motion** (2 tests) and a **BarcodeDetector** test that decodes 12 of the app's rendered labels with the browser's own decoder (skipped where the browser lacks it; it ran in the local Chromium).

Set `E2E_BASE_URL=https://victor-wambua.github.io/stockroom/` to run the same suite against the deployed site. I ran it that way after the latest deploy: 15 passed, including the offline reload on the live URL.

## Design notes

- **Wide screens.** Below 900px nothing changes: one column with a bottom tab bar. From 900px the tab bar becomes a left rail, content is left-aligned up to 1080px, and boxes become hairline-ruled sections. The variance report switches from cards to a table with column headers; over, short and match are spelled out in text next to the colour.
- **Navigation.** Each view sets its own page title. After navigating, focus moves to the view's heading, except on Count, where the scan field keeps focus so a scanner works at once. The skip link no longer changes the route (the app routes on the URL hash).
- **Plain status text.** The "Demo" tag, the not-counted count and over/short labels are plain text, not pills. Filter chips on the report are underlined toggle buttons.
- **Count screen.** Before anything is counted it shows how to count, with a real item from the loaded stock list. Unmatched text or unknown barcodes say what to do next.
- Not verified here: a physical phone, a real on-screen keyboard, or screen readers. The checks were axe-core, keyboard tab order and Chromium at 320 to 1440px.

## Project layout

```
src/core/      pure logic: clock, merge, derive (the view), reducer, variance, scan, recount
src/lib/       barcode + EAN-13 SVG, CSV, stock import, count file, exports, money, demo data
src/data/      IndexedDB wrapper
src/app/       store, router, feedback (sound, haptics), shell
src/screens/   Home, NewSession, Dashboard, Count, Report, Recount, Sync, Labels, Settings
src/ui/        Keypad, Camera, dialogs, icons, logo
public/        service worker template, manifest, icons
tests/unit/    Vitest   tests/e2e/   Playwright
docs/          CASE-STUDY.md and screenshots
```

## Configuration

There is no server and no environment file.

| Setting                               | Where                   | Default                          |
| ------------------------------------- | ----------------------- | -------------------------------- |
| Flag threshold, percent               | Variance tab            | 5%                               |
| Flag threshold, value                 | Variance tab            | 1,000.00 in the session currency |
| Treat uncounted as zero               | Variance tab            | off                              |
| Counter name, sound, vibration, theme | Settings                | auto name, on, on, system        |
| Build base path                       | `VITE_BASE` or `--base` | `./` (`/stockroom/` for Pages)   |

## Status and roadmap

Portfolio build with synthetic data. Honest limits:

- **Not tested with a physical phone camera or a hardware scanner.** Camera reading uses the browser's `BarcodeDetector`, which Chrome on Android has and some other browsers lack. Where it is missing, the app says so and falls back to keyboard-wedge scanners and typing. The wedge path is tested with simulated fast typing, not real hardware.
- Whole units only. No weights or fractions.
- No QR transfer of count files, and no accounts or permissions: anyone with a file can merge it. Files are plain JSON, not encrypted.
- Device clocks are trusted for ordering. A phone with a badly wrong clock can win last-write-wins on a conflict, which is why conflicts are shown for review.
- Blind recount is a single second round.

Next steps: QR-chunk transfer for phone-to-phone sync without files; a second recount round; per-location assignment so two counters are not sent to one shelf; Code 128 label rendering; import of ERP exports in more formats.

---

Built by Victor Wambua — [portfolio](https://victor-wambua.github.io/victor-portfolio/) · [case studies](https://github.com/Victor-Wambua/case-studies)

Licensed under the [MIT License](LICENSE).
