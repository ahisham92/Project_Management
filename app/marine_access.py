"""Who can see and who can change each MarineTwin asset.

The roles are Project Management's (``auth.ROLE_RANK``), given per asset:

- ``viewer``  can open every page of the asset and download its files, and change nothing;
- ``member``  can also change it: the model, elements, sensors, readings, ships, inputs, alarms;
- ``manager`` can also say who has access, and delete the asset;
- ``owner``   is whoever created the asset, a manager that cannot be taken off.

Administrators manage every asset. An asset can also be shared with everyone the
administrator gave MarineTwin, to view or to edit; otherwise only the people added
to it see it at all, and to anybody else it does not exist (404, as projects do).

The alerts (``marine_alerts``) ask ``can_see`` before e-mailing anybody about an asset.
"""

from __future__ import annotations

import sqlite3
from typing import Any

from .auth import ROLE_RANK

ROLES = [("viewer", "Can view"), ("member", "Can edit"), ("manager", "Manages")]
ROLE_NAMES = dict(ROLES) | {"owner": "Created it"}
# Who else, beyond the people added: nobody, or everyone with MarineTwin to view or to edit.
SHARED = [("", "Only the people added here"), ("viewer", "Everyone with MarineTwin can view"),
          ("member", "Everyone with MarineTwin can edit")]

# How assets made before access existed start out, once, when the site is first run with it:
# the creator, administrators and everyone in the asset's history keep editing it.
STARTING_POINT = "history"

SCHEMA = """
CREATE TABLE IF NOT EXISTS marine_members (
  asset_id   INTEGER NOT NULL REFERENCES marine_assets(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL DEFAULT 'viewer',        -- viewer | member | manager
  added_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  added_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (asset_id, user_id)
);
CREATE INDEX IF NOT EXISTS marine_members_user ON marine_members (user_id);
"""


def ensure_schema(conn: sqlite3.Connection) -> None:
    """The members table and the asset's ``shared`` setting; the first time, the existing assets' starting point."""
    conn.executescript(SCHEMA)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(marine_assets)")}
    if "shared" in columns:
        return
    conn.execute("ALTER TABLE marine_assets ADD COLUMN shared TEXT NOT NULL DEFAULT ''")
    starting_point(conn, STARTING_POINT)


def starting_point(conn: sqlite3.Connection, how: str) -> None:
    """Gives the assets that already exist their first access.

    ``history``: whoever appears in an asset's history (``marine_changes``) can edit it.
    ``open``: every asset stays shared with everyone with MarineTwin, to edit, as before.
    ``private``: only the creator and administrators.
    """
    if how == "open":
        conn.execute("UPDATE marine_assets SET shared = 'member'")
    elif how == "history":
        conn.execute(
            "INSERT OR IGNORE INTO marine_members (asset_id, user_id, role)"
            " SELECT DISTINCT c.asset_id, c.user_id, 'member' FROM marine_changes c"
            " JOIN marine_assets a ON a.id = c.asset_id JOIN users u ON u.id = c.user_id"
            " WHERE c.user_id IS NOT NULL AND (a.created_by IS NULL OR a.created_by != c.user_id)"
        )


def _has_marinetwin(user: Any) -> bool:
    from .programs import may_open
    return may_open(user, "marinetwin")


def role_for(conn: sqlite3.Connection, asset: Any, user: Any) -> str | None:
    """'owner', 'manager', 'member', 'viewer', or None when the user may not see the asset."""
    if user is None or asset is None:
        return None
    if asset["created_by"] is not None and asset["created_by"] == user["id"]:
        return "owner"
    if user["role"] == "admin":
        return "manager"
    row = conn.execute("SELECT role FROM marine_members WHERE asset_id = ? AND user_id = ?",
                       (asset["id"], user["id"])).fetchone()
    shared = asset["shared"] if "shared" in asset.keys() else ""
    if not _has_marinetwin(user):
        return None
    mine = row["role"] if row and row["role"] in ROLE_RANK else None
    everyone = shared if shared in ("viewer", "member") else None
    best = max((r for r in (mine, everyone) if r), key=ROLE_RANK.get, default=None)
    return best


def at_least(role: str | None, wanted: str) -> bool:
    return role is not None and ROLE_RANK[role] >= ROLE_RANK[wanted]


def can_see(conn: sqlite3.Connection, asset_id: int, user: Any) -> bool:
    asset = conn.execute("SELECT * FROM marine_assets WHERE id = ?", (asset_id,)).fetchone()
    return role_for(conn, asset, user) is not None


def can_edit(conn: sqlite3.Connection, asset_id: int, user: Any) -> bool:
    asset = conn.execute("SELECT * FROM marine_assets WHERE id = ?", (asset_id,)).fetchone()
    return at_least(role_for(conn, asset, user), "member")


def visible_assets(conn: sqlite3.Connection, user: Any) -> list[Any]:
    """The assets the user may see, by name."""
    rows = conn.execute("SELECT * FROM marine_assets ORDER BY name").fetchall()
    return [a for a in rows if role_for(conn, a, user) is not None]


def people(conn: sqlite3.Connection, asset_id: int) -> list[dict[str, Any]]:
    """The creator and everyone added to the asset, with their role; administrators are not listed unless added."""
    asset = conn.execute("SELECT created_by FROM marine_assets WHERE id = ?", (asset_id,)).fetchone()
    if asset is None:
        return []
    found: list[dict[str, Any]] = []
    if asset["created_by"] is not None:
        u = conn.execute("SELECT id, name, email, role AS account FROM users WHERE id = ?", (asset["created_by"],)).fetchone()
        if u:
            found.append(dict(u) | {"role": "owner", "added_at": None, "added_by": None})
    for r in conn.execute(
            "SELECT u.id, u.name, u.email, u.role AS account, m.role, m.added_at, b.name AS added_by"
            " FROM marine_members m JOIN users u ON u.id = m.user_id LEFT JOIN users b ON b.id = m.added_by"
            " WHERE m.asset_id = ? ORDER BY u.name COLLATE NOCASE", (asset_id,)):
        if r["id"] != asset["created_by"]:
            found.append(dict(r))
    return found


def set_member(conn: sqlite3.Connection, asset_id: int, user_id: int, role: str | None, by: int | None) -> None:
    """Adds, changes or (role None) takes off one person. The creator cannot be changed here."""
    if role is None:
        conn.execute("DELETE FROM marine_members WHERE asset_id = ? AND user_id = ?", (asset_id, user_id))
        return
    if role not in dict(ROLES):
        raise ValueError(role)
    conn.execute(
        "INSERT INTO marine_members (asset_id, user_id, role, added_by) VALUES (?, ?, ?, ?)"
        " ON CONFLICT (asset_id, user_id) DO UPDATE SET role = excluded.role",
        (asset_id, user_id, role, by))
