"""MarineTwin alarm e-mails: who asked is told when a real reading opens, worsens or closes an
alarm, reminded while a critical one is not acknowledged, and fake-logger alarms say Test data."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest

from app import alerts, marine_alerts
from app.db import connect


def text(response) -> str:
    return response.get_data(as_text=True)


@pytest.fixture()
def demo(app, signed_in):
    answer = signed_in.post("/marinetwin/demo")
    assert answer.status_code == 302
    return answer.headers["Location"]


@pytest.fixture()
def outbox(monkeypatch):
    sent = []
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")
    monkeypatch.setenv("SMTP_FROM", "twin@example.com")
    monkeypatch.setattr(alerts, "send", lambda message, held=None: sent.append(message))
    return sent


def _feed(app, signed_in, demo):
    asset_id = int(demo.rstrip("/").rsplit("/", 1)[-1])
    signed_in.get(demo + "/sensors")
    with app.app_context():
        key = connect(app.config["DATABASE"]).execute("SELECT feed_key FROM marine_assets WHERE id = ?",
                                                      (asset_id,)).fetchone()[0]
    return asset_id, f"/marinetwin/api/assets/{asset_id}/readings", {"X-MarineTwin-Key": key}


def _as_real(app, asset_id):
    """The demonstration berth, passed off as a real one, so its alarms are not test data."""
    with app.app_context():
        conn = connect(app.config["DATABASE"])
        conn.execute("UPDATE marine_assets SET location = 'Apapa, Lagos' WHERE id = ?", (asset_id,))
        conn.commit()


def _body(message) -> str:
    return message.get_body(("plain",)).get_content()


def test_nobody_is_mailed_until_they_ask(app, client, signed_in, demo, outbox):
    _, url, headers = _feed(app, signed_in, demo)
    page = text(signed_in.get(demo))
    assert "E-mail when an alarm goes off" in page and "Nobody has asked for them" in page
    day = date.today().isoformat()
    client.post(url, headers=headers, json={"readings": [{"sensor": "P01-SG1", "at": f"{day}T01:00", "value": 1400}]})
    assert outbox == []


def test_a_critical_reading_is_mailed_once_reminded_and_its_closing_told(app, client, signed_in, demo, outbox):
    asset_id, url, headers = _feed(app, signed_in, demo)
    _as_real(app, asset_id)
    signed_in.post(demo + "/alarms/mail", data={"level": "critical"})
    assert "(critical only)" in text(signed_in.get(demo))
    day = date.today().isoformat()
    client.post(url, headers=headers, json={"device": "cabinet-1",
                                            "readings": [{"sensor": "P01-SG1", "at": f"{day}T01:00", "value": 1400}]})
    assert len(outbox) == 1
    mail = outbox[0]
    assert mail["To"] == "admin@example.com" and "critical alarm" in mail["Subject"]
    assert "Test data" not in mail["Subject"]
    assert "P01-SG1" in _body(mail) and f"/marinetwin/assets/{asset_id}#alarms" in _body(mail)

    # The same state again is not news.
    client.post(url, headers=headers, json={"device": "cabinet-1",
                                            "readings": [{"sensor": "P01-SG1", "at": f"{day}T01:30", "value": 1420}]})
    assert len(outbox) == 1

    # Hours later and still not acknowledged: a reminder.
    later = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(hours=marine_alerts.remind_hours() + 0.5)
    with app.app_context():
        conn = connect(app.config["DATABASE"])
        asset = conn.execute("SELECT * FROM marine_assets WHERE id = ?", (asset_id,)).fetchone()
        marine_alerts.notify_asset(conn, asset, now=later)
        conn.commit()
    assert len(outbox) == 2 and "still not acknowledged" in outbox[1]["Subject"]

    # Acknowledged: no more reminders.
    with app.app_context():
        conn = connect(app.config["DATABASE"])
        alarm_ids = [r[0] for r in conn.execute("SELECT id FROM marine_alarms WHERE asset_id = ?", (asset_id,))]
    for alarm_id in alarm_ids:
        signed_in.post(f"{demo}/alarms/{alarm_id}/ack", data={"note": "on it"})
    with app.app_context():
        conn = connect(app.config["DATABASE"])
        marine_alerts.notify_asset(conn, asset, now=later + timedelta(hours=10))
        conn.commit()
    assert len(outbox) == 2, [m["Subject"] for m in outbox]

    # Back within limits: told once.
    quiet = [{"sensor": "P01-SG1", "at": f"{day}T{h:02d}:00", "value": 100} for h in range(2, 24)]
    client.post(url, headers=headers, json={"device": "cabinet-1", "readings": quiet})
    assert len(outbox) == 3 and "back within limits" in outbox[2]["Subject"]
    page = text(signed_in.get(demo))
    assert "admin@example.com" in page and "Sent" in page


def test_fake_logger_alarms_are_marked_test_data(app, client, signed_in, demo, outbox):
    _, url, headers = _feed(app, signed_in, demo)
    signed_in.post(demo + "/alarms/mail", data={"level": "all"})
    day = date.today().isoformat()
    client.post(url, headers=headers, json={"device": "fake-logger",
                                            "readings": [{"sensor": "P01-SG1", "at": f"{day}T01:00", "value": 1400}]})
    assert len(outbox) == 1 and outbox[0]["Subject"].startswith("[Test data]")
    assert "fake logger" in _body(outbox[0])


def test_only_the_fake_logger_alarm_is_marked_on_a_real_asset(app, client, signed_in, demo, outbox):
    asset_id, url, headers = _feed(app, signed_in, demo)
    _as_real(app, asset_id)
    signed_in.post(demo + "/alarms/mail", data={"level": "all"})
    day = date.today().isoformat()
    client.post(url, headers=headers, json={"device": "fake-logger",
                                            "readings": [{"sensor": "P01-SG1", "at": f"{day}T01:00", "value": 1400}]})
    body = _body(outbox[0])
    assert not outbox[0]["Subject"].startswith("[Test data]")
    assert "P01-SG1 on P01" in body and "(test data)" in body.split("P01-SG1 on P01", 1)[1].split("\n", 1)[0]


def test_without_a_mail_server_alarms_wait_and_the_page_says_so(app, client, signed_in, demo, monkeypatch):
    monkeypatch.delenv("SMTP_HOST", raising=False)
    asset_id, url, headers = _feed(app, signed_in, demo)
    signed_in.post(demo + "/alarms/mail", data={"level": "critical"})
    assert "No mail server is set up yet" in text(signed_in.get(demo))
    day = date.today().isoformat()
    client.post(url, headers=headers, json={"readings": [{"sensor": "P01-SG1", "at": f"{day}T01:00", "value": 1400}]})
    # Set up afterwards: the waiting alarm goes out on the next run.
    sent = []
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")
    monkeypatch.setenv("SMTP_FROM", "twin@example.com")
    monkeypatch.setattr(alerts, "send", lambda message, held=None: sent.append(message))
    with app.app_context():
        conn = connect(app.config["DATABASE"])
        result = marine_alerts.notify_all(conn, check=True)
    assert result["sent"] == 1 and len(sent) == 1


def test_a_failed_send_is_logged_and_tried_again(app, client, signed_in, demo, monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")
    monkeypatch.setenv("SMTP_FROM", "twin@example.com")

    def refuse(message, held=None):
        raise OSError("connection refused")

    monkeypatch.setattr(alerts, "send", refuse)
    asset_id, url, headers = _feed(app, signed_in, demo)
    signed_in.post(demo + "/alarms/mail", data={"level": "critical"})
    day = date.today().isoformat()
    client.post(url, headers=headers, json={"readings": [{"sensor": "P01-SG1", "at": f"{day}T01:00", "value": 1400}]})
    assert "connection refused" in text(signed_in.get(demo))
    sent = []
    monkeypatch.setattr(alerts, "send", lambda message, held=None: sent.append(message))
    with app.app_context():
        marine_alerts.notify_all(connect(app.config["DATABASE"]))
    assert len(sent) == 1


def test_turning_it_off_and_the_sample(app, signed_in, demo, outbox):
    signed_in.post(demo + "/alarms/mail", data={"level": "critical"})
    answer = text(signed_in.post(demo + "/alarms/test-mail", follow_redirects=True))
    assert "A sample alarm e-mail went to admin@example.com" in answer
    assert len(outbox) == 1 and outbox[0]["Subject"].startswith("[Test data]")
    signed_in.post(demo + "/alarms/mail", data={"level": "off"})
    assert "Nobody has asked for them" in text(signed_in.get(demo))


def test_old_alarms_are_not_sent_all_at_once_when_mail_is_first_set_up(app, signed_in, demo, outbox):
    asset_id = int(demo.rstrip("/").rsplit("/", 1)[-1])
    signed_in.post(demo + "/alarms/mail", data={"level": "critical"})
    with app.app_context():
        conn = connect(app.config["DATABASE"])
        conn.execute("INSERT INTO marine_alarms (asset_id, label, state, headline, opened_at)"
                     " VALUES (?, 'old one', 'critical', 'x', '2026-01-01 00:00:00')", (asset_id,))
        conn.commit()
        marine_alerts.notify_all(conn)
        row = conn.execute("SELECT mailed_state FROM marine_alarms WHERE label = 'old one'").fetchone()
    assert outbox == [] and row["mailed_state"] == "critical"


def test_a_viewer_may_ask_for_alarm_mails_and_a_stranger_is_not_mailed(app, signed_in, demo, outbox):
    from app import marine_access
    signed_in.post("/admin/users", data={"username": "sara", "password": "longenough1", "name": "Sara",
                                         "email": "sara@example.com", "programs": ["marinetwin"]})
    asset_id = int(demo.rstrip("/").rsplit("/", 1)[-1])
    with app.app_context():
        conn = connect(app.config["DATABASE"])
        sara = conn.execute("SELECT * FROM users WHERE username = 'sara'").fetchone()
        assert sara is not None
        conn.execute("UPDATE users SET email = 'sara@example.com' WHERE id = ?", (sara["id"],))
        marine_alerts.set_level(conn, asset_id, sara["id"], "critical")
        conn.commit()
        sara = conn.execute("SELECT * FROM users WHERE id = ?", (sara["id"],)).fetchone()
        seen = marine_access.can_see(conn, asset_id, sara)
        names = [w["name"] for w in marine_alerts.watchers(conn, asset_id)]
    assert seen is False and "Sara" not in names         # signed up, but not added to the asset
