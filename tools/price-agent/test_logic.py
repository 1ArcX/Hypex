"""Tests zonder MT5: python -m unittest test_logic"""
import os
import re
import unittest

from logic import check_alerts, closed_beyond, crossed, dxy, dxy_candle, round_price, server_offset

# Koersen van ~13 nov 2025 (ruwe controle: DXY lag toen rond 99,2)
P = {"EURUSD": 1.1590, "USDJPY": 154.70, "GBPUSD": 1.3140, "USDCAD": 1.4010, "USDSEK": 9.4900, "USDCHF": 0.7960}


class Dxy(unittest.TestCase):
    def test_formula(self):
        self.assertAlmostEqual(dxy(P), 99.2, delta=0.6)

    def test_missing(self):
        self.assertIsNone(dxy({k: v for k, v in P.items() if k != "USDSEK"}))

    def test_eur_up_means_dxy_down(self):
        self.assertLess(dxy({**P, "EURUSD": 1.17}), dxy(P))

    def test_candle(self):
        parts = {s: (v, v * 1.001, v * 0.999, v * 1.0005) for s, v in P.items()}
        o, h, l, c = dxy_candle(parts)
        self.assertAlmostEqual(o, dxy(P))
        self.assertTrue(h >= max(o, c) and l <= min(o, c))


class Alerts(unittest.TestCase):
    A = {"id": "a", "symbol": "DXY", "kind": "cross", "level": 103.538, "direction": None}

    def test_cross_both(self):
        self.assertTrue(crossed(self.A, 103.50, 103.54))
        self.assertTrue(crossed(self.A, 103.56, 103.53))
        self.assertFalse(crossed(self.A, 103.40, 103.50))

    def test_cross_direction(self):
        up = {**self.A, "direction": "above"}
        self.assertTrue(crossed(up, 103.50, 103.538))
        self.assertFalse(crossed(up, 103.56, 103.53))

    def test_close_beyond_once(self):
        a = {"id": "c", "symbol": "DXY", "kind": "close_beyond", "level": 103.538, "direction": "above", "tf": "M15", "created": 1000}
        closed = [("DXY", "M15", 1100, 2000, 103.561)]
        fired = check_alerts([a], {}, {}, closed, 2001, set())
        self.assertEqual(len(fired), 1)
        self.assertEqual(fired[0][1], 103.561)
        # al gevuurd (wacht op de server) → niet nog een keer
        self.assertEqual(check_alerts([a], {}, {}, closed, 2002, {"c"}), [])
        # andere timeframe of candle van vóór het aanmaken telt niet
        self.assertEqual(check_alerts([a], {}, {}, [("DXY", "H1", 0, 900, 104)], 2001, set()), [])
        self.assertEqual(check_alerts([a], {}, {}, [("DXY", "M15", 0, 900, 104)], 2001, set()), [])
        self.assertFalse(closed_beyond(a, 103.538))

    def test_offset(self):
        self.assertEqual(server_offset(10_000 + 7200 + 3, 10_000), 7200)
        self.assertIsNone(server_offset(10_000 + 20 * 3600, 10_000))
        # oude tick (weekend): geen half-uur-stappen meer, en te ver weg = geen tijdzone
        self.assertIsNone(server_offset(10_000 + 7200 - 1800, 10_000))
        self.assertIsNone(server_offset(10_000 - 9 * 3600, 10_000))

    def test_round(self):
        self.assertEqual(round_price("EURUSD", 1.084234567), 1.08423)
        self.assertEqual(round_price("DXY", 103.56149), 103.561)


class Safety(unittest.TestCase):
    def test_never_trades(self):
        src = open(os.path.join(os.path.dirname(__file__), "agent.py"), encoding="utf-8").read()
        self.assertIsNone(re.search(r"mt5\.(order_|positions_|history_)|\.order_send|login\(", src))


if __name__ == "__main__":
    unittest.main()
