"""MarineTwin: who can see and who can change each asset.

An account given MarineTwin sees only the assets it was added to; a viewer can open
every page and changes nothing; an editor changes the asset but not who has access;
a manager does both. Everything is refused by address too, not just hidden.
"""

from __future__ import annotations

import sqlite3

import pytest

from app import marine_access
from app.db import connect


def text(response) -> str:
    return response.get_data(as_text=True)


def make_account(admin, username, programs=("marinetwin",)):
    admin.post("/admin/users", data={"username": username, "password": "longenough1",
                                     "name": username.title(), "programs": list(programs)})


def sign_in(app, username):
    client = app.test_client()
    client.post("/login", data={"email": username, "password": "longenough1"})
    return client


def user_id(app, username):
    conn = connect(app.config["DATABASE"])
    try:
        return conn.execute("SELECT id FROM users WHERE email = ?", (username,)).fetchone()["id"]
    finally:
        conn.close()


@pytest.fixture()
def berth(app, signed_in):
    answer = signed_in.post("/marinetwin/demo")
    assert answer.status_code == 302
    asset_id = int(answer.headers["Location"].rstrip("/").rsplit("/", 1)[-1])
    make_account(signed_in, "sara")
    return asset_id


def add(admin, asset_id, uid, role):
    return admin.post(f"/marinetwin/assets/{asset_id}/members", data={"user_id": uid, "role": role})


def test_an_asset_nobody_added_you_to_does_not_exist_for_you(app, signed_in, berth):
    sara = sign_in(app, "sara")
    assert "Demo berth" not in text(sara.get("/marinetwin/"))
    assert sara.get(f"/marinetwin/assets/{berth}").status_code == 404
    assert sara.get(f"/marinetwin/assets/{berth}/twin.json").status_code == 404
    assert sara.post(f"/marinetwin/assets/{berth}/refresh").status_code == 404


def test_a_viewer_sees_everything_and_changes_nothing(app, signed_in, berth):
    assert add(signed_in, berth, user_id(app, "sara"), "viewer").status_code == 302
    sara = sign_in(app, "sara")
    assert "Demo berth" in text(sara.get("/marinetwin/"))
    page = text(sara.get(f"/marinetwin/assets/{berth}"))
    assert "You can view this asset" in page
    for step in ("setup", "operations", "lifecycle", "risks", "plan", "simulation", "sensors", "piles"):
        assert sara.get(f"/marinetwin/assets/{berth}/{step}").status_code == 200, step
    assert "Only people who can edit this asset see the key" in text(sara.get(f"/marinetwin/assets/{berth}/sensors"))
    assert sara.get(f"/marinetwin/assets/{berth}/fake_logger.py").status_code == 403
    assert sara.post(f"/marinetwin/assets/{berth}/settings", data={"name": "Mine now"}).status_code == 403
    assert sara.post(f"/marinetwin/assets/{berth}/refresh").status_code == 403
    assert sara.post(f"/marinetwin/assets/{berth}/delete").status_code == 403


def test_an_editor_changes_the_asset_but_not_who_has_it(app, signed_in, berth):
    add(signed_in, berth, user_id(app, "sara"), "member")
    make_account(signed_in, "omar")
    sara = sign_in(app, "sara")
    assert sara.post(f"/marinetwin/assets/{berth}/refresh").status_code == 302
    assert "You can view this asset" not in text(sara.get(f"/marinetwin/assets/{berth}"))
    assert add(sara, berth, user_id(app, "omar"), "manager").status_code == 403
    assert sara.post(f"/marinetwin/assets/{berth}/access", data={"shared": "member"}).status_code == 403
    assert sara.post(f"/marinetwin/assets/{berth}/delete").status_code == 403


def test_a_manager_gives_and_takes_access_and_it_is_in_the_history(app, signed_in, berth):
    add(signed_in, berth, user_id(app, "sara"), "manager")
    make_account(signed_in, "omar")
    sara = sign_in(app, "sara")
    omar_id = user_id(app, "omar")
    assert add(sara, berth, omar_id, "viewer").status_code == 302
    omar = sign_in(app, "omar")
    assert omar.get(f"/marinetwin/assets/{berth}").status_code == 200
    assert sara.post(f"/marinetwin/assets/{berth}/members/{omar_id}/remove").status_code == 302
    assert omar.get(f"/marinetwin/assets/{berth}").status_code == 404
    page = text(signed_in.get(f"/marinetwin/assets/{berth}/setup"))
    assert "Gave access" in page and "Took access away" in page and "Omar: can view." in page


def test_sharing_with_everyone_lets_marinetwin_users_in_but_not_others(app, signed_in, berth):
    make_account(signed_in, "nadia", programs=("pm",))
    assert signed_in.post(f"/marinetwin/assets/{berth}/access", data={"shared": "viewer"}).status_code == 302
    sara = sign_in(app, "sara")
    assert sara.get(f"/marinetwin/assets/{berth}").status_code == 200
    assert sara.post(f"/marinetwin/assets/{berth}/refresh").status_code == 403
    assert sign_in(app, "nadia").get(f"/marinetwin/assets/{berth}").status_code == 403   # no MarineTwin at all


def test_the_creator_and_administrators_always_manage(app, signed_in, berth):
    conn = connect(app.config["DATABASE"])
    try:
        asset = conn.execute("SELECT * FROM marine_assets WHERE id = ?", (berth,)).fetchone()
        admin = conn.execute("SELECT * FROM users WHERE role = 'admin'").fetchone()
        sara = conn.execute("SELECT * FROM users WHERE email = 'sara'").fetchone()
        assert marine_access.role_for(conn, asset, admin) in ("owner", "manager")
        assert marine_access.can_see(conn, berth, sara) is False
        marine_access.set_member(conn, berth, sara["id"], "viewer", admin["id"])
        assert marine_access.can_see(conn, berth, sara) and not marine_access.can_edit(conn, berth, sara)
        assert [p["role"] for p in marine_access.people(conn, berth)] == ["owner", "viewer"]
    finally:
        conn.close()
    sara = sign_in(app, "sara")
    answer = sara.post("/marinetwin/assets", data={"name": "Sara's quay"})
    new_id = int(answer.headers["Location"].split("/assets/")[1].split("/")[0])
    assert sara.get(f"/marinetwin/assets/{new_id}/setup").status_code == 200
    assert signed_in.get(f"/marinetwin/assets/{new_id}").status_code == 200       # the administrator too


@pytest.mark.parametrize("how, sara_role", [("history", "member"), ("open", "member"), ("private", None)])
def test_assets_made_before_access_get_their_starting_point(how, sara_role):
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.executescript("""
        CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, name TEXT, role TEXT, programs TEXT);
        CREATE TABLE marine_assets (id INTEGER PRIMARY KEY, name TEXT, created_by INTEGER);
        CREATE TABLE marine_changes (id INTEGER PRIMARY KEY, asset_id INTEGER, user_id INTEGER, action TEXT);
        INSERT INTO users VALUES (1, 'ahmed', 'Ahmed', 'admin', NULL), (2, 'sara', 'Sara', 'user', 'marinetwin'),
                                 (3, 'client', 'Client', 'user', 'marinetwin');
        INSERT INTO marine_assets VALUES (1, 'Old berth', 1);
        INSERT INTO marine_changes (asset_id, user_id, action) VALUES (1, 1, 'Uploaded'), (1, 2, 'Refreshed');
    """)
    conn.executescript(marine_access.SCHEMA)
    conn.execute("ALTER TABLE marine_assets ADD COLUMN shared TEXT NOT NULL DEFAULT ''")
    marine_access.starting_point(conn, how)
    asset = conn.execute("SELECT * FROM marine_assets").fetchone()
    users = {u["email"]: u for u in conn.execute("SELECT * FROM users")}
    assert marine_access.role_for(conn, asset, users["ahmed"]) == "owner"
    assert marine_access.role_for(conn, asset, users["sara"]) == sara_role
    assert marine_access.role_for(conn, asset, users["client"]) == ("member" if how == "open" else None)
