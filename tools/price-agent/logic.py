"""Pure logica van de prijs-agent (zonder MT5), zodat het te testen is.

- DXY uit de 6 componenten (ICE-formule), ook als candle.
- Alerts controleren: kruisen (tick) en close voorbij een level (gesloten candle).
"""

DXY_CONST = 50.14348112
# component -> exponent (negatief = DXY stijgt als het paar daalt)
DXY_WEIGHTS = {
    "EURUSD": -0.576,
    "USDJPY": 0.136,
    "GBPUSD": -0.119,
    "USDCAD": 0.091,
    "USDSEK": 0.042,
    "USDCHF": 0.036,
}
DXY_PARTS = tuple(DXY_WEIGHTS)


def dxy(prices):
    """DXY uit een dict {component: prijs}. None als er een component ontbreekt."""
    v = DXY_CONST
    for sym, w in DXY_WEIGHTS.items():
        p = prices.get(sym)
        if not p or p <= 0:
            return None
        v *= p ** w
    return v


def dxy_candle(parts):
    """DXY-candle uit component-candles van dezelfde tijd en timeframe.

    parts: {component: (o, h, l, c)}. Open en close zijn exact; high/low nemen per component
    het uiterste dat DXY omhoog/omlaag duwt (iets ruimer dan echt, nooit krapper).
    """
    if any(s not in parts for s in DXY_PARTS):
        return None
    o = dxy({s: parts[s][0] for s in DXY_PARTS})
    c = dxy({s: parts[s][3] for s in DXY_PARTS})
    hi = dxy({s: (parts[s][1] if w > 0 else parts[s][2]) for s, w in DXY_WEIGHTS.items()})
    lo = dxy({s: (parts[s][2] if w > 0 else parts[s][1]) for s, w in DXY_WEIGHTS.items()})
    if None in (o, c, hi, lo):
        return None
    return (o, max(hi, o, c), min(lo, o, c), c)


def crossed(alert, prev, cur):
    """Kruist de prijs het level tussen twee ticks? Richting above = van onder naar erboven."""
    if prev is None or cur is None:
        return False
    lvl = alert["level"]
    up = prev < lvl <= cur
    down = prev > lvl >= cur
    d = alert.get("direction")
    if d == "above":
        return up
    if d == "below":
        return down
    return up or down


def closed_beyond(alert, close):
    """Sluit een candle voorbij het level?"""
    if close is None:
        return False
    if alert.get("direction") == "above":
        return close > alert["level"]
    if alert.get("direction") == "below":
        return close < alert["level"]
    return False


def check_alerts(alerts, prev_prices, prices, closed, now, done):
    """Welke alerts vuren nu?

    alerts: lijst uit trading_tick ({id, symbol, kind, level, direction, tf, created})
    prev_prices / prices: {symbool: bid}
    closed: lijst van net gesloten candles (symbool, tf, opentijd_utc_s, eindtijd_utc_s, close)
    done: set met al gevuurde ids (nog niet bevestigd door de server)
    -> lijst van (alert, prijs, tijd_s)
    """
    out = []
    for a in alerts:
        if a["id"] in done:
            continue
        s = a["symbol"]
        if a["kind"] == "cross":
            if crossed(a, prev_prices.get(s), prices.get(s)):
                out.append((a, prices[s], now))
        elif a["kind"] == "close_beyond":
            for sym, tf, _t_open, t_end, close in closed:
                # alleen candles die na het aanmaken van de alert sloten
                if sym == s and tf == a.get("tf") and t_end > a.get("created", 0) and closed_beyond(a, close):
                    out.append((a, close, t_end))
                    break
    return out


def server_offset(tick_time_s, now_utc_s, fallback=None):
    """Tijdzoneverschil van de broker (MT5-tijden zijn servertijd) in seconden, afgerond op hele uren.

    Alleen betrouwbaar met een verse tick (markt open); anders de terugval.
    Forex-brokers draaien op hele uren (meestal UTC+2/+3); verder dan ±5 uur = geen verse tick.
    """
    diff = tick_time_s - now_utc_s
    off = int(round(diff / 3600.0)) * 3600
    if abs(off) > 5 * 3600 or abs(diff - off) > 600:
        return fallback
    return off


TF_SECONDS = {"M15": 900, "M30": 1800, "H1": 3600, "H4": 14400, "D": 86400, "W": 604800}


def round_price(sym, v):
    if v is None:
        return None
    if sym == "DXY":
        return round(v, 3)
    if "JPY" in sym:
        return round(v, 3)
    if sym in ("XAUUSD", "NAS100"):
        return round(v, 2)
    return round(v, 5)
