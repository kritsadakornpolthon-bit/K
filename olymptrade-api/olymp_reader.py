#!/usr/bin/env python3
"""Read-only market-data reader for the Olymptrade WebSocket (wss://ws.olymptrade.com/otp).

The wire format, event numbers and connection parameters come from the site's public
JavaScript bundle (see PROTOCOL.md). The payload field names for the market-data
requests are NOT confirmed yet: run `listen` / `stream --raw` once with your own
token and check the frames in the raw log.

Read-only by design: the client only sends the event numbers in ALLOWED_OUT
(subscriptions, chart ticks, candle history, server time). Events that open,
change or close trades are refused.

Token: the `access_token` cookie of a logged-in browser session (Demo account
recommended). Put it in a local .env file as OLYMP_ACCESS_TOKEN=... and never
share it.
"""
from __future__ import annotations

import argparse
import asyncio
import csv
import json
import os
import random
import secrets
import sys
import time
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Awaitable, Callable

import websockets

WS_URL = "wss://ws.olymptrade.com/otp"
ORIGIN = "https://olymptrade.com"
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
)

# Message types (bundle module 692520)
T_PUSH, T_REQUEST, T_RESPONSE = 1, 2, 3
# Generic subscribe / unsubscribe to push events (bundle module 164816)
EV_SUBSCRIBE, EV_UNSUBSCRIBE = 98, 99

# Fixed Time Trade ("ftt") market-data events (bundle module 359035)
FTT = {
    "tick": 1,                    # push   fttTickChanged
    "candle": 2,                  # push   fttCandleChange (needs subscribe 98)
    "candles_subscribe": 8,       # request
    "candles_unsubscribe": 9,     # request
    "candles_history": 10,        # request
    "server_time": 11,            # push   fttServerTimeChange
    "chart_tick_subscribe": 12,   # request
    "chart_tick_unsubscribe": 13, # request
    "server_time_get": 14,        # request
    "pair_winperc": 72,           # push
    "pair_sentiment": 73,         # push
    "instrument_change": 74,      # push   (needs subscribe 98)
    "instrument_disable": 76,     # push
}

# Events this tool is allowed to send. Everything else (deal opening 23, cancel 27,
# extend 28, flip 29, orders 40/41, boosts 45, db deal opening 4023, ...) is refused.
ALLOWED_OUT = {
    EV_SUBSCRIBE, EV_UNSUBSCRIBE,
    8, 9, 10, 12, 13, 14,                      # ftt market data
    4008, 4009, 4010, 4012, 4013, 4014,        # "db" market data
}

# Close codes (bundle module 511245)
CLOSE_USER_LOGOUT = 1008      # reason "invalid_token" / "expired_token"
CLOSE_SERVICE_RESTART = 1012
CLOSE_BY_USER = 4999

REQUEST_TIMEOUT = 60.0        # same as the web client
NANOID_ALPHABET = "useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict"


class TradingEventRefused(ValueError):
    pass


class TokenRejected(RuntimeError):
    pass


def nanoid(size: int = 6) -> str:
    return "".join(secrets.choice(NANOID_ALPHABET) for _ in range(size))


def cid_params(now: datetime | None = None) -> dict[str, str]:
    """Client-identification query parameters, built like bundle module 188124."""
    now = now or datetime.now()
    build = "3647918"
    version = f"{now.year}.{(now.month - 1) // 3 + 1}.{build}"
    return {
        "cid_ver": "1",
        "cid_app": f"web@OlympTrade@{version}@{build}",
        "cid_device": "@@desktop",
        "cid_os": "windows@10",
    }


def encode(messages: list[dict[str, Any]]) -> str:
    """Encode outgoing messages like bundle module 225245 (toRaw).

    Events 98 and 99 are merged into one message each, placed last.
    """
    out: list[dict[str, Any]] = []
    sub = {"t": T_REQUEST, "e": EV_SUBSCRIBE, "d": []}
    unsub = {"t": T_REQUEST, "e": EV_UNSUBSCRIBE, "d": []}
    for m in messages:
        ev = m["event"]
        if ev == EV_SUBSCRIBE:
            sub["d"] += list(m["data"])
        elif ev == EV_UNSUBSCRIBE:
            unsub["d"] += list(m["data"])
        else:
            raw: dict[str, Any] = {"t": m.get("type", T_REQUEST), "e": ev}
            if m.get("uuid"):
                raw["uuid"] = m["uuid"]
            data = m.get("data")
            if data is not None:
                raw["d"] = data if isinstance(data, list) else [data]
            out.append(raw)
    if sub["d"]:
        out.append(sub)
    if unsub["d"]:
        out.append(unsub)
    return json.dumps(out, separators=(",", ":"))


def decode(text: str | bytes) -> list[dict[str, Any]]:
    """Decode an incoming frame like bundle module 225245 (fromRaw)."""
    if isinstance(text, bytes):
        text = text.decode("utf-8", "replace")
    try:
        arr = json.loads(text)
    except json.JSONDecodeError:
        return []
    if not isinstance(arr, list):
        return []
    msgs = []
    for raw in arr:
        if not isinstance(raw, dict):
            continue
        msg = {"type": raw.get("t") or T_PUSH, "event": raw.get("e"), "data": raw.get("d")}
        for k_raw, k in (("ts", "timestamp"), ("uuid", "uuid")):
            if raw.get(k_raw):
                msg[k] = raw[k_raw]
        if raw.get("err"):
            msg["error"] = [{"message": e.get("mess"), "code": e.get("code")} for e in raw["err"]]
        msgs.append(msg)
    return msgs


def reconnect_delay(attempt: int) -> float:
    """Same backoff as the web client: min(attempt s, 5 s) with +/-20% jitter."""
    base = min(1000 * attempt, 5000)
    jitter = int(0.2 * base)
    return (base + random.randint(-jitter, jitter)) / 1000


def load_token(env_file: str = ".env") -> str:
    token = os.environ.get("OLYMP_ACCESS_TOKEN", "").strip()
    path = Path(env_file)
    if not token and path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            key, _, value = line.partition("=")
            if key.strip() == "OLYMP_ACCESS_TOKEN":
                token = value.strip().strip('"').strip("'")
    if not token:
        sys.exit("Missing token: set OLYMP_ACCESS_TOKEN in the environment or in .env (see .env.example).")
    return token


Handler = Callable[[dict[str, Any]], Awaitable[None] | None]


class OlympReader:
    def __init__(self, access_token: str, url: str = WS_URL, origin: str = ORIGIN,
                 raw_log: str | None = None):
        self.access_token = access_token
        self.url = url
        self.origin = origin
        self.raw_log = open(raw_log, "a", encoding="utf-8") if raw_log else None
        self.ws: Any = None
        self._pending: dict[str, asyncio.Future] = {}
        self._handlers: dict[int, list[Handler]] = {}
        self._any_handlers: list[Handler] = []
        self._reader_task: asyncio.Task | None = None
        self.closed = asyncio.Event()
        self.close_code: int | None = None
        self.close_reason: str = ""

    # ---- connection -------------------------------------------------------
    def full_url(self) -> str:
        return f"{self.url}?{urllib.parse.urlencode(cid_params())}"

    async def connect(self) -> None:
        headers = {
            "Cookie": f"access_token={self.access_token}",
            "User-Agent": USER_AGENT,
        }
        self.closed.clear()
        self.ws = await websockets.connect(
            self.full_url(), origin=self.origin, additional_headers=headers,
            open_timeout=15, max_size=2**24,
        )
        self._reader_task = asyncio.create_task(self._read_loop())

    async def close(self) -> None:
        if self.ws is not None:
            await self.ws.close(code=CLOSE_BY_USER)
        if self._reader_task:
            await asyncio.gather(self._reader_task, return_exceptions=True)
        if self.raw_log:
            self.raw_log.close()
            self.raw_log = None

    async def __aenter__(self) -> "OlympReader":
        await self.connect()
        return self

    async def __aexit__(self, *exc: Any) -> None:
        await self.close()

    async def _read_loop(self) -> None:
        try:
            async for frame in self.ws:
                self._log("in", frame)
                for msg in decode(frame):
                    await self._dispatch(msg)
        except websockets.ConnectionClosed:
            pass
        finally:
            self.close_code = self.ws.close_code
            self.close_reason = self.ws.close_reason or ""
            for fut in self._pending.values():
                if not fut.done():
                    fut.set_exception(ConnectionError(
                        f"connection closed ({self.close_code} {self.close_reason})"))
            self._pending.clear()
            self.closed.set()

    async def _dispatch(self, msg: dict[str, Any]) -> None:
        uuid = msg.get("uuid")
        if uuid and uuid in self._pending:
            fut = self._pending.pop(uuid)
            if not fut.done():
                fut.set_result(msg)
            return
        for h in self._handlers.get(msg["event"], []) + self._any_handlers:
            res = h(msg)
            if asyncio.iscoroutine(res):
                await res

    def _log(self, direction: str, frame: str | bytes) -> None:
        if self.raw_log:
            if isinstance(frame, bytes):
                frame = frame.decode("utf-8", "replace")
            self.raw_log.write(json.dumps({"ts": time.time(), "dir": direction, "frame": frame},
                                          ensure_ascii=False) + "\n")

    # ---- sending ----------------------------------------------------------
    async def _send(self, messages: list[dict[str, Any]]) -> None:
        for m in messages:
            if m["event"] not in ALLOWED_OUT:
                raise TradingEventRefused(
                    f"event {m['event']} is not a read-only market-data event; refused")
        frame = encode(messages)
        self._log("out", frame)
        await self.ws.send(frame)

    def on(self, event: int | None, handler: Handler) -> None:
        """Register a handler for one push event number, or for every message (event=None)."""
        if event is None:
            self._any_handlers.append(handler)
        else:
            self._handlers.setdefault(event, []).append(handler)

    async def subscribe(self, *events: int) -> None:
        await self._send([{"event": EV_SUBSCRIBE, "type": T_REQUEST, "data": list(events)}])

    async def unsubscribe(self, *events: int) -> None:
        await self._send([{"event": EV_UNSUBSCRIBE, "type": T_REQUEST, "data": list(events)}])

    async def request(self, event: int, data: Any = None, timeout: float = REQUEST_TIMEOUT) -> dict:
        """Send a request (t=2) and wait for the reply with the same uuid."""
        uuid = nanoid(6)
        fut: asyncio.Future = asyncio.get_running_loop().create_future()
        self._pending[uuid] = fut
        try:
            await self._send([{"event": event, "type": T_REQUEST, "uuid": uuid, "data": data}])
            return await asyncio.wait_for(fut, timeout)
        finally:
            self._pending.pop(uuid, None)

    # ---- ftt helpers (payload shapes UNVERIFIED, see PROTOCOL.md) ---------
    async def server_time(self) -> dict:
        return await self.request(FTT["server_time_get"])

    async def chart_tick_subscribe(self, payload: Any) -> dict:
        return await self.request(FTT["chart_tick_subscribe"], payload)

    async def candles_history(self, payload: Any) -> dict:
        return await self.request(FTT["candles_history"], payload)


# ---- tick / candle parsing ------------------------------------------------
def _first(d: dict, *keys: str) -> Any:
    for k in keys:
        if k in d and d[k] is not None:
            return d[k]
    return None


def parse_items(msg: dict[str, Any]) -> list[dict[str, Any]]:
    """Best-effort flattening of tick/candle payloads into rows.

    The exact field names are not confirmed; unknown shapes are kept in `raw`.
    """
    data = msg.get("data")
    items = data if isinstance(data, list) else [data]
    rows = []
    for it in items:
        if not isinstance(it, dict):
            rows.append({"event": msg["event"], "raw": json.dumps(it)})
            continue
        ts = _first(it, "t", "ts", "time", "timestamp")
        rows.append({
            "event": msg["event"],
            "pair": _first(it, "p", "pair", "asset", "symbol"),
            "time": ts,
            "time_utc": (datetime.fromtimestamp(float(ts), tz=timezone.utc).isoformat()
                         if isinstance(ts, (int, float)) else ""),
            "price": _first(it, "q", "price", "value", "close", "c"),
            "open": _first(it, "open", "o"),
            "high": _first(it, "high", "h"),
            "low": _first(it, "low", "l"),
            "close": _first(it, "close", "c"),
            "raw": json.dumps(it, ensure_ascii=False, separators=(",", ":")),
        })
    return rows


CSV_FIELDS = ["event", "pair", "time", "time_utc", "price", "open", "high", "low", "close", "raw"]


class CsvSink:
    def __init__(self, path: str):
        new = not Path(path).exists()
        self.f = open(path, "a", newline="", encoding="utf-8")
        self.w = csv.DictWriter(self.f, fieldnames=CSV_FIELDS, extrasaction="ignore")
        if new:
            self.w.writeheader()
        self.count = 0

    def write(self, msg: dict[str, Any]) -> None:
        for row in parse_items(msg):
            self.w.writerow(row)
            self.count += 1
        self.f.flush()

    def close(self) -> None:
        self.f.close()


# ---- CLI ------------------------------------------------------------------
def fill(template: str, **values: Any) -> Any:
    """Parse a JSON payload template, replacing {pair}, {size}, {to} placeholders."""
    text = template
    for k, v in values.items():
        text = text.replace("{" + k + "}", json.dumps(v)[1:-1] if isinstance(v, str) else json.dumps(v))
    return json.loads(text)


def explain_close(reader: OlympReader) -> str:
    code, reason = reader.close_code, reader.close_reason
    if code == CLOSE_USER_LOGOUT and reason in ("invalid_token", "expired_token"):
        return (f"Server closed the connection: {reason}. Log in again in your browser and copy a fresh "
                "access_token into .env.")
    if code == CLOSE_SERVICE_RESTART:
        return "Server restarting (1012); reconnecting."
    return f"Connection closed (code={code} reason={reason!r})."


async def run_with_reconnect(args: argparse.Namespace, session: Callable[[OlympReader], Awaitable[None]]) -> None:
    token = load_token(args.env)
    deadline = time.monotonic() + args.duration if args.duration else None
    attempt = 0
    while True:
        reader = OlympReader(token, url=args.url, raw_log=args.raw)
        try:
            await reader.connect()
            attempt = 0
            print(f"connected to {args.url}", file=sys.stderr)
            await session(reader)
            remaining = (deadline - time.monotonic()) if deadline else None
            if remaining is None or remaining > 0:
                try:
                    await asyncio.wait_for(reader.closed.wait(), remaining)
                except asyncio.TimeoutError:
                    await reader.close()
                    return
        except (OSError, asyncio.TimeoutError, websockets.InvalidStatus, websockets.InvalidHandshake) as e:
            # OSError covers ConnectionError raised for requests cut off by a close
            print(f"connection problem: {e}", file=sys.stderr)
        finally:
            if not reader.closed.is_set():
                await reader.close()
        if reader.close_code is not None:
            print(explain_close(reader), file=sys.stderr)
            if reader.close_code == CLOSE_USER_LOGOUT:
                raise TokenRejected(reader.close_reason)
        if deadline and time.monotonic() >= deadline:
            return
        attempt += 1
        if args.max_retries is not None and attempt > args.max_retries:
            return
        delay = reconnect_delay(attempt)
        print(f"reconnecting in {delay:.1f}s (attempt {attempt})", file=sys.stderr)
        await asyncio.sleep(delay)


async def cmd_listen(args: argparse.Namespace) -> None:
    async def session(r: OlympReader) -> None:
        r.on(None, lambda m: print(json.dumps(m, ensure_ascii=False)[:500]))
        if args.events:
            await r.subscribe(*args.events)
    await run_with_reconnect(args, session)


async def cmd_stream(args: argparse.Namespace) -> None:
    sink = CsvSink(args.csv)
    payload = fill(args.tick_payload, pair=args.pair, size=args.size)

    async def session(r: OlympReader) -> None:
        def on_market(m: dict) -> None:
            sink.write(m)
            if args.verbose:
                print(json.dumps(m, ensure_ascii=False)[:300])
        r.on(FTT["tick"], on_market)
        r.on(FTT["candle"], on_market)
        await r.subscribe(FTT["candle"], FTT["instrument_change"])
        reply = await r.chart_tick_subscribe(payload)
        if reply.get("error"):
            print(f"chart_tick_subscribe error: {reply['error']} - check --tick-payload", file=sys.stderr)
        else:
            print(f"subscribed to {args.pair}; writing {args.csv}", file=sys.stderr)

    try:
        await run_with_reconnect(args, session)
    finally:
        print(f"{sink.count} rows written to {args.csv}", file=sys.stderr)
        sink.close()


async def cmd_history(args: argparse.Namespace) -> None:
    payload = fill(args.payload, pair=args.pair, size=args.size, to=args.to or int(time.time()))
    token = load_token(args.env)
    async with OlympReader(token, url=args.url, raw_log=args.raw) as r:
        reply = await r.candles_history(payload)
    if reply.get("error"):
        sys.exit(f"error: {reply['error']} - check --payload")
    rows = parse_items(reply)
    if args.csv:
        sink = CsvSink(args.csv)
        sink.write(reply)
        sink.close()
        print(f"{len(rows)} rows written to {args.csv}", file=sys.stderr)
    else:
        print(json.dumps(reply, ensure_ascii=False, indent=1))


async def cmd_request(args: argparse.Namespace) -> None:
    if args.event not in ALLOWED_OUT:
        raise TradingEventRefused(f"event {args.event} is not a read-only market-data event; refused")
    token = load_token(args.env)
    data = json.loads(args.data) if args.data else None
    async with OlympReader(token, url=args.url, raw_log=args.raw) as r:
        reply = await r.request(args.event, data)
    print(json.dumps(reply, ensure_ascii=False, indent=1))


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Read-only Olymptrade market-data reader")
    p.add_argument("--env", default=".env", help="file holding OLYMP_ACCESS_TOKEN (default .env)")
    p.add_argument("--url", default=WS_URL, help=argparse.SUPPRESS)
    p.add_argument("--raw", help="append every frame in/out to this JSONL file")
    sub = p.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("listen", help="print every incoming message (protocol discovery)")
    s.add_argument("--events", type=int, nargs="*", default=[], help="push events to subscribe (98), e.g. 2 74")
    s.add_argument("--duration", type=float, default=60, help="seconds (0 = forever)")
    s.add_argument("--max-retries", type=int, default=3)
    s.set_defaults(fn=cmd_listen)

    s = sub.add_parser("stream", help="stream ticks/candles for one pair into CSV")
    s.add_argument("--pair", required=True, help='asset id as the platform names it, e.g. "EURUSD"')
    s.add_argument("--size", type=int, default=60, help="candle size in seconds")
    s.add_argument("--csv", default="ticks.csv")
    s.add_argument("--tick-payload", default='{"pair":"{pair}","size":{size}}',
                   help="JSON for event 12 (unverified default)")
    s.add_argument("--duration", type=float, default=0, help="seconds (0 = until Ctrl+C)")
    s.add_argument("--max-retries", type=int, default=None)
    s.add_argument("-v", "--verbose", action="store_true")
    s.set_defaults(fn=cmd_stream)

    s = sub.add_parser("history", help="request candle history (event 10)")
    s.add_argument("--pair", required=True)
    s.add_argument("--size", type=int, default=60)
    s.add_argument("--to", type=int, help="unix time of the last candle (default now)")
    s.add_argument("--payload", default='{"pair":"{pair}","size":{size},"to":{to},"solid":true}',
                   help="JSON for event 10 (unverified default)")
    s.add_argument("--csv")
    s.set_defaults(fn=cmd_history)

    s = sub.add_parser("request", help="send one read-only request, e.g. --event 14 (server time)")
    s.add_argument("--event", type=int, required=True)
    s.add_argument("--data", help="JSON payload")
    s.set_defaults(fn=cmd_request)
    return p


def main(argv: list[str] | None = None) -> None:
    args = build_parser().parse_args(argv)
    try:
        asyncio.run(args.fn(args))
    except KeyboardInterrupt:
        pass
    except TokenRejected:
        sys.exit(1)
    except TradingEventRefused as e:
        sys.exit(str(e))
    except (OSError, asyncio.TimeoutError, websockets.InvalidStatus, websockets.InvalidHandshake) as e:
        sys.exit(f"connection problem: {e}")


if __name__ == "__main__":
    main()
