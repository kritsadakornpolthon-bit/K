#!/usr/bin/env python3
"""Olymptrade Signal Lab engine: scan, settle, learn.

Commands
  backtest --out DIR              seed strategy statistics from the last 5 days of data
  cycle --state DIR --out DIR     settle due setups, update statistics, scan every asset

Data
  * Asset list and names: Olymptrade's public "Assets & Trading Conditions" page
    (fetch_overview.js). OTC and composite assets exist only at Olymptrade, so their
    prices also come from that page (5-minute closes, about one day).
  * Every other asset: Yahoo Finance 1-minute candles (unofficial public chart API).

Honesty rules built in
  * A setup is only "qualified" when its record says the win rate is above the
    break-even rate with at least QUALIFY_PROB probability and enough trades behind it.
  * Every setup, qualified or not, is settled later as win / loss / tie from real
    prices, and the result feeds the statistics. Nothing is ever deleted to look better.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
PAYOUT = 0.85                      # best Basic-status payout Olymptrade advertises
BREAKEVEN = 1 / (1 + PAYOUT)       # win rate needed to break even
EXPIRIES = (5, 15)                 # minutes
QUALIFY_PROB = 0.90                # P(win rate > break-even) needed to qualify
QUALIFY_MIN_N = 60                 # effective trades behind a qualified setup
PRIOR_CAP = 300                    # backtest counts at most this many trades per key
MAX_DELAY = {60: 3.0, 300: 7.0}    # minutes a feed may lag and still give setups
RECENT_KEEP = 300
PENDING_CAP = 600
ENTRY_LAG = 60                     # seconds between a signal and the earliest fair entry
SIGNALS_SHOWN = 30
YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/{sym}?interval=1m&range={rng}"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36"

GROUPS = {
    "currencies": "Currencies", "crypto": "Crypto", "stocks": "Stocks", "etf": "ETF",
    "indices": "Indices", "metals": "Metals", "commodities": "Commodities",
    "otc": "OTC", "composites": "Composites",
}

STRATEGIES = {
    "rsi_rev": "RSI(14) reversal: below 30 buy Up, above 70 buy Down",
    "bb_rev": "Bollinger(20,2) reversal: close outside the band, trade back in",
    "ema_cross": "EMA 9/21 cross: trade in the direction of the cross",
    "macd_cross": "MACD(12,26,9) cross: trade in the direction of the cross",
    "stoch_rev": "Stochastic(14) reversal: crosses back from below 20 / above 80",
    "three_rev": "Three-candle reversal: after 3 candles one way, trade the other",
    # baselines, backtest only: what a trader gets with no skill at all
    "momentum": "Baseline: always follow the last candle",
    "coin": "Baseline: coin flip",
}
LIVE_STRATEGIES = ("rsi_rev", "bb_rev", "ema_cross", "macd_cross", "stoch_rev", "three_rev")

# Olymptrade pair -> Yahoo symbol where the name alone does not give it
YAHOO_SPECIAL = {
    "Bitcoin": "BTC-USD", "AUSD": "A36462-USD", "AVXUSD": "AVAX-USD", "DOGUSD": "DOGE-USD",
    "LNKUSD": "LINK-USD", "POLUSD": "POL28321-USD", "TONUSD": "TON11419-USD",
    "TRUMPUSD": "TRUMP35336-USD", "UNIUSD": "UNI7083-USD",
    "XAUUSD": "GC=F", "XAGUSD": "SI=F", "PL": "PL=F", "HG": "HG=F",
    "NG": "NG=F", "WTI": "CL=F", "_BRN": "BZ=F",
    "ES": "ES=F", "NQ": "NQ=F", "YM": "YM=F", "TF": "RTY=F", "NKD": "NKD=F",
    "FDAX": "^GDAXI", "FCE": "^FCHI", "FESX": "^STOXX50E", "HSI": "^HSI", "Z": "^FTSE",
    "FB": "META", "HOMEDEPOT": "HD", "PEPSICO": "PEP", "BMW": "BMW.DE", "NOVN": "NOVN.SW",
    "COSTCO": "COST",
}


# ---------------------------------------------------------------- assets
def group_of(groups: list[str]) -> str:
    g = set(groups)
    if "otc" in g:
        return "otc"
    if "composite" in g:
        return "composites"
    for raw, key in (("currency", "currencies"), ("crypto", "crypto"), ("etf", "etf"),
                     ("index", "indices"), ("metal", "metals"), ("goods", "commodities")):
        if raw in g:
            return key
    return "stocks"  # "stock", "usa_region" and the one asset with no group (PayPal)


def yahoo_symbol(pair: str, group: str) -> str | None:
    if group in ("otc", "composites"):
        return None
    if pair in YAHOO_SPECIAL:
        return YAHOO_SPECIAL[pair]
    if group == "currencies":
        return pair + "=X"
    if group == "crypto" and pair.endswith("USD"):
        return pair[:-3] + "-USD"
    return pair


def fetch_overview(path: Path) -> dict:
    subprocess.run(["node", str(HERE / "fetch_overview.js"), str(path)], check=True,
                   stdout=subprocess.DEVNULL)
    return json.loads(path.read_text())


def load_assets(overview: dict) -> list[dict]:
    assets, seen = [], set()
    for chart in overview["charts"]:
        a = chart["asset"]
        if a["pair"] in seen:
            continue
        seen.add(a["pair"])
        group = group_of(a.get("groups") or [])
        olymp = [(c["ts"], float(c["c"])) for c in chart.get("candles") or [] if c.get("c") is not None]
        assets.append({
            "pair": a["pair"], "name": a["title"], "group": group, "precision": a.get("precision", 5),
            "symbol": yahoo_symbol(a["pair"], group),
            "olymp": olymp, "olymp_frame": chart.get("candle_frame", 300),
            "olymp_change": (chart.get("delta") or {}).get("percent"),
        })
    return assets


# ---------------------------------------------------------------- prices
def _ssl_context() -> ssl.SSLContext:
    cafile = os.environ.get("SSL_CERT_FILE") or os.environ.get("REQUESTS_CA_BUNDLE")
    return ssl.create_default_context(cafile=cafile) if cafile else ssl.create_default_context()


SSL_CTX = _ssl_context()


def yahoo_1m(symbol: str, rng: str = "1d") -> list[tuple[int, float]]:
    url = YAHOO.format(sym=urllib.parse.quote(symbol), rng=rng)
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=20, context=SSL_CTX) as r:
                data = json.load(r)
            res = (data.get("chart") or {}).get("result") or []
            if not res:
                return []
            ts = res[0].get("timestamp") or []
            closes = ((res[0].get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
            return [(t, float(c)) for t, c in zip(ts, closes) if c is not None and t % 60 == 0]
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return []
            time.sleep(1.5 * (attempt + 1))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
            time.sleep(1.5 * (attempt + 1))
    return []


def fetch_all(symbols: list[str], rng: str) -> dict[str, list[tuple[int, float]]]:
    with ThreadPoolExecutor(max_workers=8) as pool:
        return dict(zip(symbols, pool.map(lambda s: yahoo_1m(s, rng), symbols)))


def complete_bars(series: list[tuple[int, float]], bar: int, now: float) -> list[tuple[int, float]]:
    """Drop the bar still forming (its close time is in the future)."""
    return [(t, c) for t, c in series if t + bar <= now]


# ---------------------------------------------------------------- indicators
def ema(xs: list[float], n: int) -> list[float]:
    k, out, e = 2 / (n + 1), [], None
    for x in xs:
        e = x if e is None else x * k + e * (1 - k)
        out.append(e)
    return out


def rsi(xs: list[float], n: int = 14) -> list[float | None]:
    out: list[float | None] = [None] * len(xs)
    if len(xs) <= n:
        return out
    gains = losses = 0.0
    for i in range(1, n + 1):
        d = xs[i] - xs[i - 1]
        gains += max(d, 0)
        losses += max(-d, 0)
    ag, al = gains / n, losses / n
    out[n] = 100 if al == 0 else 100 - 100 / (1 + ag / al)
    for i in range(n + 1, len(xs)):
        d = xs[i] - xs[i - 1]
        ag = (ag * (n - 1) + max(d, 0)) / n
        al = (al * (n - 1) + max(-d, 0)) / n
        out[i] = 100 if al == 0 else 100 - 100 / (1 + ag / al)
    return out


def bands(xs: list[float], n: int = 20, k: float = 2.0):
    lo: list[float | None] = [None] * len(xs)
    hi: list[float | None] = [None] * len(xs)
    for i in range(n - 1, len(xs)):
        w = xs[i - n + 1:i + 1]
        m = sum(w) / n
        sd = math.sqrt(sum((x - m) ** 2 for x in w) / n)
        lo[i], hi[i] = m - k * sd, m + k * sd
    return lo, hi


def stoch(xs: list[float], n: int = 14) -> list[float | None]:
    out: list[float | None] = [None] * len(xs)
    for i in range(n - 1, len(xs)):
        w = xs[i - n + 1:i + 1]
        lo, hi = min(w), max(w)
        out[i] = 50.0 if hi == lo else (xs[i] - lo) / (hi - lo) * 100
    return out


class Indicators:
    def __init__(self, closes: list[float], seed: int = 0):
        self.c = closes
        self.rsi = rsi(closes)
        self.lo, self.hi = bands(closes)
        self.e9, self.e21 = ema(closes, 9), ema(closes, 21)
        macd = [a - b for a, b in zip(ema(closes, 12), ema(closes, 26))]
        self.macd, self.macd_sig = macd, ema(macd, 9)
        self.st = stoch(closes)
        self.rng = random.Random(seed)

    def signal(self, name: str, i: int) -> str | None:
        c = self.c
        if i < 30:
            return None
        if name == "rsi_rev":
            r = self.rsi[i]
            return None if r is None else ("up" if r < 30 else "down" if r > 70 else None)
        if name == "bb_rev":
            if self.lo[i] is None:
                return None
            return "up" if c[i] < self.lo[i] else "down" if c[i] > self.hi[i] else None
        if name == "ema_cross":
            a0, a1 = self.e9[i - 1] - self.e21[i - 1], self.e9[i] - self.e21[i]
            return "up" if a0 <= 0 < a1 else "down" if a0 >= 0 > a1 else None
        if name == "macd_cross":
            a0 = self.macd[i - 1] - self.macd_sig[i - 1]
            a1 = self.macd[i] - self.macd_sig[i]
            return "up" if a0 <= 0 < a1 else "down" if a0 >= 0 > a1 else None
        if name == "stoch_rev":
            s0, s1 = self.st[i - 1], self.st[i]
            if s0 is None or s1 is None:
                return None
            return "up" if s0 < 20 <= s1 else "down" if s0 > 80 >= s1 else None
        if name == "three_rev":
            d = [c[j] - c[j - 1] for j in (i - 2, i - 1, i)]
            return "down" if all(x > 0 for x in d) else "up" if all(x < 0 for x in d) else None
        if name == "momentum":
            d = c[i] - c[i - 1]
            return "up" if d > 0 else "down" if d < 0 else None
        if name == "coin":
            return self.rng.choice(("up", "down"))
        raise ValueError(name)


def outcome(direction: str, entry: float, exit_: float) -> str:
    if exit_ == entry:
        return "tie"
    return "win" if (exit_ > entry) == (direction == "up") else "loss"


# ---------------------------------------------------------------- statistics
def _betacf(a: float, b: float, x: float) -> float:
    fpmin, qab, qap, qam = 1e-300, a + b, a + 1, a - 1
    c, d = 1.0, 1 - qab * x / qap
    d = 1 / (d if abs(d) > fpmin else fpmin)
    h = d
    for m in range(1, 300):
        m2 = 2 * m
        for aa in (m * (b - m) * x / ((qam + m2) * (a + m2)),
                   -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))):
            d = 1 + aa * d
            d = 1 / (d if abs(d) > fpmin else fpmin)
            c = 1 + aa / c
            c = c if abs(c) > fpmin else fpmin
            h *= d * c
        if abs(d * c - 1) < 3e-12:
            break
    return h


def betainc(a: float, b: float, x: float) -> float:
    """Regularized incomplete beta I_x(a, b)."""
    if x <= 0:
        return 0.0
    if x >= 1:
        return 1.0
    bt = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1 - x))
    if x < (a + 1) / (a + b + 2):
        return bt * _betacf(a, b, x) / a
    return 1 - bt * _betacf(b, a, 1 - x) / b


def score(s: dict) -> dict:
    """Combine capped backtest counts with live counts into a Beta posterior."""
    bt_n = s["bt_w"] + s["bt_l"]
    w = min(1.0, PRIOR_CAP / bt_n) if bt_n else 0.0
    a = 1 + w * s["bt_w"] + s["live_w"]
    b = 1 + w * s["bt_l"] + s["live_l"]
    n_eff = a + b - 2
    p_edge = 1 - betainc(a, b, BREAKEVEN)
    return {
        "wr_mean": a / (a + b), "p_edge": p_edge, "n_eff": n_eff,
        "qualified": p_edge >= QUALIFY_PROB and n_eff >= QUALIFY_MIN_N,
    }


def stat_key(strategy: str, expiry: int, group: str) -> str:
    return f"{strategy}|{expiry}|{group}"


def blank_stat(strategy: str, expiry: int, group: str) -> dict:
    return {"key": stat_key(strategy, expiry, group), "strategy": strategy, "expiry": expiry,
            "group": group, "bt_w": 0, "bt_l": 0, "bt_t": 0, "live_w": 0, "live_l": 0, "live_t": 0}


# ---------------------------------------------------------------- backtest
def series_for(asset: dict, yahoo: dict) -> tuple[list[tuple[int, float]], int, str]:
    if asset["symbol"]:
        return yahoo.get(asset["symbol"], []), 60, "yahoo"
    return asset["olymp"], asset["olymp_frame"], "olymp"


def backtest(assets: list[dict], yahoo: dict, now: float) -> dict[str, dict]:
    stats: dict[str, dict] = {}
    for idx, asset in enumerate(assets):
        series, bar, _ = series_for(asset, yahoo)
        series = complete_bars(series, bar, now)
        if len(series) < 60:
            continue
        ts, closes = [t for t, _ in series], [c for _, c in series]
        ind = Indicators(closes, seed=idx)
        pos = {t: j for j, t in enumerate(ts)}
        for name in STRATEGIES:
            for expiry in EXPIRIES:
                k_sec = expiry * 60
                if k_sec % bar:
                    continue
                st = stats.setdefault(stat_key(name, expiry, asset["group"]),
                                      blank_stat(name, expiry, asset["group"]))
                busy_until = 0  # one open trade per asset and strategy, like the live scanner
                for i in range(30, len(ts)):
                    if ts[i] < busy_until:
                        continue
                    j = pos.get(ts[i] + k_sec)
                    if j is None:
                        continue
                    d = ind.signal(name, i)
                    if d is None:
                        continue
                    res = outcome(d, closes[i], closes[j])
                    st["bt_" + res[0]] += 1  # bt_w / bt_l / bt_t
                    busy_until = ts[i] + k_sec
    return stats


# ---------------------------------------------------------------- live cycle
def iso(t: float) -> str:
    return datetime.fromtimestamp(t, tz=timezone.utc).isoformat(timespec="seconds")


def entry_time_for(signal_time: float, bar: int) -> int:
    """The trade is measured from the first bar close at least ENTRY_LAG after the signal,
    so nothing that happened before a person could act on it counts."""
    return int(math.ceil((signal_time + ENTRY_LAG) / bar) * bar)


def settle(pending: list[dict], prices: dict, now: float):
    """Entry = close of the bar ending at entry_time; exit = close of the bar ending expiry later."""
    still, done = [], []
    for s in pending:
        series = dict((prices.get(s["pair"]) or {}).get(s["src"]) or [])
        bar = s["bar"]
        exit_time = s["entry_time"] + s["expiry"] * 60
        last_close = max(series) + bar if series else 0
        if exit_time + 30 > now or last_close < exit_time:
            if now - exit_time > 5 * 86400:  # data never arrived: give up, count nothing
                done.append({**s, "status": "void", "settled_at": iso(now)})
            else:
                still.append(s)
            continue
        entry = series.get(s["entry_time"] - bar)
        exit_ = series.get(exit_time - bar)
        if entry is None or exit_ is None:  # market closed or a gap: no fair result
            done.append({**s, "status": "void", "settled_at": iso(now)})
            continue
        done.append({**s, "status": outcome(s["dir"], entry, exit_), "entry": entry, "exit": exit_,
                     "settled_at": iso(now)})
    return still, done


def scan(assets: list[dict], prices: dict, stats: dict[str, dict], now: float, scan_id: str,
         open_keys: set[tuple] = frozenset()):
    """open_keys: (pair, strategy, expiry) already pending; no second trade until it expires."""
    setups, overview_rows = [], []
    for idx, a in enumerate(assets):
        src, bar, series, delay = pick_source(a, prices[a["pair"]], now)
        last_t = series[-1][0] if series else None
        price = series[-1][1] if series else None
        overview_rows.append({
            "pair": a["pair"], "name": a["name"], "group": a["group"],
            "source": {"yahoo": "Yahoo Finance", "olymp": "Olymptrade"}.get(src, "-"),
            "symbol": a["symbol"] or a["pair"], "price": price, "precision": a["precision"],
            "change_1d": a["olymp_change"], "delay_min": delay,
            "last_bar": iso(last_t) if last_t else None,
        })
        if price is None or len(series) < 40 or delay is None or delay > MAX_DELAY.get(bar, 3):
            continue
        closes = [c for _, c in series]
        ind = Indicators(closes, seed=idx)
        i = len(closes) - 1
        for name in LIVE_STRATEGIES:
            d = ind.signal(name, i)
            if d is None:
                continue
            for expiry in EXPIRIES:
                if (expiry * 60) % bar or (a["pair"], name, expiry) in open_keys:
                    continue
                st = stats.get(stat_key(name, expiry, a["group"])) or blank_stat(name, expiry, a["group"])
                sc = score(st)
                setups.append({
                    "id": f"{scan_id}-{a['pair']}-{name}-{expiry}", "scan": scan_id,
                    "pair": a["pair"], "name": a["name"], "group": a["group"], "dir": d,
                    "strategy": name, "expiry": expiry, "bar": bar, "src": src,
                    "ref_price": closes[i], "signal_time": int(now),
                    "entry_time": entry_time_for(now, bar),
                    "delay_min": delay, "precision": a["precision"],
                    "wr_mean": round(sc["wr_mean"], 4), "p_edge": round(sc["p_edge"], 4),
                    "n_eff": round(sc["n_eff"]), "qualified": sc["qualified"],
                })
    return setups, overview_rows


def stat_rows(stats: dict[str, dict]) -> list[dict]:
    rows = []
    for st in stats.values():
        sc = score(st)
        rows.append({**st, "name": STRATEGIES[st["strategy"]], "wr_mean": round(sc["wr_mean"], 4),
                     "p_edge": round(sc["p_edge"], 4), "n_eff": round(sc["n_eff"]),
                     "qualified": sc["qualified"], "baseline": st["strategy"] not in LIVE_STRATEGIES})
    rows.sort(key=lambda r: (-r["p_edge"], r["key"]))
    return rows


def write_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")))


def read_doc(state_dir: Path, name: str, default):
    p = state_dir / f"{name}.json"
    if not p.exists():
        return default
    doc = json.loads(p.read_text())
    return doc.get("data", doc) if isinstance(doc, dict) else default


def price_map(assets: list[dict], yahoo: dict) -> dict[str, dict]:
    """Both feeds per asset: Yahoo 1-minute (real-market assets) and Olymptrade 5-minute."""
    return {a["pair"]: {"yahoo": yahoo.get(a["symbol"], []) if a["symbol"] else [],
                        "olymp": a["olymp"], "olymp_bar": a["olymp_frame"]} for a in assets}


def pick_source(asset: dict, feeds: dict, now: float):
    """Freshest usable feed: Yahoo 1m when it lags little, else Olymptrade 5m, else the least late."""
    cands = []
    for src, bar in (("yahoo", 60), ("olymp", feeds["olymp_bar"])):
        series = complete_bars(feeds[src], bar, now)
        if series:
            cands.append((src, bar, series, round((now - (series[-1][0] + bar)) / 60, 1)))
    if not cands:
        return None, 60, [], None
    usable = [c for c in cands if c[3] <= MAX_DELAY.get(c[1], 7.0)]
    return usable[0] if usable else min(cands, key=lambda c: c[3])


def cmd_backtest(args) -> None:
    out = Path(args.out)
    now = time.time()
    overview = fetch_overview(out / "olymp_overview.json")
    assets = load_assets(overview)
    symbols = sorted({a["symbol"] for a in assets if a["symbol"]})
    t0 = time.time()
    yahoo = fetch_all(symbols, "5d")
    stats = backtest(assets, yahoo, now)
    missing = [s for s in symbols if not yahoo.get(s)]
    write_json(out / "stats.json", {
        "updated": iso(now), "payout": PAYOUT, "breakeven": round(BREAKEVEN, 4),
        "backtest": {"at": iso(now), "days": 5, "assets": len(assets), "yahoo_symbols": len(symbols),
                     "missing": missing, "seconds": round(time.time() - t0, 1)},
        "rows": stat_rows(stats),
    })
    total = sum(s["bt_w"] + s["bt_l"] + s["bt_t"] for s in stats.values())
    print(f"backtest: {len(assets)} assets, {total} simulated trades, {len(missing)} symbols without data")


def cmd_cycle(args) -> None:
    state, out = Path(args.state), Path(args.out)
    now = time.time()
    scan_id = datetime.fromtimestamp(now, tz=timezone.utc).strftime("%Y%m%dT%H%M%S")
    stats_doc = read_doc(state, "stats", None)
    if not stats_doc:
        sys.exit("missing stats.json in the state folder: run backtest first")
    stats = {r["key"]: {k: r[k] for k in blank_stat("x", 0, "x")} for r in stats_doc["rows"]}
    pending = read_doc(state, "pending", {}).get("items", [])
    recent_doc = read_doc(state, "recent", {})
    recent = recent_doc.get("items", [])
    totals = recent_doc.get("totals") or {"qualified": {"win": 0, "loss": 0, "tie": 0, "void": 0},
                                          "all": {"win": 0, "loss": 0, "tie": 0, "void": 0}}

    t0 = time.time()
    overview = fetch_overview(out / "olymp_overview.json")
    assets = load_assets(overview)
    symbols = sorted({a["symbol"] for a in assets if a["symbol"]})
    oldest = min((p["entry_time"] for p in pending), default=now)
    yahoo = fetch_all(symbols, "5d" if now - oldest > 20 * 3600 else "1d")
    prices = price_map(assets, yahoo)

    pending, settled = settle(pending, prices, now)
    for s in settled:
        if s["status"] in ("win", "loss", "tie"):
            st = stats.setdefault(stat_key(s["strategy"], s["expiry"], s["group"]),
                                  blank_stat(s["strategy"], s["expiry"], s["group"]))
            st["live_" + s["status"][0]] += 1
        totals["all"][s["status"]] += 1
        if s["qualified"]:
            totals["qualified"][s["status"]] += 1

    open_keys = {(p["pair"], p["strategy"], p["expiry"]) for p in pending}
    setups, asset_rows = scan(assets, prices, stats, now, scan_id, open_keys)
    pending.extend(setups)
    if len(pending) > PENDING_CAP:  # stay inside one 256 KB document; dropped ones count as void
        overflow, pending = pending[:-PENDING_CAP], pending[-PENDING_CAP:]
        settled = [{**s, "status": "void", "settled_at": iso(now)} for s in overflow] + settled
        for _ in overflow:
            totals["all"]["void"] += 1
    recent = (settled + recent)[:RECENT_KEEP]
    took = round(time.time() - t0, 1)
    fresh = sum(1 for r in asset_rows if r["delay_min"] is not None and r["delay_min"] <= 7)

    qualified = [s for s in setups if s["qualified"]]
    trial = sorted((s for s in setups if not s["qualified"]), key=lambda s: -s["p_edge"])[:40]
    write_json(out / "scan.json", {
        "scan_id": scan_id, "at": iso(now), "seconds": took, "payout": PAYOUT,
        "breakeven": round(BREAKEVEN, 4), "assets": len(asset_rows), "fresh_assets": fresh,
        "setups": len(setups), "settled_now": len(settled),
        "signals": sorted(qualified, key=lambda s: -s["p_edge"])[:SIGNALS_SHOWN], "trial": trial,
    })
    write_json(out / "stats.json", {**stats_doc, "updated": iso(now), "rows": stat_rows(stats)})
    write_json(out / "pending.json", {"updated": iso(now), "items": pending})
    write_json(out / "recent.json", {"updated": iso(now), "items": recent, "totals": totals})
    write_json(out / "assets.json", {"updated": iso(now), "items": asset_rows})
    print(f"cycle {scan_id}: {len(asset_rows)} assets ({fresh} fresh), {len(setups)} setups "
          f"({len(qualified)} qualified), settled {len(settled)}, pending {len(pending)}, {took}s")


def main(argv=None) -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = p.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("backtest")
    b.add_argument("--out", required=True)
    b.set_defaults(fn=cmd_backtest)
    c = sub.add_parser("cycle")
    c.add_argument("--state", required=True, help="folder holding stats/pending/recent JSON")
    c.add_argument("--out", required=True)
    c.set_defaults(fn=cmd_cycle)
    args = p.parse_args(argv)
    args.fn(args)


if __name__ == "__main__":
    main()
