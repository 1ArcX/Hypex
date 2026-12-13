"""Hypex prijs-agent — leest koersen uit een MT5-DEMO-terminal en stuurt ze naar Hypex.

Wat het doet:
  * leest elke seconde de prijzen (bid/ask) van je watchlist + de DXY-componenten;
  * rekent DXY uit (ICE-formule, "DXY (berekend)");
  * stuurt prijzen en candles (M15 t/m maand) naar Hypex (Supabase-RPC trading_tick);
  * controleert je alerts (kruisen + candle-close voorbij een level) en meldt ze meteen;
    Hypex stuurt dan een pushmelding naar je telefoon.

Wat het NOOIT doet: orders plaatsen, wijzigen of sluiten, inloggen, wachtwoorden of accountnummers opslaan.
Het weigert te draaien op een echt account of een Funding Pips-account: gebruik een losse gratis demo.

Gebruik:
  python agent.py           normaal draaien (start ook vanzelf via install-task.ps1)
  python agent.py --test    testmelding naar je telefoon sturen en stoppen
  python agent.py --once    één keer prijzen lezen en tonen (controle van de symboolnamen)
"""

import json
import logging
import os
import sys
import time
import urllib.error
import urllib.request
from logging.handlers import RotatingFileHandler

from logic import (DXY_PARTS, TF_SECONDS, check_alerts, dxy, dxy_candle,
                   round_price, server_offset)

VERSION = "1.1"
HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG_PATH = os.path.join(HERE, "config.json")
STATE_PATH = os.path.join(HERE, "state.json")
LOG_PATH = os.path.join(HERE, "agent.log")

WATCH = ("DXY", "EURUSD", "GBPUSD", "EURGBP", "XAUUSD", "NAS100")
REAL_WATCH = tuple(s for s in WATCH if s != "DXY")
NEEDED = tuple(dict.fromkeys(REAL_WATCH + DXY_PARTS))  # alle symbolen die we uit MT5 lezen
FAST_TFS = ("M15", "M30", "H1", "H4")
SLOW_TFS = ("D", "W", "M")
TF_MAX = {"W": 500, "M": 200}  # meer laat MT5 decennia aan geschiedenis downloaden

log = logging.getLogger("agent")


# ── config / state ───────────────────────────────────────────────────────────
def load_config():
    if not os.path.exists(CONFIG_PATH):
        sys.exit("config.json ontbreekt: kopieer config.example.json naar config.json en vul je agent-sleutel in.")
    with open(CONFIG_PATH, encoding="utf-8") as f:
        cfg = json.load(f)
    if (not cfg.get("agent_key") or "PLAK" in cfg["agent_key"]) and "--once" not in sys.argv:
        sys.exit("Vul in config.json je agent-sleutel in (Hypex → Trading → Alerts → Prijs-agent → Sleutel maken).")
    cfg.setdefault("symbols", {})
    for s in NEEDED:
        cfg["symbols"].setdefault(s, s)
    cfg.setdefault("backfill", 2000)
    return cfg


def load_state():
    try:
        with open(STATE_PATH, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def save_state(st):
    try:
        with open(STATE_PATH, "w", encoding="utf-8") as f:
            json.dump(st, f)
    except Exception as e:
        log.warning("state opslaan mislukt: %s", e)


def setup_logging():
    log.setLevel(logging.INFO)
    fh = RotatingFileHandler(LOG_PATH, maxBytes=1_000_000, backupCount=3, encoding="utf-8")
    fh.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    log.addHandler(fh)
    if sys.stdout and sys.stdout.isatty():
        sh = logging.StreamHandler(sys.stdout)
        sh.setFormatter(logging.Formatter("%(asctime)s %(message)s", "%H:%M:%S"))
        log.addHandler(sh)


# ── Hypex (Supabase-RPC) ─────────────────────────────────────────────────────
class Hypex:
    def __init__(self, cfg):
        self.url = cfg["supabase_url"].rstrip("/") + "/rest/v1/rpc/trading_tick"
        self.headers = {
            "apikey": cfg["anon_key"],
            "Authorization": "Bearer " + cfg["anon_key"],
            "x-trade-key": cfg["agent_key"],
            "Content-Type": "application/json",
        }

    def tick(self, payload):
        req = urllib.request.Request(self.url, data=json.dumps(payload).encode("utf-8"), headers=self.headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", "replace")[:300]
            if e.code in (401, 403) or "x-trade-key" in body:
                raise PermissionError("Hypex weigert de agent-sleutel. Maak een nieuwe in Hypex en zet hem in config.json.") from e
            raise RuntimeError(f"Hypex {e.code}: {body}") from e


# ── MT5 ─────────────────────────────────────────────────────────────────────
class Feed:
    """Alleen-lezen toegang tot MT5. Gebruikt uitsluitend: initialize, account_info, symbol_select,
    symbol_info_tick, copy_rates_from_pos, terminal_info, shutdown."""

    def __init__(self, cfg, state):
        import MetaTrader5 as mt5  # pip install MetaTrader5
        self.mt5 = mt5
        self.cfg = cfg
        self.state = state
        self.map = cfg["symbols"]
        self.tf = {"M15": mt5.TIMEFRAME_M15, "M30": mt5.TIMEFRAME_M30, "H1": mt5.TIMEFRAME_H1, "H4": mt5.TIMEFRAME_H4,
                   "D": mt5.TIMEFRAME_D1, "W": mt5.TIMEFRAME_W1, "M": mt5.TIMEFRAME_MN1}
        self.offset = cfg.get("server_utc_offset_hours")
        self.offset = int(self.offset * 3600) if self.offset is not None else state.get("offset", 7200)
        self.last_tick = None  # servertijd van de laatst geziene tick (om verse ticks te herkennen)

    def connect(self):
        mt5 = self.mt5
        kw = {"path": self.cfg["mt5_path"]} if self.cfg.get("mt5_path") else {}
        if not mt5.initialize(**kw):
            raise ConnectionError(f"MT5 niet bereikbaar ({mt5.last_error()}). Is de demo-terminal open en ingelogd?")
        acc = mt5.account_info()
        if acc is None:
            raise ConnectionError("MT5 is open maar niet ingelogd op een account.")
        who = f"{acc.company or ''} {acc.server or ''}".lower()
        if "funding" in who:
            mt5.shutdown()
            raise SystemExit("Geweigerd: dit lijkt het Funding Pips-account. Gebruik een losse demo-terminal (mt5_path in config.json).")
        if acc.trade_mode != mt5.ACCOUNT_TRADE_MODE_DEMO:
            mt5.shutdown()
            raise SystemExit("Geweigerd: dit is geen demo-account. De agent draait alleen op een gratis demo.")
        missing = [s for s in NEEDED if not mt5.symbol_select(self.map[s], True)]
        time.sleep(2)  # net aangezette symbolen krijgen pas na een moment hun eerste prijs
        if missing:
            log.warning("Symbolen niet gevonden bij deze broker: %s (pas 'symbols' in config.json aan)", ", ".join(self.map[s] for s in missing))
        self.server = acc.server
        log.info("Verbonden met MT5-demo (%s)", acc.server)

    def alive(self):
        return self.mt5.terminal_info() is not None

    def ticks(self):
        out = {}
        now = time.time()
        for s in NEEDED:
            t = self.mt5.symbol_info_tick(self.map[s])
            if t is None or not t.bid:
                continue
            out[s] = (t.bid, t.ask, t.time)
        # Tijdzone van de broker bepalen uit een verse tick (MT5-tijden zijn servertijd).
        # Alleen als er echt een nieuwe tick binnenkwam: in het weekend blijft de laatste tick van
        # vrijdag staan en zou de "tijdzone" elk half uur verschuiven (candles op verkeerde tijden).
        fresh = max((v[2] for v in out.values()), default=0)
        is_new = bool(fresh) and self.last_tick is not None and fresh > self.last_tick
        if fresh:
            self.last_tick = max(fresh, self.last_tick or 0)
        off = server_offset(fresh, now, None) if is_new else None
        if off is not None and self.cfg.get("server_utc_offset_hours") is None and off != self.offset and abs(fresh - off - now) < 120:
            log.info("Tijdzone broker: UTC%+.1f", off / 3600)
            self.offset = off
            self.state["offset"] = off
            save_state(self.state)
        return out

    def rates(self, sym, tf, n):
        r = self.mt5.copy_rates_from_pos(self.map[sym], self.tf[tf], 0, n)
        if r is None or len(r) == 0:
            return []
        off = self.offset
        return [(int(x["time"]) - off, float(x["open"]), float(x["high"]), float(x["low"]), float(x["close"])) for x in r]

    def candles(self, tf, n):
        """{symbool: [(t_utc, o, h, l, c), ...]} voor de watchlist, DXY berekend uit de componenten."""
        raw = {s: self.rates(s, tf, n) for s in NEEDED}
        out = {s: raw[s] for s in REAL_WATCH if raw.get(s)}
        by_t = {}
        for s in DXY_PARTS:
            for t, o, h, l, c in raw.get(s, []):
                by_t.setdefault(t, {})[s] = (o, h, l, c)
        d = []
        for t in sorted(by_t):
            cd = dxy_candle(by_t[t])
            if cd:
                d.append((t,) + cd)
        if d:
            out["DXY"] = d
        return out

    def close(self):
        try:
            self.mt5.shutdown()
        except Exception:
            pass


def row(sym, tf, c):
    t, o, h, l, cl = c
    return {"s": sym, "tf": tf, "t": t, "o": round_price(sym, o), "h": round_price(sym, h), "l": round_price(sym, l), "c": round_price(sym, cl)}


# ── hoofdlus ────────────────────────────────────────────────────────────────
def backfill(feed, hx, n):
    rows = []
    for tf in FAST_TFS + SLOW_TFS:
        t0 = time.time()
        got = feed.candles(tf, min(n, TF_MAX.get(tf, n)))
        for sym, cs in got.items():
            rows += [row(sym, tf, c) for c in cs]
        log.info("Geschiedenis %s: %s (%.1f s)", tf, ", ".join(f"{s} {len(c)}" for s, c in got.items()), time.time() - t0)
    log.info("Geschiedenis versturen: %d candles", len(rows))
    for i in range(0, len(rows), 1000):
        hx.tick({"candles": rows[i:i + 1000], "live_candles": False})
    return len(rows)


def run(cfg, state, hx):
    feed = Feed(cfg, state)
    feed.connect()
    try:
        feed.ticks()  # eerst de tijdzone van de broker bepalen, anders kloppen de candletijden niet
        n = cfg["backfill"] if not state.get("backfilled") else 300
        backfill(feed, hx, n)
        state["backfilled"] = True
        save_state(state)
        log.info("Live: prijzen en candles gaan nu elke paar seconden naar Hypex")
        last_status = time.time()

        alerts, done = [], set()
        prev_bids, last_closed = {}, {}
        fired_q, closed_q = [], []
        last_push = last_fast = last_slow = last_forming = 0.0
        last_sent = None
        no_ticks_since = None
        backoff = 0.0
        forming = {}

        while True:
            loop_start = time.time()
            if not feed.alive():
                raise ConnectionError("MT5 is gesloten of herstart")

            ticks = feed.ticks()
            now = time.time()
            if not ticks:
                no_ticks_since = no_ticks_since or now
                if now - no_ticks_since > 120:
                    raise ConnectionError("Geen prijzen meer uit MT5")
            else:
                no_ticks_since = None

            bids = {s: v[0] for s, v in ticks.items()}
            d = dxy(bids)
            watch = {s: bids[s] for s in REAL_WATCH if s in bids}
            if d:
                watch["DXY"] = d
            asks = {s: ticks[s][1] for s in REAL_WATCH if s in ticks}
            if d:
                asks["DXY"] = dxy({s: ticks[s][1] for s in DXY_PARTS if s in ticks}) or d

            # Candles: gesloten candles detecteren (index -2) + de lopende (index -1)
            closed_now = []
            tfs = []
            if now - last_fast >= 2:
                tfs += FAST_TFS
                last_fast = now
            if now - last_slow >= 30:
                tfs += SLOW_TFS
                last_slow = now
            for tf in tfs:
                for sym, cs in feed.candles(tf, 3).items():
                    if len(cs) < 2:
                        continue
                    forming[(sym, tf)] = cs[-1]
                    c = cs[-2]
                    key = (sym, tf)
                    if last_closed.get(key) != c[0]:
                        if key in last_closed:  # niet bij de eerste keer
                            closed_q.append(row(sym, tf, c))
                            if tf in TF_SECONDS:
                                closed_now.append((sym, tf, c[0], cs[-1][0], c[4]))
                        last_closed[key] = c[0]

            for a, price, t in check_alerts(alerts, prev_bids, watch, closed_now, now, done):
                done.add(a["id"])
                fired_q.append({"id": a["id"], "price": round_price(a["symbol"], price), "t": t})
                log.info("ALERT %s %s %s %s → %s", a["symbol"], a["kind"], a.get("tf") or "", a["level"], price)
            prev_bids = watch

            prices = {}
            for s, v in watch.items():
                day = forming.get((s, "D"))
                prices[s] = {"b": round_price(s, v), "a": round_price(s, asks.get(s, v)), "t": int(now * 1000)}
                if day:
                    prices[s]["o"] = round_price(s, day[1])
            snapshot = {s: p["b"] for s, p in prices.items()}

            want_forming = now - last_forming >= 15
            due = (fired_q or closed_q or want_forming
                   or (snapshot != last_sent and now - last_push >= 2)
                   or now - last_push >= 30)
            if due and now >= backoff:
                payload = {"prices": prices}
                cands = list(closed_q)
                if want_forming:
                    cands += [row(s, tf, c) for (s, tf), c in forming.items()]
                if cands:
                    payload["candles"] = cands[:2500]
                if fired_q:
                    payload["fired"] = list(fired_q)
                if not last_push:
                    payload["info"] = {"version": VERSION, "server": feed.server, "symbols": list(watch)}
                try:
                    res = hx.tick(payload)
                    alerts = res.get("alerts") or []
                    done = set()  # de server zet gevuurde alerts uit; ze komen niet meer terug
                    fired_q.clear()
                    closed_q.clear()
                    last_sent = snapshot
                    last_push = now
                    if want_forming:
                        last_forming = now
                    backoff = 0.0
                except PermissionError:
                    raise
                except Exception as e:
                    log.warning("Versturen mislukt (%s), opnieuw over 10 s", e)
                    backoff = now + 10
                    if len(closed_q) > 2000:
                        del closed_q[:-2000]

            if now - last_status >= 3600:  # één statusregel per uur
                log.info("Draait: %s", ", ".join(f"{s} {p['b']}" for s, p in prices.items()))
                last_status = now
            time.sleep(max(0.05, 1.0 - (time.time() - loop_start)))
    finally:
        feed.close()


def main():
    setup_logging()
    cfg = load_config()
    state = load_state()
    hx = Hypex(cfg)

    if "--test" in sys.argv:
        hx.tick({"test": True})
        print("Testmelding verstuurd. Komt hij binnen op je telefoon?")
        return
    if "--once" in sys.argv:
        feed = Feed(cfg, state)
        feed.connect()
        t = feed.ticks()
        for s in NEEDED:
            print(f"{s:7} ({cfg['symbols'][s]}): {t[s][0] if s in t else 'GEEN PRIJS'}")
        print(f"DXY (berekend): {round_price('DXY', dxy({s: v[0] for s, v in t.items()})) or '—'}")
        feed.close()
        return

    log.info("Hypex prijs-agent %s gestart", VERSION)
    wait = 10
    while True:
        try:
            run(cfg, state, hx)
        except PermissionError as e:
            log.error("%s", e)
            time.sleep(300)
        except SystemExit as e:
            log.error("%s", e)
            time.sleep(300)
        except Exception as e:
            log.warning("Opnieuw verbinden over %d s: %s", wait, e)
            time.sleep(wait)
            wait = min(wait * 2, 60)
            continue
        wait = 10


if __name__ == "__main__":
    main()
