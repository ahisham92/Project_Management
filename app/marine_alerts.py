"""E-mails about MarineTwin alarms, so a critical reading at 2 a.m. reaches a person.

The alarm log itself (``marine_alarms``) is kept by ``marine.sync_alarms``: an alarm opens when a
real sensor goes past its alert or alarm limit, gets worse, and closes when the readings are back.
This module tells people about it:

- **who:** only people who asked, per asset, under the asset's Alarms tab: critical only, or
  warning and critical. Nobody is signed up by default. Each one must still be allowed to see the
  asset (``marine_access.can_see``, when that module is there).
- **what:** one e-mail per person and asset per run, listing what opened, what got worse, critical
  alarms still not acknowledged (a reminder every few hours, at most three), and what has closed.
- **when:** straight after a logger delivers readings, and on every run of
  ``python run.py marine-alarms`` (a scheduled task, every 15 minutes or hourly). Without a
  scheduler, the first page opened after a quarter of an hour sends what is waiting.
- **marked:** simulated sensors never raise an alarm. Readings from the fake logger do, and so do the
  demonstration berth's made-up inspections: their e-mails say "Test data" in the subject.

It uses the same mail server as the morning e-mail (``SMTP_HOST`` and the rest, see
``app/alerts.py``). Nothing is sent while no mail server is set up: the alarms wait, and the ones
opened within the last two days go out once one is.

    MARINE_REMIND_HOURS   hours between reminders of an unacknowledged critical alarm (4)
"""

from __future__ import annotations

import os
import sqlite3
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from typing import Any, Iterable, Mapping

from markupsafe import escape

LEVELS = [("off", "Off"), ("critical", "Critical only"), ("all", "Warning and critical")]
REMINDERS_AT_MOST = 3
CATCH_UP_HOURS = 48
TEST_DEVICES = {"fake-logger"}
RANK = {"warning": 1, "critical": 2}

SCHEMA = """
CREATE TABLE IF NOT EXISTS marine_alarm_watch (
  asset_id        INTEGER NOT NULL REFERENCES marine_assets(id) ON DELETE CASCADE,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level           TEXT NOT NULL DEFAULT 'critical',     -- critical | all
  PRIMARY KEY (asset_id, user_id)
);
CREATE TABLE IF NOT EXISTS marine_alarm_mails (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_id        INTEGER NOT NULL REFERENCES marine_assets(id) ON DELETE CASCADE,
  user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  email           TEXT NOT NULL DEFAULT '',
  at              TEXT NOT NULL,                        -- UTC
  alarms          INTEGER NOT NULL DEFAULT 0,
  ok              INTEGER NOT NULL DEFAULT 1,
  detail          TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS marine_alarm_mails_asset ON marine_alarm_mails (asset_id, id);
"""

# What has been told about each alarm, on the alarm itself.
LATER_COLUMNS = [
    ("marine_alarms", "mailed_state", "TEXT"),                       # the state last e-mailed
    ("marine_alarms", "mailed_at", "TEXT"),
    ("marine_alarms", "reminders", "INTEGER NOT NULL DEFAULT 0"),
    ("marine_alarms", "closed_mailed", "INTEGER NOT NULL DEFAULT 0"),
]


def ensure_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(SCHEMA)
    for table, column, definition in LATER_COLUMNS:
        existing = {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}
        if column not in existing:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _stamp(at: datetime) -> str:
    return at.strftime("%Y-%m-%d %H:%M:%S")


def _parse(text: str | None) -> datetime | None:
    try:
        return datetime.fromisoformat(str(text)[:19].replace("T", " ")) if text else None
    except ValueError:
        return None


def remind_hours() -> float:
    try:
        return max(0.25, float(os.environ.get("MARINE_REMIND_HOURS") or 4))
    except ValueError:
        return 4.0


# --- who asked ---------------------------------------------------------------------------------

def level_for(conn: sqlite3.Connection, asset_id: int, user_id: int) -> str:
    row = conn.execute("SELECT level FROM marine_alarm_watch WHERE asset_id = ? AND user_id = ?",
                       (asset_id, user_id)).fetchone()
    return row["level"] if row else "off"


def set_level(conn: sqlite3.Connection, asset_id: int, user_id: int, level: str) -> str:
    if level not in ("critical", "all"):
        conn.execute("DELETE FROM marine_alarm_watch WHERE asset_id = ? AND user_id = ?", (asset_id, user_id))
        return "off"
    conn.execute("INSERT INTO marine_alarm_watch (asset_id, user_id, level) VALUES (?, ?, ?)"
                 " ON CONFLICT (asset_id, user_id) DO UPDATE SET level = excluded.level",
                 (asset_id, user_id, level))
    return level


def _can_see(conn: sqlite3.Connection, asset_id: int, user: Mapping[str, Any]) -> bool:
    """Whether this person may see the asset. Until per-asset access exists, everyone may."""
    try:
        from .marine_access import can_see
    except ImportError:
        return True
    try:
        return bool(can_see(conn, asset_id, user))
    except Exception:                                 # noqa: BLE001 - never mail on a doubt
        return False


def watchers(conn: sqlite3.Connection, asset_id: int) -> list[dict[str, Any]]:
    """The people signed up for this asset's alarms who may still see it and have an e-mail."""
    rows = conn.execute(
        "SELECT u.*, w.level FROM marine_alarm_watch w JOIN users u ON u.id = w.user_id"
        " WHERE w.asset_id = ? AND u.email LIKE '%@%' ORDER BY u.name", (asset_id,)).fetchall()
    return [dict(r) for r in rows if _can_see(conn, asset_id, r)]


def _wants(level: str, state: str) -> bool:
    return level == "all" or state == "critical"


# --- what there is to tell -----------------------------------------------------------------------

def is_demo(asset: Mapping[str, Any]) -> bool:
    """The demonstration berth: its readings and inspections are made up, so its alarms are test data."""
    return "(demonstration)" in str(asset["location"] or "")


def _is_test(conn: sqlite3.Connection, alarm: Mapping[str, Any], demo: bool = False) -> bool:
    if demo:
        return True
    if alarm["sensor_id"] is None:
        return False
    row = conn.execute("SELECT feed_device FROM marine_sensors WHERE id = ?", (alarm["sensor_id"],)).fetchone()
    return bool(row and row["feed_device"] in TEST_DEVICES)


def pending(conn: sqlite3.Connection, asset_id: int, now: datetime | None = None) -> dict[str, list[dict]]:
    """What this asset's watchers have not been told yet: new or worse, reminders, and closed."""
    now = now or _now()
    asset = conn.execute("SELECT location FROM marine_assets WHERE id = ?", (asset_id,)).fetchone()
    demo = bool(asset and is_demo(asset))
    since = _stamp(now - timedelta(hours=CATCH_UP_HOURS))
    due = _stamp(now - timedelta(hours=remind_hours()))
    rows = conn.execute("SELECT * FROM marine_alarms WHERE asset_id = ? AND (closed_at IS NULL OR"
                        " (mailed_state IS NOT NULL AND closed_mailed = 0))", (asset_id,)).fetchall()
    out: dict[str, list[dict]] = {"new": [], "remind": [], "closed": [], "stale": []}
    for row in rows:
        alarm = dict(row, test=_is_test(conn, row, demo))
        if alarm["closed_at"] is not None:
            out["closed"].append(alarm)
        elif alarm["mailed_state"] is None or RANK.get(alarm["state"], 0) > RANK.get(alarm["mailed_state"], 0):
            # Long-open alarms found when the mail server is first set up are not sent all at once.
            (out["new"] if alarm["opened_at"] >= since or alarm["mailed_state"] else out["stale"]).append(alarm)
        elif (alarm["state"] == "critical" and not alarm["acked_at"]
              and alarm["reminders"] < REMINDERS_AT_MOST and (alarm["mailed_at"] or "") <= due):
            out["remind"].append(alarm)
    return out


def compose(asset: Mapping[str, Any], user: Mapping[str, Any], told: dict[str, list[dict]],
            base_url: str, sender: str) -> EmailMessage:
    alarms = told["new"] + told["remind"] + told["closed"]
    critical = sum(1 for a in told["new"] + told["remind"] if a["state"] == "critical")
    test = all(a["test"] for a in alarms)
    if told["new"] or told["remind"]:
        live = len(told["new"]) + len(told["remind"])
        what = (f"{critical} critical alarm{'' if critical == 1 else 's'}" if critical
                else f"{live} alarm{'' if live == 1 else 's'}")
        if told["remind"] and not told["new"]:
            what += " still not acknowledged"
    else:
        what = f"{len(told['closed'])} alarm{'' if len(told['closed']) == 1 else 's'} back within limits"
    subject = f"{'[Test data] ' if test else ''}MarineTwin: {what} on {asset['name']}"
    link = f"{base_url}/marinetwin/assets/{asset['id']}#alarms" if base_url else ""

    sections = [("Opened or got worse", told["new"]),
                (f"Critical and not acknowledged for {remind_hours():g} hours or more", told["remind"]),
                ("Back within limits", told["closed"])]
    lines = [f"{user['name']},", ""]
    if test:
        lines += ["Test data: these come from the fake logger or the demonstration berth, not a real reading.", ""]
    for title, rows in sections:
        if not rows:
            continue
        lines.append(f"{title}:")
        for a in rows:
            mark = " (test data)" if a["test"] and not test else ""
            lines.append(f"- [{a['state'].upper()}] {a['label']}: {a['headline']}{mark}"
                         f" (since {a['opened_at'][:16]} UTC)")
        lines.append("")
    if link:
        lines.append(f"See them and acknowledge: {link}")
    lines.append("You get these because you asked for them on this asset's Alarms tab;"
                 " turn them off there.")
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = sender
    message["To"] = user["email"]
    message.set_content("\n".join(lines))

    colour = {"critical": "#b42318", "warning": "#8a5a00"}
    html = [f"<div style='font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1f1e1c'>"
            f"<p>{escape(user['name'])},</p>"]
    if test:
        html.append("<p style='background:#fff4d6;padding:6px 10px'><strong>Test data:</strong>"
                    " these come from the fake logger or the demonstration berth, not a real reading.</p>")
    for title, rows in sections:
        if not rows:
            continue
        html.append(f"<h3 style='font-size:14px;margin:14px 0 6px'>{escape(title)}</h3>"
                    "<table style='border-collapse:collapse;font-size:13px'>")
        for a in rows:
            html.append(
                f"<tr><td style='padding:4px 10px;color:{colour.get(a['state'], '#1f1e1c')};font-weight:600'>"
                f"{escape(a['state'])}</td><td style='padding:4px 10px'>{escape(a['label'])}</td>"
                f"<td style='padding:4px 10px'>{escape(a['headline'])}"
                f"{' <em>(test data)</em>' if a['test'] and not test else ''}</td>"
                f"<td style='padding:4px 10px;color:#898781;white-space:nowrap'>since {escape(a['opened_at'][:16])} UTC</td></tr>")
        html.append("</table>")
    if link:
        html.append(f"<p><a href='{escape(link)}'>See them and acknowledge</a></p>")
    html.append("<p style='color:#898781;font-size:12px'>You get these because you asked for them on this"
                " asset's Alarms tab; turn them off there.</p></div>")
    message.add_alternative("".join(html), subtype="html")
    return message


def _log(conn, asset_id, user, count, ok, detail) -> None:
    conn.execute("INSERT INTO marine_alarm_mails (asset_id, user_id, email, at, alarms, ok, detail)"
                 " VALUES (?, ?, ?, ?, ?, ?, ?)",
                 (asset_id, user.get("id"), user.get("email", ""), _stamp(_now()), count, 1 if ok else 0, detail[:500]))


def notify_asset(conn: sqlite3.Connection, asset: Mapping[str, Any], base_url: str = "",
                 held: Mapping[str, Any] | None = None, now: datetime | None = None) -> dict[str, int]:
    """Sends this asset's waiting news to each watcher, then writes down what was told."""
    from . import alerts

    held = held or alerts.settings()
    if not alerts.configured(held):
        return {"sent": 0, "failed": 0}
    now = now or _now()
    asset_id = int(asset["id"])
    news = pending(conn, asset_id, now)
    stamp = _stamp(now)
    for alarm in news["stale"]:      # told nobody, and now too old to start telling
        conn.execute("UPDATE marine_alarms SET mailed_state = state, mailed_at = ? WHERE id = ?", (stamp, alarm["id"]))
    if not (news["new"] or news["remind"] or news["closed"]):
        return {"sent": 0, "failed": 0}
    base_url = base_url or held["public_url"]
    sent = failed = 0
    for user in watchers(conn, asset_id):
        told = {"new": [a for a in news["new"] if _wants(user["level"], a["state"])],
                "remind": news["remind"],
                "closed": [a for a in news["closed"] if _wants(user["level"], a["state"])]}
        count = sum(len(v) for v in told.values())
        if not count:
            continue
        try:
            alerts.send(compose(asset, user, told, base_url, held["sender"]), held)
        except Exception as exc:                      # noqa: BLE001 - recorded, tried again next run
            _log(conn, asset_id, user, count, False, f"Could not send: {exc}")
            failed += 1
            continue
        _log(conn, asset_id, user, count, True, "Sent")
        sent += 1
    if failed and not sent:
        return {"sent": 0, "failed": failed}         # nothing marked: the next run tries again
    for alarm in news["new"]:
        conn.execute("UPDATE marine_alarms SET mailed_state = state, mailed_at = ?, reminders = 0 WHERE id = ?",
                     (stamp, alarm["id"]))
    for alarm in news["remind"]:
        conn.execute("UPDATE marine_alarms SET mailed_at = ?, reminders = reminders + 1 WHERE id = ?",
                     (stamp, alarm["id"]))
    for alarm in news["closed"]:
        conn.execute("UPDATE marine_alarms SET closed_mailed = 1 WHERE id = ?", (alarm["id"],))
    return {"sent": sent, "failed": failed}


def notify_all(conn: sqlite3.Connection, base_url: str = "", asset_ids: Iterable[int] | None = None,
               check: bool = False) -> dict[str, int]:
    """Every asset's waiting e-mails. With check, the alarms are brought up to date first, from
    the readings in the database, which is what the scheduled run does."""
    from . import marine

    ids = list(asset_ids) if asset_ids is not None else None
    assets = conn.execute("SELECT * FROM marine_assets ORDER BY id").fetchall()
    total = {"assets": 0, "sent": 0, "failed": 0}
    for asset in assets:
        if ids is not None and int(asset["id"]) not in ids:
            continue
        if check:
            marine.sync_alarms(conn, int(asset["id"]), marine.assess_asset(conn, asset))
        result = notify_asset(conn, asset, base_url)
        conn.commit()
        total["assets"] += 1
        total["sent"] += result["sent"]
        total["failed"] += result["failed"]
    return total


def test_mail(asset: Mapping[str, Any], user: Mapping[str, Any], base_url: str = "") -> str:
    """Sends this person a sample alarm e-mail, so they know the mail server works and see the
    format. Returns what happened, in a sentence."""
    from . import alerts

    held = alerts.settings()
    if not alerts.configured(held):
        return "No mail server is set up yet (SMTP_HOST), so nothing can be sent."
    if "@" not in (user["email"] or ""):
        return "Your account has no e-mail address."
    sample = {"id": 0, "state": "critical", "label": "P01-SG1 on P01", "test": True,
              "headline": "Strain 1,400 µε, past its alarm of 1,250 µε (a sample, not a reading)",
              "opened_at": _stamp(_now())}
    try:
        alerts.send(compose(asset, user, {"new": [sample], "remind": [], "closed": []},
                            base_url or held["public_url"], held["sender"]), held)
    except Exception as exc:                          # noqa: BLE001 - said to the person
        return f"Could not send: {exc}"
    return f"A sample alarm e-mail went to {user['email']}."


def recent_mails(conn: sqlite3.Connection, asset_id: int, limit: int = 8) -> list[sqlite3.Row]:
    return conn.execute("SELECT * FROM marine_alarm_mails WHERE asset_id = ? ORDER BY id DESC LIMIT ?",
                        (asset_id, limit)).fetchall()
