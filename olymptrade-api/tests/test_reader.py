"""Tests for olymp_reader against a local mock server (no network, no real account).

The mock follows the framing taken from the site's bundle. It cannot prove that the
real server accepts the unverified payload defaults; it checks the client's own logic.

Run:  python -m unittest discover -s tests -v   (from the olymptrade-api folder)
"""
import asyncio
import csv
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

import websockets

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import olymp_reader as o  # noqa: E402

GOOD_TOKEN = "test-token-123"


class MockServer:
    def __init__(self):
        self.received = []
        self.headers = None
        self.path = None

    async def handler(self, ws):
        self.headers = ws.request.headers
        self.path = ws.request.path
        if f"access_token={GOOD_TOKEN}" not in (self.headers.get("Cookie") or ""):
            await ws.close(1008, "invalid_token")
            return
        try:
            async for frame in ws:
                for m in json.loads(frame):
                    self.received.append(m)
                    await self.reply(ws, m)
        except websockets.ConnectionClosed:
            pass  # the client closes with 4999, like the web app

    async def reply(self, ws, m):
        e, uuid = m["e"], m.get("uuid")
        if e == 14:
            await ws.send(json.dumps([{"t": 3, "e": 14, "uuid": uuid, "d": [{"time": 1764259200.5}]}]))
        elif e == 12:
            pair = m["d"][0]["pair"]
            await ws.send(json.dumps([{"t": 3, "e": 12, "uuid": uuid, "d": [True]}]))
            for i in range(3):
                await ws.send(json.dumps([{"e": 1, "d": [{"p": pair, "q": 1.1 + i / 1000, "t": 1764259200 + i}]}]))
        elif e == 10:
            await ws.send(json.dumps([{"t": 3, "e": 10, "uuid": uuid, "d": [
                {"p": "EURUSD", "t": 1764259140, "open": 1.1, "high": 1.2, "low": 1.0, "close": 1.15},
                {"p": "EURUSD", "t": 1764259200, "open": 1.15, "high": 1.25, "low": 1.1, "close": 1.2},
            ]}]))


class Base(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.mock = MockServer()
        self.server = await websockets.serve(self.mock.handler, "127.0.0.1", 0)
        port = self.server.sockets[0].getsockname()[1]
        self.url = f"ws://127.0.0.1:{port}/otp"
        self.tmp = tempfile.TemporaryDirectory()

    async def asyncTearDown(self):
        self.server.close()
        await self.server.wait_closed()
        self.tmp.cleanup()


class TestFraming(unittest.TestCase):
    def test_encode_merges_subscriptions_last(self):
        raw = json.loads(o.encode([
            {"event": 98, "data": [2]},
            {"event": 12, "type": 2, "uuid": "abc123", "data": {"pair": "X"}},
            {"event": 98, "data": [74]},
        ]))
        self.assertEqual(raw, [
            {"t": 2, "e": 12, "uuid": "abc123", "d": [{"pair": "X"}]},
            {"t": 2, "e": 98, "d": [2, 74]},
        ])

    def test_decode_defaults_and_errors(self):
        msgs = o.decode('[{"e":1,"d":[{"q":1}]},{"t":3,"e":10,"uuid":"u1","err":[{"mess":"bad","code":5}]}]')
        self.assertEqual(msgs[0]["type"], o.T_PUSH)
        self.assertEqual(msgs[1]["uuid"], "u1")
        self.assertEqual(msgs[1]["error"], [{"message": "bad", "code": 5}])
        self.assertEqual(o.decode("not json"), [])

    def test_cid_params(self):
        from datetime import datetime
        p = o.cid_params(datetime(2026, 11, 27))
        self.assertEqual(p["cid_app"], "web@OlympTrade@2026.4.3647918@3647918")

    def test_reconnect_delay_bounds(self):
        for attempt in range(1, 10):
            base = min(attempt, 5)
            self.assertTrue(0.8 * base - 0.001 <= o.reconnect_delay(attempt) <= 1.2 * base + 0.001)


class TestClient(Base):
    async def test_sends_cookie_origin_and_cid(self):
        async with o.OlympReader(GOOD_TOKEN, url=self.url) as r:
            reply = await r.server_time()
        self.assertEqual(reply["data"], [{"time": 1764259200.5}])
        self.assertEqual(self.mock.headers["Origin"], "https://olymptrade.com")
        self.assertIn("cid_app=web%40OlympTrade%40", self.mock.path)

    async def test_refuses_trading_events(self):
        async with o.OlympReader(GOOD_TOKEN, url=self.url) as r:
            for ev in (23, 27, 28, 29, 40, 4023):
                with self.assertRaises(o.TradingEventRefused):
                    await r.request(ev, {"amount": 1})
        self.assertEqual(self.mock.received, [])

    async def test_bad_token_is_reported(self):
        args = o.build_parser().parse_args(["--url", self.url, "listen", "--duration", "2"])
        os.environ["OLYMP_ACCESS_TOKEN"] = "wrong"
        try:
            with self.assertRaises(o.TokenRejected):
                await o.cmd_listen(args)
        finally:
            del os.environ["OLYMP_ACCESS_TOKEN"]

    async def test_stream_writes_csv_and_raw_log(self):
        out = Path(self.tmp.name) / "ticks.csv"
        raw = Path(self.tmp.name) / "raw.jsonl"
        args = o.build_parser().parse_args([
            "--url", self.url, "--raw", str(raw),
            "stream", "--pair", "EURUSD", "--csv", str(out), "--duration", "1",
        ])
        os.environ["OLYMP_ACCESS_TOKEN"] = GOOD_TOKEN
        try:
            await o.cmd_stream(args)
        finally:
            del os.environ["OLYMP_ACCESS_TOKEN"]
        with out.open() as f:
            rows = list(csv.DictReader(f))
        self.assertEqual([r["price"] for r in rows], ["1.1", "1.101", "1.102"])
        self.assertEqual(rows[0]["pair"], "EURUSD")
        self.assertTrue(rows[0]["time_utc"].startswith("2025-11-27T16:00:00"))
        sent = [m["e"] for m in self.mock.received]
        self.assertIn(98, sent)
        self.assertIn(12, sent)
        self.assertIn('"dir": "out"', raw.read_text())

    async def test_history_to_csv(self):
        out = Path(self.tmp.name) / "candles.csv"
        args = o.build_parser().parse_args([
            "--url", self.url, "history", "--pair", "EURUSD", "--to", "1764259200", "--csv", str(out),
        ])
        os.environ["OLYMP_ACCESS_TOKEN"] = GOOD_TOKEN
        try:
            await o.cmd_history(args)
        finally:
            del os.environ["OLYMP_ACCESS_TOKEN"]
        req = [m for m in self.mock.received if m["e"] == 10][0]
        self.assertEqual(req["d"], [{"pair": "EURUSD", "size": 60, "to": 1764259200, "solid": True}])
        with out.open() as f:
            rows = list(csv.DictReader(f))
        self.assertEqual([r["close"] for r in rows], ["1.15", "1.2"])


if __name__ == "__main__":
    unittest.main()
