import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import signal_lab as L


class TestCore(unittest.TestCase):
    def test_outcome(self):
        self.assertEqual(L.outcome("up", 1.0, 1.1), "win")
        self.assertEqual(L.outcome("up", 1.0, 0.9), "loss")
        self.assertEqual(L.outcome("down", 1.0, 0.9), "win")
        self.assertEqual(L.outcome("down", 1.0, 1.0), "tie")

    def test_betainc_matches_known_values(self):
        self.assertAlmostEqual(L.betainc(1, 1, 0.3), 0.3, places=9)          # uniform
        self.assertAlmostEqual(L.betainc(2, 3, 0.4), 0.5248, places=4)       # textbook value
        self.assertAlmostEqual(L.betainc(50, 50, 0.5), 0.5, places=6)

    def test_coin_flip_record_never_qualifies(self):
        st = {**L.blank_stat("rsi_rev", 5, "currencies"), "bt_w": 5000, "bt_l": 5000}
        sc = L.score(st)
        self.assertFalse(sc["qualified"])
        self.assertLess(sc["p_edge"], 0.15)

    def test_strong_live_record_qualifies(self):
        st = {**L.blank_stat("rsi_rev", 5, "currencies"), "live_w": 90, "live_l": 50}
        self.assertTrue(L.score(st)["qualified"])

    def test_entry_time_waits_for_a_bar_after_the_signal(self):
        self.assertEqual(L.entry_time_for(1000, 60), 1080)     # 1000+60 -> next minute close 1080
        self.assertEqual(L.entry_time_for(1435, 300), 1500)    # 5-minute bars

    def test_settle_measures_from_entry_bar_to_expiry_bar(self):
        bars = [(t, 1.0 + (t - 1000) / 6000) for t in range(1000, 4000, 60)]
        s = {"pair": "X", "src": "yahoo", "bar": 60, "entry_time": 1120, "expiry": 5, "dir": "up",
             "qualified": False}
        still, done = L.settle([s], {"X": {"yahoo": bars}}, now=4000)
        self.assertEqual(still, [])
        self.assertEqual(done[0]["status"], "win")
        self.assertEqual(done[0]["entry"], dict(bars)[1120 - 60])
        self.assertEqual(done[0]["exit"], dict(bars)[1120 + 300 - 60])

    def test_settle_waits_until_due(self):
        bars = [(t, 1.0) for t in range(1000, 1300, 60)]
        s = {"pair": "X", "src": "yahoo", "bar": 60, "entry_time": 1120, "expiry": 15, "dir": "up",
             "qualified": False}
        still, done = L.settle([s], {"X": {"yahoo": bars}}, now=1300)
        self.assertEqual((len(still), len(done)), (1, 0))

    def test_settle_voids_a_gap(self):
        bars = [(t, 1.0) for t in range(1000, 4000, 60) if t != 1360]
        s = {"pair": "X", "src": "yahoo", "bar": 60, "entry_time": 1120, "expiry": 5, "dir": "up",
             "qualified": False}
        self.assertEqual(L.settle([s], {"X": {"yahoo": bars}}, now=4000)[1][0]["status"], "void")

    def test_pick_source_prefers_fresh_yahoo_then_olymp(self):
        now = 10_000
        fresh_y = [(t, 1.0) for t in range(now - 3600, now - 60 + 1, 60)]
        late_y = [(t, 1.0) for t in range(now - 7200, now - 1200, 60)]
        olymp = [(t, 2.0) for t in range(now - 3600, now - 300 + 1, 300)]
        self.assertEqual(L.pick_source({}, {"yahoo": fresh_y, "olymp": olymp, "olymp_bar": 300}, now)[0], "yahoo")
        self.assertEqual(L.pick_source({}, {"yahoo": late_y, "olymp": olymp, "olymp_bar": 300}, now)[0], "olymp")

    def test_names_and_symbols(self):
        self.assertEqual(L.group_of(["otc", "crypto"]), "otc")
        self.assertEqual(L.group_of(["index", "composite"]), "composites")
        self.assertEqual(L.yahoo_symbol("EURUSD", "currencies"), "EURUSD=X")
        self.assertEqual(L.yahoo_symbol("FDAX", "indices"), "^GDAXI")
        self.assertIsNone(L.yahoo_symbol("ASIA_X", "composites"))


if __name__ == "__main__":
    unittest.main()
