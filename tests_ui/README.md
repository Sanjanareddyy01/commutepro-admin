# Browser tests for index.html (Playwright + Chromium)

These were written for session-11 Spec A and are real browser runs, not mocks.

    npm i -D playwright && npx playwright install chromium
    node tests_ui/t_dial2.js     # Task 1 + Task 2: dial ranges, drag, gap, clamping
    node tests_ui/t_ep.js        # Task 5: CP_DEFAULT_ENDPOINT, offline notice, retry-once
    node tests_ui/t_wa.js        # Task 4: WhatsApp handoff, message body, interstitial
    node tests_ui/t_task7.js     # Task 7: posted payload -> Leads columns (uses mock_gas.js)
    node tests_ui/repro_dial.js  # the original Task 2a bug reproduction

`driver.js` walks the rider flow (step 1 -> Timings) and filters out the
map-tile network errors that this sandbox cannot serve.
`payloads.json` holds the five payloads actually posted by a real browser run;
t_task7.js replays them through Code.gs doPost.

Note: the paths inside these scripts point at /home/claude/proj_in/index.html.
Change that constant if you run them elsewhere.
