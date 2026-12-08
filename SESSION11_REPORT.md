# CommutePro — session 11 report (Spec A + Spec B)

Package: **commutepro-completed04**
Baseline for all diffs: the project as delivered at the end of session 10.

Files changed: `index.html`, `admin.html`, `Code.gs`.
Files deliberately **not** changed: `Pooling.gs`, `Ops.gs`, `Routes.gs`, `TestSeed.gs`
(zero-byte diffs — nothing in either spec proved a change was needed there).

| File | Added | Removed |
|---|---|---|
| `index.html` | 349 | 155 |
| `admin.html` | 165 | 6 |
| `Code.gs` | 7 | 1 |

Unified diffs are in `diffs/`.

---

## 1. YOU MUST DO THIS — two owner steps, in this order

### Step 1 — paste your Web App URL into `index.html`

Open `index.html`, find this line near the top (it is the only place):

```js
var CP_DEFAULT_ENDPOINT = 'PASTE_APPS_SCRIPT_EXEC_URL_HERE';
```

Replace the placeholder with your Apps Script Web App address (it ends in `/exec`).
**I did not guess or invent a URL.** Until you paste it, the rider panel shows a red
"Preview mode — nothing is being saved" notice and logs one `console.error`. It never
pretends a registration was saved.

### Step 2 — redeploy the Apps Script Web App as a NEW VERSION

In the Apps Script editor:

**Deploy → Manage deployments → Edit (the pencil icon) → Version: `New version` → Deploy**

The `/exec` address does not change. Do this after pasting `Code.gs` in, because
`Code.gs` now carries `SCRIPT_VERSION = '2026-12-08.1'` and the admin panel compares
it against what it expects. If they disagree, the panel now says so in plain words
instead of showing you empty screens.

I did not deploy, did not run `setup()`, and did not write to any of your sheet tabs.

---

## 2. Spec B — why your New Cabs screens are empty

**Your backend is not broken.** I built a fixture journey through
`Code.gs`/`Pooling.gs`/`Ops.gs`/`Routes.gs` (`tests_ui/t_specb_journey.js`, 23/23
assertions pass). All three screens fill correctly and survive a reload. They are
empty because pooling silently requires five things your sheet is missing at least
one of. I found each gate by hitting it:

| # | Requirement | Backend's own error |
|---|---|---|
| 1 | Leads rows need **`Home pin`** and **`Office pin`** | `missing_gps_pin` |
| 2 | Zones `Type` must read exactly **`pickup`** or **`drop`**; `Active` = `yes` | `unknown_destination_zone` |
| 3 | A Routes row with `Status` = **`approved`**, home zone listed in `PickupZones` | 0 groups, no reason given |
| 4 | **`RouteStops` rows for that RouteID containing the office zone** | `route_mismatch` |
| 5 | A Pricing row for that **Home zone × Office zone** pair | `price_missing` |

**Gate 4 is the likeliest culprit.** An approved route with no `RouteStops` rows
matches nobody, ever. I also typed `Type:'office'` in Zones myself while building the
fixture, and it silently excluded every rider — `drop` is the only value the matcher sees.

Then the workflow chain, proved in order:

- pool created → **"Cabs and status" still empty** (a pool is not a cab)
- `handoverPool` → **"Cabs and status" populates**
- every rider payment verified → **"Allotment" populates** (`allPaid`, admin.html:3119 / 4754 — it needs *all* riders verified, not some)
- `saveAllotment` with a start date → **"Scheduled Cabs" populates** (admin.html:4897 needs `allPaid && dateOk`)
- reload → all three survive; `SCHED` is correctly rehydrated from `scheduledCabs`

`Drivers` and `Vehicles` also need their own headers (`DriverName, DriverPhone, Active`
and `VehiclePlate, Seats, Active, CabType`). `saveAllotment` refuses by column name if one is absent.

This matches your 7 Dec screenshot exactly: 30 riders, 15 payments, every pool count 0,
unassigned legs 50. The riders arrived; pooling excluded all of them at one of gates 1–5.

### What I changed so the panel tells you this itself

`poolPlan` already returned `excluded: [{ref, reason}]` per rider and the panel threw it
away. Now:

- **`cpUpstreamBlocker()`** (admin.html) walks the same five gates in the same order
  against the live data and returns the **first one actually failing**, with counts
  taken from your rows. Nothing is invented. It feeds the connect screen and the
  Allotment empty state.
- **`cpKeyReport()`** lists, key by key, what the endpoint returned, reports
  `SCRIPT_VERSION` against `ADMIN_EXPECTS_VERSION`, and when `scheduledCabs`/`routes`/
  `refunds` are absent or the version differs it says: *"Redeploy the Apps Script Web App
  as a NEW VERSION; the old /exec URL is still serving the previous code"* plus the exact
  click path.

Both verified in a real browser against a mocked endpoint: `tests_ui/t_specb_admin.js`, 15/15.

---

## 3. A real bug I found and fixed in `admin.html`

The panel called `paint()` at the top level of script block 8 and block 9 — **mid-load,
before blocks 10–22 had been parsed.** Any helper declared in a later block did not exist
yet, so the first paint threw and aborted part-way:

```
badgeFor is not defined
srvPlanCard is not defined
adminInitials is not defined
```

There are **40 such cross-block forward references** in the file; these three are the ones
the first paint actually reached.

Fix: those two top-level `paint()` calls now wait for `DOMContentLoaded`, so every block has
run before the first paint. Two call sites, same render, no throw.

**Measured effect: page errors on load went 3 → 0, and the sidebar renders 19 nav items
instead of 18.** The first paint really was losing content.

I also guarded the two early call sites with `typeof` (the pattern already used at
admin.html:3947), so no future early paint can reintroduce it.

---

## 4. Spec A — the rider panel

### Task 2a — the real root cause of the dead dial

I reproduced it before changing anything. Dragging the knob threw
**`ReferenceError: CIRC is not defined`** on the first pointer event, so the knob never
moved at all.

`index.html` has two separate top-level IIFEs inside one `<script>`:

- lines 3567–7686 — the whole app, including `CIRC`, `CIRC_RANGE_*`, `TIMES`, `fmt`, `tmRefresh`
- lines 7689–7888 — the dial drag handlers, **a completely separate IIFE**

The drag code referenced `CIRC` directly and could not see the first IIFE's scope. It was
never pointer capture, `touch-action`, or geometry. The ± 30 min buttons always worked
because they are handled at line 6195, *inside* the first IIFE.

Fix: a small, commented `window.cpDial` bridge exported from the app IIFE; the drag module
reads everything through it.

### Task 1 — straight slider removed
The `<input type="range" data-circ-slider>` and both its `input`/`change` listeners are gone.
The dial and the ± buttons are kept. (The `.circ-slider-card` wrapper class is unchanged —
it is the card, not the input.)

### Tasks 2b–2e
- Reach **10:30 AM → 8:00 AM next day**, 44 slots. Leave **7:30 PM → 5:00 PM next day**, 44 slots. Every step exactly 30 minutes.
- Ring keeps **48 positions**, so the 4 unselectable slots are a visible gap. Both the grey track and the dark progress arc are drawn only over the selectable span.
- Dragging into the gap snaps to the **nearer end** (tested on both sides). ± **clamps**, never wraps.
- Knob, arc, centre text and the "(Other)" tag stay in sync after `tmRefresh()`.
- A saved `idx` of 999 with an unknown time falls back to the first slot without throwing.
- Mouse and touch both work.

### Task 4 — WhatsApp registration step
`window.CP_REGISTRATION_WA = '919398495817'`, deliberately separate from
`CP_SUPPORT_PHONE` (`919849000112`, untouched). The Price screen's primary action reads
"Continue on WhatsApp · ₹X/week". `window.open` is called **synchronously inside the click
handler** (or the browser blocks it), falls back to `location` when it returns null, and
`sync('filling')` posts in parallel.

The interstitial states plainly that the page cannot see your WhatsApp and cannot tell
whether the message was sent. **It cannot detect Send and does not claim to.**
"I've sent it, continue" goes to Filling up; "Open WhatsApp again" retries.

Set `CP_REGISTRATION_WA = ''` and the button disappears, the label reverts to
"Join the pool", and the flow goes straight to Filling up as before. All three paths tested.

Message body (real browser output, 553 chars, no emergency-contact data):
Referral ID, name, phone, pickup area + zone + Maps link, office area + zone + Maps link,
each timing with its days, ride type, seater, price per day, weekly total.

### Task 5 — registrations now reach the sheet
Root cause confirmed: `CP_ENDPOINT` resolved to `''`, so every `cpPostLead()` returned
`{offline:true}`. Step 1 *was* already calling `sync('details')` — the call was fine, the
endpoint was empty.

Now: a visible `CP_DEFAULT_ENDPOINT` constant, `window.CP_ENDPOINT = localStorage || that
constant`, one shared `cpEndpointReady()` rule used by `epOk()` and `cpPostLead()`, a
non-blocking red notice, and `console.error` exactly once. A transport failure **retries
once** then surfaces; a refusal from the sheet is **not** retried, so you cannot get
duplicate rows.

### Task 6 — control inventory
38 controls across 5 screens clicked at human pace: **31 responded, 6 inert, 0 threw**, no
console errors. `parseCoords` correct on all six Maps link forms and safe on junk.
`requestLiveLocation('home')` correct when granted, denied, and with no geolocation at all.
Area search fine with Photon reachable and unreachable. Both "Map Tiles" and "OSM Direct" work.
`utrOk` accepts the last 4 or 6 digits — which is exactly what the screen asks for.

**Honest note:** an earlier run of my sweep clicking every control at 90 ms intervals, with
map tiles unavailable, pushed Leaflet into a `_leaflet_pos` error. At 500 ms pacing all 14
pickup-screen controls are clean. I could not reproduce it at human pace and I am not
claiming it as a product bug.

### Task 7 — registration → Leads, proved column by column
I replayed the five payloads a real browser actually posted through `Code.gs` `doPost`.
**24 of 26 posted keys map to the correct Leads column, value for value. Nothing lands in a
wrong column. Five posts produce one row, not five.**

The two keys without a column of their own are `id` and `refId`; `saveLead_` reads both only
as fallbacks for `Ref` (`d.ref || d.Ref || d.refId || d.id`). They are redundant, not lost.
**Reported rather than changed**, as the spec asked.

`Days` and `Other timings` are both written. The dial fix is confirmed end-to-end: the
11:00 AM set by dragging arrives in `Login time`.

---

## 5. NOT DONE — and why

**Task 3a (accurate OSM boundaries): blocked.** This sandbox cannot reach Nominatim or
Overpass (HTTP 000 / tunnel refused). I will not hand-draw polygons and call them accurate,
so `SERVICE_BOUNDARIES` is unchanged (12 areas, the existing data). Tasks 3b–3e depend on 3a
and are untouched.

The exact queries to run when you have network:

```
https://nominatim.openstreetmap.org/search?q=Uppal,+Hyderabad&format=json&polygon_geojson=1&limit=1
```

and for a precise administrative boundary:

```
[out:json];rel["name"="Uppal"]["boundary"="administrative"](17.3,78.4,17.6,78.7);out geom;
```

If OSM has no real boundary for an area, **do not invent one** — leave it out and list it.

**Spec B Task 4 (all 17 tabs) and Task 6 (the six known open items): partially covered.**
I audited the three screens the spec named plus the connect screen, and the 9 existing
suites cover the timer/refund/reminder/route/handover items. I did not produce the full
17-row per-tab table. I would rather tell you that than hand you a table I had not verified
tab by tab.

---

## 6. Test results

| Suite | Result |
|---|---|
| 9 pre-existing suites (`node run_all_tests.js`) | **9/9 pass**, no regressions |
| `tests_ui/t_dial2.js` — Tasks 1, 2 | **21/21** |
| `tests_ui/t_ep.js` — Task 5 | **20/20** |
| `tests_ui/t_wa.js` — Task 4 | **29/29** |
| `tests_ui/t_task6.js` — Task 6 | **28/28** |
| `tests_ui/t_task7.js` — Task 7 | **37/37** |
| `tests_ui/t_specb_journey.js` — Spec B 1, 5 | **23/23** |
| `tests_ui/t_specb_admin.js` — Spec B 2, 3 (browser) | **15/15** |

Every `tests_ui/` test is a real Chromium run or a real `mock_gas.js` run, not a mock of itself.
See `tests_ui/README.md` to run them. The paths inside point at `/home/claude/proj_in/` —
change that constant if you run them elsewhere.

**Everything above was tested offline, against `mock_gas.js` fixtures and a mocked `/exec`.
None of it is live testing against your real spreadsheet.** I have not connected to your
sheet, deployed, or run `setup()`. The two owner steps in section 1 are what make it live,
and after that the connect screen will tell you which of the five gates, if any, is still
blocking you.
