"""What one person owes, across every project they can see.

Work is spread over three registers that live on different tabs and even in a
different door: the actions in the minutes, the comments on a client's response
sheet, and the deliverables on the programme. Somebody coming in on a Monday
does not want to open each of them on each project; they want one list, by
date, of what is theirs.

"Theirs" is worked out from what the project already records rather than from
a new field somebody has to keep up:

* the meeting roster (attendees) — a row whose e-mail is the account's, or
  whose name is the account's name, is this person on that project, and the
  trade on that row is the trade they answer for;
* a minutes action is theirs when they own it, when it sits with their trade,
  or, for a project manager, when it is owned by "PM";
* a comment is theirs when it is owed by their trade, or, for a project
  manager, when nobody has been given it;
* a deliverable is theirs when their trade carries part of it, or, for a
  project manager, always: the programme is theirs.

``scope="all"`` drops the "theirs" test and lists everything open.
"""

from __future__ import annotations

from datetime import date
from typing import Any, Mapping

from .db import query

SOON_DAYS = 14
KINDS = (("action", "Minutes actions"), ("comment", "Client comments"),
         ("deliverable", "Deliverables"))
KIND_NAMES = {"action": "Minutes action", "comment": "Client comment",
              "deliverable": "Deliverable"}


def _day(value: Any) -> date | None:
    try:
        return date.fromisoformat(str(value or "")[:10])
    except ValueError:
        return None


def _days_left(due: Any, today: str) -> int | None:
    end, now = _day(due), _day(today)
    if end is None or now is None:
        return None
    return (end - now).days


def who_am_i(user: Mapping[str, Any], project_id: int) -> dict[str, Any]:
    """This account's roster rows and trades on one project, and whether it
    manages the project."""
    user = dict(user)
    email = str(user.get("email") or "").strip().lower()
    name = str(user.get("name") or "").strip().lower()
    rows = query(
        "SELECT id, trade_id FROM attendees WHERE project_id = ? AND active = 1 AND "
        "((email <> '' AND lower(email) = ?) OR (? <> '' AND lower(trim(name)) = ?))",
        (project_id, email, name, name))
    member = query(
        "SELECT role FROM project_members WHERE project_id = ? AND user_id = ?",
        (project_id, user["id"]))
    owner = query("SELECT 1 FROM projects WHERE id = ? AND owner_id = ?", (project_id, user["id"]))
    manages = bool(owner) or bool(member and member[0]["role"] == "manager")
    return {
        "attendees": {int(r["id"]) for r in rows},
        "trades": {int(r["trade_id"]) for r in rows if r["trade_id"]},
        "manages": manages,
        "name": name,
    }


def _entry(kind: str, project: Mapping[str, Any], ref: str, title: str, due: str,
           today: str, link: str, owner: str = "", detail: str = "") -> dict[str, Any]:
    left = _days_left(due, today)
    return {
        "kind": kind, "kind_name": KIND_NAMES[kind],
        "project_id": int(project["id"]), "project_code": project["code"],
        "project_name": project["name"],
        "ref": ref, "title": title, "due": str(due or "")[:10], "days_left": left,
        "late": left is not None and left < 0,
        "soon": left is not None and 0 <= left <= SOON_DAYS,
        "link": link, "owner": owner, "detail": detail,
    }


def _actions(project, me, scope, today, link_for):
    items = query(
        "SELECT i.*, a.name AS owner_person FROM meeting_items i "
        "LEFT JOIN attendees a ON a.id = i.owner_id "
        "WHERE i.project_id = ? AND i.status = 'open' ORDER BY i.due_date, i.id",
        (project["id"],))
    trades: dict[int, set[int]] = {}
    for row in query(
            "SELECT t.item_id, t.trade_id FROM meeting_item_trades t "
            "JOIN meeting_items i ON i.id = t.item_id WHERE i.project_id = ?", (project["id"],)):
        trades.setdefault(int(row["item_id"]), set()).add(int(row["trade_id"]))
    out = []
    for item in items:
        item_trades = set(trades.get(int(item["id"]), ()))
        if item["trade_id"]:
            item_trades.add(int(item["trade_id"]))
        owner = (item["owner_code"] or item["owner_person"] or item["owner_name"] or "").strip()
        if scope != "all":
            mine = ((item["owner_id"] and int(item["owner_id"]) in me["attendees"])
                    or (me["name"] and str(item["owner_name"] or "").strip().lower() == me["name"])
                    or (me["manages"] and item["owner_code"] == "PM")
                    or bool(item_trades & me["trades"]))
            if not mine:
                continue
        where = "internal" if item["kind"] == "internal" else "client"
        out.append(_entry(
            "action", project, item["ref"] or "", item["subject"] or item["agreement"] or "Action",
            item["due_date"], today, link_for("action", project, item, where), owner,
            "Internal weekly" if where == "internal" else "Minutes of meeting"))
    return out


def _comments(project, me, scope, today, link_for):
    rows = query(
        "SELECT c.*, s.title AS sheet_title, t.name AS trade_name FROM crs_comments c "
        "JOIN crs_sheets s ON s.id = c.sheet_id LEFT JOIN trades t ON t.id = c.trade_id "
        "WHERE s.project_id = ? AND lower(c.signoff) <> 'closed' ORDER BY c.due_date, c.id",
        (project["id"],))
    out = []
    for row in rows:
        if scope != "all":
            mine = ((row["trade_id"] and int(row["trade_id"]) in me["trades"])
                    or (me["manages"] and not row["trade_id"]))
            if not mine:
                continue
        text = " ".join(str(row["observation"] or "").split())
        out.append(_entry(
            "comment", project, f"#{row['sn']}" if row["sn"] else "",
            text[:140] + ("…" if len(text) > 140 else ""), row["due_date"], today,
            link_for("comment", project, row, ""), row["trade_name"] or "",
            row["sheet_title"] or "Comment response sheet"))
    return out


def _task_detail(task: Mapping[str, Any]) -> str:
    step = task.get("next_step")
    now = task.get("status_name") or "Not started"
    if isinstance(step, Mapping) and step.get("name"):
        return f"{now} · next: {step['name']}"
    return str(now)


def _deliverables(project, me, scope, today, link_for):
    from .service import project_snapshot

    if scope != "all" and not me["manages"] and not me["trades"]:
        return []
    snapshot = project_snapshot(project, today)
    allocated: dict[int, set[int]] = {}
    for row in query(
            "SELECT a.task_id, a.trade_id FROM task_allocations a JOIN tasks t ON t.id = a.task_id "
            "WHERE t.project_id = ? AND a.pct > 0", (project["id"],)):
        allocated.setdefault(int(row["task_id"]), set()).add(int(row["trade_id"]))
    out = []
    for task in snapshot["tasks"]:
        if task["is_complete"]:
            continue
        left = _days_left(task["due_date"], today)
        if not task["is_late"] and (left is None or left > SOON_DAYS):
            continue
        if scope != "all" and not me["manages"] and not (allocated.get(int(task["id"]), set())
                                                         & me["trades"]):
            continue
        out.append(_entry(
            "deliverable", project, task["wbs"] or "", task["name"], task["due_date"], today,
            link_for("deliverable", project, task, ""), "",
            _task_detail(task)))
    return out


def default_link(kind: str, project: Mapping[str, Any], row: Mapping[str, Any], where: str) -> str:
    """Where an item is opened. Plain paths rather than url_for, so the morning
    e-mail can build them outside a request."""
    pid = int(project["id"])
    if kind == "action":
        page = "internal/register" if where == "internal" else "minutes"
        return f"/projects/{pid}/{page}#item-{row['id']}"
    if kind == "comment":
        return f"/crs/{pid}/sheets/{row['sheet_id']}#c{row['id']}"
    return f"/projects/{pid}/tasks#task-{row['id']}"


def my_work(user: Mapping[str, Any], today: str, scope: str = "mine",
            kind: str = "", project_id: int | None = None, link_for=None) -> dict[str, Any]:
    """Every open item this person owes (or, with scope "all", every open item),
    soonest first, late at the top."""
    from .auth import visible_project_ids

    link_for = link_for or default_link
    ids = visible_project_ids(user)
    projects = []
    if ids:
        marks = ",".join("?" for _ in ids)
        projects = [dict(r) for r in query(
            f"SELECT * FROM projects WHERE id IN ({marks}) AND status IN ('active', 'on_hold') "
            "ORDER BY name", ids)]
    entries: list[dict[str, Any]] = []
    known_on: list[str] = []
    for project in projects:
        if project_id and int(project["id"]) != int(project_id):
            continue
        me = who_am_i(user, int(project["id"]))
        if me["attendees"] or me["manages"]:
            known_on.append(project["code"])
        for key, gather in (("action", _actions), ("comment", _comments),
                            ("deliverable", _deliverables)):
            if kind and kind != key:
                continue
            entries.extend(gather(project, me, scope, today, link_for))

    entries.sort(key=lambda e: (e["days_left"] is None, e["days_left"] if e["days_left"]
                                is not None else 0, e["project_code"], e["ref"]))
    return {
        "entries": entries,
        "projects": [{"id": p["id"], "code": p["code"], "name": p["name"]} for p in projects],
        "late": sum(1 for e in entries if e["late"]),
        "soon": sum(1 for e in entries if e["soon"]),
        "by_kind": {k: sum(1 for e in entries if e["kind"] == k) for k, _ in KINDS},
        "known_on": known_on,
    }
