"""The morning e-mail: what is late, or due within three days, for each person.

It is the "My actions" list cut down to what needs doing this week, sent once a
day to every account that has not turned it off. Nothing is sent unless a mail
server is configured, through the environment:

    SMTP_HOST       the server, e.g. smtp.office365.com
    SMTP_PORT       587 by default (465 with SMTP_SSL=1)
    SMTP_USER       the sign-in, if the server wants one
    SMTP_PASSWORD
    SMTP_FROM       the sender; SMTP_USER when not given
    SMTP_SSL        1 for a server that talks TLS from the start (port 465)
    SMTP_STARTTLS   off for a server on a private network with no TLS
    ALERT_HOUR      local hour the e-mail goes out, 7 by default
    ALERT_ZONE      the zone that hour is in, Africa/Cairo by default
    PUBLIC_URL      the site's address, for the links in the e-mail

A person with nothing late and nothing due gets no e-mail: an empty reminder is
how people learn to ignore reminders.
"""

from __future__ import annotations

import os
import smtplib
import ssl
from email.message import EmailMessage
from typing import Any, Mapping

from markupsafe import escape

from .db import execute, query, query_one

DUE_WITHIN = 3
DEFAULT_HOUR = 7


def settings() -> dict[str, Any]:
    host = (os.environ.get("SMTP_HOST") or "").strip()
    use_ssl = (os.environ.get("SMTP_SSL") or "").strip().lower() in ("1", "true", "yes", "on")
    user = (os.environ.get("SMTP_USER") or "").strip()
    return {
        "host": host,
        "port": int(os.environ.get("SMTP_PORT") or (465 if use_ssl else 587)),
        "user": user,
        "password": os.environ.get("SMTP_PASSWORD") or "",
        "sender": (os.environ.get("SMTP_FROM") or user).strip(),
        "ssl": use_ssl,
        "starttls": (os.environ.get("SMTP_STARTTLS") or "on").strip().lower()
                    not in ("0", "off", "false", "no"),
        "hour": int(os.environ.get("ALERT_HOUR") or DEFAULT_HOUR) % 24,
        "zone": (os.environ.get("ALERT_ZONE") or "").strip(),
        "public_url": (os.environ.get("PUBLIC_URL") or "").strip().rstrip("/"),
    }


def configured(held: Mapping[str, Any] | None = None) -> bool:
    held = held or settings()
    return bool(held["host"] and held["sender"])


def due_items(user: Mapping[str, Any], today: str, link_for=None) -> list[dict[str, Any]]:
    """This person's items that are late or due within three days."""
    from .mywork import my_work

    entries = my_work(user, today, "mine", link_for=link_for)["entries"]
    return [e for e in entries
            if e["days_left"] is not None and e["days_left"] <= DUE_WITHIN]


def _when(entry: Mapping[str, Any]) -> str:
    left = entry["days_left"]
    if left < 0:
        return f"{-left} day{'' if left == -1 else 's'} late"
    if left == 0:
        return "due today"
    return f"due in {left} day{'' if left == 1 else 's'}"


def compose(user: Mapping[str, Any], entries: list[dict[str, Any]], base_url: str,
            sender: str) -> EmailMessage:
    late = sum(1 for e in entries if e["late"])
    subject = (f"{late} late, {len(entries) - late} due this week"
               if late else f"{len(entries)} due in the next {DUE_WITHIN} days")
    message = EmailMessage()
    message["Subject"] = f"Project Control: {subject}"
    message["From"] = sender
    message["To"] = user["email"]

    def link(entry):
        target = entry.get("link") or ""
        return f"{base_url}{target}" if target.startswith("/") and base_url else target

    lines = [f"Good morning {user['name']},", "",
             "These are yours and late, or due in the next few days:", ""]
    for e in entries:
        ref = f"{e['ref']} " if e["ref"] else ""
        lines.append(f"- [{_when(e)}] {e['project_code']} · {e['kind_name']}: {ref}{e['title']}")
        if link(e):
            lines.append(f"  {link(e)}")
    lines += ["", f"Everything you owe: {base_url}/mywork" if base_url else "",
              "Turn these e-mails off under Your account."]
    message.set_content("\n".join(lines))

    rows = "".join(
        f"<tr><td style='padding:6px 10px;white-space:nowrap;color:{'#b42318' if e['late'] else '#8a5a00'}'>"
        f"{escape(_when(e))}</td><td style='padding:6px 10px'>{escape(e['project_code'])}</td>"
        f"<td style='padding:6px 10px'>{escape(e['kind_name'])}</td>"
        f"<td style='padding:6px 10px'>"
        + (f"<a href='{escape(link(e))}'>" if link(e) else "")
        + f"{escape(e['ref'] + ' ' if e['ref'] else '')}{escape(e['title'])}"
        + ("</a>" if link(e) else "") + "</td></tr>"
        for e in entries)
    message.add_alternative(
        f"<div style='font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1f1e1c'>"
        f"<p>Good morning {escape(user['name'])},</p>"
        f"<p>These are yours and late, or due in the next {DUE_WITHIN} days:</p>"
        f"<table style='border-collapse:collapse;font-size:13px'>"
        f"<tr style='background:#0b5f6b;color:#fff;text-align:left'><th style='padding:6px 10px'>When</th>"
        f"<th style='padding:6px 10px'>Project</th><th style='padding:6px 10px'>Kind</th>"
        f"<th style='padding:6px 10px'>What</th></tr>{rows}</table>"
        + (f"<p><a href='{escape(base_url)}/mywork'>Everything you owe</a></p>" if base_url else "")
        + "<p style='color:#898781;font-size:12px'>Turn these e-mails off under Your account.</p></div>",
        subtype="html")
    return message


def send(message: EmailMessage, held: Mapping[str, Any] | None = None) -> None:
    held = held or settings()
    context = ssl.create_default_context()
    if held["ssl"]:
        server = smtplib.SMTP_SSL(held["host"], held["port"], context=context, timeout=30)
    else:
        server = smtplib.SMTP(held["host"], held["port"], timeout=30)
    try:
        if not held["ssl"] and held["starttls"]:
            server.starttls(context=context)
        if held["user"]:
            server.login(held["user"], held["password"])
        server.send_message(message)
    finally:
        try:
            server.quit()
        except Exception:                             # noqa: BLE001 - already sent or already failed
            pass


def local_today(held: Mapping[str, Any] | None = None) -> str:
    from . import clock

    held = held or settings()
    return clock.local_date(held["zone"] or clock.DEFAULT_ZONE)


def is_time(held: Mapping[str, Any] | None = None) -> bool:
    """Whether today's hour for sending has come, in the zone set for it."""
    from . import clock

    held = held or settings()
    return clock.now(held["zone"] or clock.DEFAULT_ZONE).hour >= held["hour"]


def already_sent(user_id: int, day: str) -> bool:
    return query_one("SELECT 1 FROM alert_runs WHERE user_id = ? AND day = ?",
                     (user_id, day)) is not None


def send_one(user: Mapping[str, Any], day: str, base_url: str = "", link_for=None,
             force: bool = False, held: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """Sends one person their e-mail for the day, and writes down that it went."""
    held = held or settings()
    user = dict(user)
    if not configured(held):
        return {"ok": False, "sent": False, "detail": "No mail server is set up (SMTP_HOST)."}
    entries = due_items(user, day, link_for)
    if not entries and not force:
        execute("INSERT INTO alert_runs (user_id, day, ok, items, detail) VALUES (?, ?, 1, 0, ?)",
                (user["id"], day, "Nothing due"))
        return {"ok": True, "sent": False, "detail": "Nothing late or due — no e-mail sent."}
    try:
        send(compose(user, entries, base_url or held["public_url"], held["sender"]), held)
    except Exception as exc:                          # noqa: BLE001 - recorded, not raised
        execute("INSERT INTO alert_runs (user_id, day, ok, items, detail) VALUES (?, ?, 0, ?, ?)",
                (user["id"], day, len(entries), f"Could not send: {exc}"[:500]))
        return {"ok": False, "sent": False, "detail": f"Could not send: {exc}"}
    execute("INSERT INTO alert_runs (user_id, day, ok, items, detail) VALUES (?, ?, 1, ?, ?)",
            (user["id"], day, len(entries), "Sent"))
    return {"ok": True, "sent": True,
            "detail": f"Sent {len(entries)} item{'' if len(entries) == 1 else 's'} to {user['email']}."}


def send_due(base_url: str = "", link_for=None, force: bool = False) -> list[dict[str, Any]]:
    """Today's e-mails for everybody still owed one. Safe to run every hour."""
    held = settings()
    if not configured(held) or (not force and not is_time(held)):
        return []
    day = local_today(held)
    results = []
    for user in query("SELECT * FROM users WHERE COALESCE(alerts, 1) = 1 AND email LIKE '%@%'"):
        if already_sent(int(user["id"]), day) and not force:
            continue
        result = send_one(user, day, base_url, link_for, held=held)
        results.append(dict(result, email=user["email"]))
    return results


def last_run(user_id: int) -> dict[str, Any] | None:
    row = query_one("SELECT * FROM alert_runs WHERE user_id = ? ORDER BY id DESC LIMIT 1",
                    (user_id,))
    return dict(row) if row else None
