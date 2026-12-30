"""My actions across projects, bulk progress, the portfolio trend and the
morning e-mail."""

from __future__ import annotations

import pytest


def _add_user(app, email="eng@example.com", name="Sara Engineer"):
    from app.auth import hash_password
    from app.db import execute, query_one

    with app.app_context():
        execute("INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)",
                (email, name, hash_password("changeme123")))
        uid = query_one("SELECT id FROM users WHERE email = ?", (email,))["id"]
        execute("INSERT INTO project_members (project_id, user_id, role) VALUES (1, ?, 'member')",
                (uid,))
        return uid


def _setup_work(app, email="eng@example.com"):
    """A roster row for the engineer on the first trade, one action they own,
    one for somebody else, and a comment owed by their trade."""
    from app.db import execute, query_one

    with app.app_context():
        trade = query_one("SELECT id FROM trades WHERE project_id = 1 ORDER BY sort_order LIMIT 1")["id"]
        other = query_one("SELECT id FROM trades WHERE project_id = 1 AND id <> ? LIMIT 1", (trade,))["id"]
        execute("INSERT INTO attendees (project_id, name, email, trade_id) VALUES (1, 'Sara', ?, ?)",
                (email, trade))
        me = query_one("SELECT id FROM attendees WHERE email = ?", (email,))["id"]
        execute("INSERT INTO meeting_items (project_id, ref, subject, owner_id, status, due_date) "
                "VALUES (1, '4.1', 'Send the fender layout', ?, 'open', '2026-01-01')", (me,))
        execute("INSERT INTO meeting_items (project_id, ref, subject, owner_code, status, due_date) "
                "VALUES (1, '4.2', 'Client to confirm vessel', 'Client', 'open', '2099-01-01')")
        execute("INSERT INTO crs_sheets (project_id, title) VALUES (1, 'DBR comments')")
        sheet = query_one("SELECT id FROM crs_sheets ORDER BY id DESC LIMIT 1")["id"]
        execute("INSERT INTO crs_comments (sheet_id, sn, observation, trade_id, due_date) "
                "VALUES (?, '7', 'Check the berthing energy', ?, '2026-01-02')", (sheet, trade))
        execute("INSERT INTO crs_comments (sheet_id, sn, observation, trade_id, due_date) "
                "VALUES (?, '8', 'Not ours to answer', ?, '2026-01-02')", (sheet, other))
        return trade


def _sign_in(client, email="eng@example.com"):
    client.post("/login", data={"email": email, "password": "changeme123"})
    return client


def test_my_actions_lists_what_is_mine(app, client):
    _add_user(app)
    _setup_work(app)
    page = _sign_in(client).get("/mywork").get_data(as_text=True)
    assert "Send the fender layout" in page
    assert "Check the berthing energy" in page
    assert "Client to confirm vessel" not in page
    assert "Not ours to answer" not in page

    everything = client.get("/mywork?scope=all").get_data(as_text=True)
    assert "Client to confirm vessel" in everything and "Not ours to answer" in everything

    only_comments = client.get("/mywork?kind=comment").get_data(as_text=True)
    assert "Check the berthing energy" in only_comments
    assert "Send the fender layout" not in only_comments


def test_my_actions_explains_when_not_on_a_roster(app, client):
    _add_user(app)
    page = _sign_in(client).get("/mywork").get_data(as_text=True)
    assert "not on the meeting roster" in page


def test_manager_sees_late_deliverables(signed_in):
    page = signed_in.get("/mywork?kind=deliverable").get_data(as_text=True)
    assert "late" in page and "/projects/1/tasks#task-" in page


def test_bulk_progress_updates_simple_and_workflow_lines(signed_in, app):
    from app.db import query, query_one

    with app.app_context():
        simple = [r["id"] for r in query(
            "SELECT id FROM tasks WHERE project_id = 1 AND tracking = 'simple' LIMIT 2")]
        flow = query_one("SELECT id FROM tasks WHERE project_id = 1 AND tracking = 'workflow' LIMIT 1")["id"]
        step = query_one("SELECT key FROM workflow_steps WHERE project_id = 1 ORDER BY sort_order LIMIT 1")["key"]

    answer = signed_in.post("/projects/1/tasks/bulk", data={
        "task_ids": [*simple, flow], "status_key": step, "actual_pct": "40",
        "data_date": "2026-12-30"}, follow_redirects=True)
    assert "3 deliverables updated" in answer.get_data(as_text=True)
    with app.app_context():
        for tid in simple:
            assert query_one("SELECT actual_pct FROM tasks WHERE id = ?", (tid,))["actual_pct"] == pytest.approx(0.4)
        assert query_one("SELECT status_key FROM tasks WHERE id = ?", (flow,))["status_key"] == step

    # A percentage alone skips the workflow line and says so.
    answer = signed_in.post("/projects/1/tasks/bulk", data={
        "task_ids": [simple[0], flow], "status_key": "__keep__", "actual_pct": "60"},
        follow_redirects=True)
    assert "1 skipped" in answer.get_data(as_text=True)

    answer = signed_in.post("/projects/1/tasks/bulk", data={"actual_pct": "60"}, follow_redirects=True)
    assert "Tick at least one" in answer.get_data(as_text=True)


def test_progress_page_has_the_bulk_bar(signed_in):
    page = signed_in.get("/projects/1/tasks").get_data(as_text=True)
    assert 'id="bulk-progress"' in page and 'form="bulk-progress"' in page


def test_portfolio_shows_a_trend(signed_in):
    page = signed_in.get("/projects").get_data(as_text=True)
    assert 'class="trend-spark"' in page
    assert "Last 4 weeks" in page


def test_trend_reads_between_samples():
    from app.charts import trend

    points = [{"date": "2026-01-01", "planned": 0.0, "earned": 0.0},
              {"date": "2026-03-01", "planned": 0.6, "earned": 0.3},
              {"date": "2026-04-01", "planned": 1.0, "earned": None}]
    moved = trend(points, "2026-03-01")
    assert moved["earned_moved"] == pytest.approx(0.3 - 0.3 * 31 / 59, abs=1e-3)


def test_alerts_need_a_mail_server(app, monkeypatch):
    from app import alerts

    monkeypatch.delenv("SMTP_HOST", raising=False)
    with app.app_context():
        assert not alerts.configured()
        assert alerts.send_due(force=True) == []


def test_alerts_send_once_a_day_and_only_what_is_due(app, monkeypatch):
    from app import alerts
    from app.db import query

    _add_user(app)
    _setup_work(app)
    sent = []
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")
    monkeypatch.setenv("SMTP_FROM", "pc@example.com")
    monkeypatch.setattr(alerts, "send", lambda message, held=None: sent.append(message))
    monkeypatch.setattr(alerts, "local_today", lambda held=None: "2026-01-05")

    with app.app_context():
        results = alerts.send_due("https://pc.example.com", force=True)
        mine = [m for m in sent if m["To"] == "eng@example.com"]
        assert len(mine) == 1
        body = mine[0].get_body(("plain",)).get_content()
        assert "Send the fender layout" in body and "Check the berthing energy" in body
        assert "Client to confirm vessel" not in body
        assert "https://pc.example.com/projects/1/minutes#item-" in body
        assert any(r["email"] == "eng@example.com" and r["sent"] for r in results)

        sent.clear()
        monkeypatch.setattr(alerts, "is_time", lambda held=None: True)
        alerts.send_due()
        assert not [m for m in sent if m["To"] == "eng@example.com"]   # already had today's
        assert query("SELECT * FROM alert_runs")


def test_account_turns_alerts_off(app, client):
    from app.db import query_one

    uid = _add_user(app)
    _sign_in(client)
    page = client.get("/account").get_data(as_text=True)
    assert "Morning e-mail" in page and "no mail server set up" in page
    client.post("/account/alerts", data={"action": "off"})
    with app.app_context():
        assert query_one("SELECT alerts FROM users WHERE id = ?", (uid,))["alerts"] == 0
