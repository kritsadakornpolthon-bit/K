# Signal Lab runbook

The page **Olymptrade Signal Lab** (https://claude.ai/artifact/StpkN1xLYjEoAFwLkRt9rJ) shows what this
folder's engine writes to its database. The page's หาสัญญาณ button fires the scheduled task
`trig_01RNu3QunrmCTMdoJrMVcSU4` ("Signal Lab scan"), which wakes the Claude session that built it.
Typing "หาสัญญาณ" in that chat does the same.

## One cycle

1. Fresh container only: `cd /home/user/K && git fetch origin claude/exciting-gates-p84sz2 && git checkout claude/exciting-gates-p84sz2`
2. `ArtifactData list` — collection `lab`, the URL above, `out_dir` `/home/user/K/market-data/state`.
   Note each document's `version`.
3. `cd /home/user/K/market-data && python3 signal_lab.py cycle --state state/lab --out out`
4. `ArtifactData batch` on the same URL: `set` lab/scan, lab/stats, lab/pending, lab/recent and lab/assets,
   each from `out/<name>.json` with `file_path`, pinned with the `if_version` from step 2.
   Never touch `lab/config` (it holds the scheduled task id the button uses).

A cycle takes about 10 seconds of compute: it loads the public Olymptrade assets page (names, OTC and
composite prices), pulls Yahoo 1-minute candles for the 114 real-market assets, settles every setup whose
expiry has passed, updates the statistics and scans for new setups.

## Reseeding the statistics

`python3 signal_lab.py backtest --out out` replays the last 5 days and rewrites `out/stats.json` with
backtest counts only. It throws away live counts, so only reseed when the person asks, and if they do,
merge: keep each row's `live_w/live_l/live_t` from the current `lab/stats`.

## Files

| File | What it is |
|---|---|
| `signal_lab.py` | engine: data, strategies, settlement, Beta-posterior learning, scan |
| `fetch_overview.js` | opens Olymptrade's public assets page and saves the asset overview it loads |
| `signal-lab.html` | the published page (db + `Claude Code Remote` `fire_trigger`) |
| `tests/test_signal_lab.py` | unit tests: settlement, probabilities, source choice, names |
