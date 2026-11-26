# Stockroom: case study

## The problem

Think of a hardware shop in Nairobi, a church-run clinic store, or an NGO warehouse holding school supplies. Once or twice a year someone decides the books and the shelves have drifted too far apart. The shop closes for a day. Two or three people walk the aisles with clipboards. Afterwards one person retypes the sheets into Excel.

Three things go wrong, every time:

1. **Transcription errors.** A 17 becomes a 71 on the way into the spreadsheet, and nobody can tell which.
2. **Double counting and gaps.** Two people count the same shelf, or each assumes the other did the back room.
3. **The reason is found too late.** The totals differ from the books, but the variance only gets looked at weeks later, when nobody remembers what was on the shelf.

Signal in a concrete warehouse is poor, staff phones are cheap Android devices, and a server, subscription or app-store install is a real barrier. I wanted something that works the first time someone opens a link.

## Goals and non-goals

**Goals:** count fast with a scanner or a thumb; work with no signal; let several phones count at once and still end up with one answer; make disagreements visible; give the lead a variance report that points at money, and a file the accountant can import.

**Non-goals:** live multi-user sync, user accounts, fractional units or lot tracking, purchasing, or replacing the ERP. It is a counting and reconciliation tool.

## What I built

A TypeScript (strict) and Preact PWA. IndexedDB holds the data, a hand-written service worker makes it work offline, and there is no backend. Everything in the app, including the live demo, runs in the browser.

![Counting and the variance report](screenshots/hero.png)

The flow: import the books from CSV, count by wedge scanner, camera, search or keypad, export a count file from each phone, merge the files on the lead phone, review conflicts, run a blind recount on the biggest variances, then export an adjustment CSV or print the report.

## Design decisions and trade-offs

**1. PWA instead of a native app.** There was no native toolchain on the machine I built this on, but I would have made the same call anyway. No app-store account, no install friction, one URL to send on WhatsApp, and it runs on cheap Android phones. The cost is real: camera barcode reading depends on the browser's `BarcodeDetector`, which is not everywhere, and background behaviour is limited. I treat the camera as one input among several, not the foundation.

**2. Local-first with mergeable logs instead of a server.** The alternative was a small API with a database and live sync. It would need hosting, accounts and a working connection in exactly the places that have none. Instead each phone records an append-only log of events: device id, a hybrid logical clock, item, location, and either a delta (a scan is +1) or an absolute count. The "count" is never stored. It is computed from the events.

**3. Merge as set union, with semantics that fit counting.** Because events are immutable and have unique ids, merging is a set union. That makes it commutative, associative and idempotent by construction, and I property-test it with fast-check, including a test where devices generate events through the real reducer and exchange files in every order. Breaking the tie-break rule in the merge makes four of those tests fail, which is how I know they are checking something.

The per-slot rule is simple. For one item, in one location, in one round: the value is the latest absolute count plus any deltas after it. Undo is a `void` event, not a deletion, so it merges too. A phone that has imported a file always stamps its next event after everything it has seen, so a decision made after a merge wins over what it reviewed. I hit a bug in the first version of the review rule: a resolution event was excluded from the "who touched this slot" set, so a later scan from another phone did not reopen the review. A unit test found it.

**4. Conflicts are surfaced, not overwritten.** Last-write-wins is fine for the number the report uses in the meantime, but silently picking a winner would hide the exact situation the tool exists for. Two phones that set different totals for a slot are flagged as "different totals". Two phones that both added to a slot are flagged as "counted twice?", because the common real-world cause is two people walking the same shelf. The lead resolves with one tap or a typed number, and that decision is another event that travels in the lead's file.

**5. Blind recount as a control.** People who see the first number tend to confirm it. The recount screen lists which items to recount (ranked by value at risk using the _first_ count, so an item does not vanish from the list after being recounted) and shows no counted or expected quantity. The recounter enters a total, and the report then shows first count and recount side by side. For the same reason the normal count screen never shows the expected quantity.

**6. Money and arithmetic.** Costs are integer cents, percentages are integer basis points, and summary totals use `BigInt`, so a large book cannot silently lose precision. Uncounted items are not treated as zero by default, because "nobody counted it yet" and "it is missing" are different. A toggle exists for when the count is finished. Exports protect text cells against spreadsheet formula injection (`=`, `+`, `-`, `@` prefixes), because a product name is user data.

## How it's kept correct and safe

- **Unit and property tests (145)** cover barcode check digits, CSV edge cases, merge laws, the derived counts, variance arithmetic, the reducer and its state machine, the IndexedDB layer, and file validation.
- **End-to-end tests (7)** run the whole flow with two separate browser contexts exchanging a real file, then compare the report with a second, independent calculation inside the test. axe-core runs on every screen and dialog in light and dark and finds no violations. One test goes offline with `context.setOffline(true)` and reloads under the `/stockroom/` sub-path, checking the service-worker scope and manifest paths.
- **Hostile input.** Count files are validated field by field: ids, lengths, integer ranges, known event types, and one session per file. Unknown properties are dropped. CSV import has size and row limits.
- **Privacy.** Nothing leaves the device. There are no analytics and no third-party requests at runtime. The cost is that data lives in browser storage, so the app tells people to export when they finish.
- **Failure modes.** If IndexedDB is blocked (some private modes), the app says so rather than pretending to save. If a storage write fails mid-count, a banner tells the user to export now.

## Camera and scanner reality

This is where I have to be honest about what I could and could not test.

- **Keyboard-wedge scanners** type the code and Enter, so the path is an ordinary text field. I tested it with simulated fast keystrokes in Playwright, including with nothing focused, where the page redirects focus to the scan field. I did not test with real USB or Bluetooth hardware, and scanners that add prefixes or suffixes are not handled.
- **Camera** uses `BarcodeDetector` with `getUserMedia`. I could not test it on a physical phone. What I did verify: the app's own EAN-13 renderer produces labels that the browser's built-in decoder reads back correctly (12 of 12 in the e2e test, in desktop Chromium), and the check-digit and bar-pattern code is tested against published examples and an independent decoder. I did not test autofocus, glare, motion blur or low-end camera quality, which are what hurt on a cheap phone. The camera reader also waits for the barcode to leave the frame before accepting another read, so holding a phone still does not count the same item repeatedly. That logic is untested against a real camera.
- **Fallbacks** matter more than the camera: search by name, a large keypad, and an on-screen keyboard toggle (the scan field hides the soft keyboard by default on touch devices so it does not cover the screen).

## What I'd do differently, and what's next

- A QR-chunk transfer so two phones can sync face to face with no file at all. I chose file export and the Web Share sheet first because they are simpler and testable, but QR is the better story at the shelf.
- Assign locations to counters up front, so overlap is prevented rather than detected.
- Allow a third and later recount round in the interface (the data model already supports it).
- Test with real hardware and real shops' CSV exports. My importer's header aliases are guesses until then.

## Status

Portfolio build. All data is synthetic (a made-up hardware store; demo barcodes use the GS1 in-store prefix range so they cannot match real products). Not used by any real shop. Camera scanning and hardware scanners are untested on real devices, as above.
