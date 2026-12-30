"""Excel downloads of the Progress list, the register and the portfolio, and the
portfolio's status filter and search."""

from __future__ import annotations

import io

import openpyxl


def _sheet(answer):
    assert answer.status_code == 200, answer.get_data(as_text=True)[:300]
    assert answer.mimetype.endswith("spreadsheetml.sheet")
    return openpyxl.load_workbook(io.BytesIO(answer.data)).active


def _header_row(ws) -> int:
    for row in range(1, 6):
        if ws.cell(row=row, column=1).value in ("WBS", "Number", "Code"):
            return row
    raise AssertionError("no header row")


def test_progress_download_matches_the_filter_on_screen(signed_in):
    everything = _sheet(signed_in.get("/projects/1/tasks.xlsx"))
    late = _sheet(signed_in.get("/projects/1/tasks.xlsx?filter=late&data_date=2026-12-30"))

    head = _header_row(everything)
    all_rows = everything.max_row - head
    late_rows = late.max_row - _header_row(late)
    assert all_rows == 55
    assert 0 < late_rows < all_rows
    assert "Late" in late.cell(row=2, column=1).value
    # Percentages are numbers, so a sum or a filter in Excel works on them.
    weights = [everything.cell(row=r, column=5).value for r in range(head + 1, everything.max_row + 1)]
    assert abs(sum(weights) - 1) < 0.001


def test_progress_search_narrows_the_download(signed_in):
    ws = _sheet(signed_in.get("/projects/1/tasks.xlsx?q=kick-off"))
    head = _header_row(ws)
    assert ws.max_row - head == 1
    assert "kick-off" in ws.cell(row=head + 1, column=2).value.lower()


def test_progress_page_links_to_its_download(signed_in):
    page = signed_in.get("/projects/1/tasks?filter=late").get_data(as_text=True)
    assert "/projects/1/tasks.xlsx?" in page and "filter=late" in page


def test_register_download_lists_the_documents(signed_in, app):
    from app.db import query_one
    from app.service import load_kinds, raise_submittal

    with app.app_context():
        project = dict(query_one("SELECT * FROM projects WHERE id = 1"))
        task = query_one("SELECT * FROM tasks WHERE project_id = 1 AND tracking = 'workflow' LIMIT 1")
        kind = next(k for k in load_kinds(1) if k["key"] == "report")
        made, trouble = raise_submittal(project, task["id"], kind["id"], "Design basis report")
        assert made, trouble

    ws = _sheet(signed_in.get("/projects/1/submittals.xlsx"))
    head = _header_row(ws)
    titles = [ws.cell(row=r, column=3).value for r in range(head + 1, ws.max_row + 1)]
    assert "Design basis report" in titles
    issued = _sheet(signed_in.get("/projects/1/submittals.xlsx?state=issued"))
    assert issued.max_row == _header_row(issued)            # nothing issued yet

    assert "/projects/1/submittals.xlsx" in signed_in.get("/projects/1/submittals").get_data(as_text=True)


def _second_project(app, status: str):
    from app.db import execute, query_one

    with app.app_context():
        row = dict(query_one("SELECT * FROM projects WHERE id = 1"))
        cols = [k for k in row if k != "id"]
        row.update(code="OLD-JOB", name="Old harbour job", client="Someone else", status=status)
        execute(f"INSERT INTO projects ({', '.join(cols)}) VALUES ({', '.join('?' for _ in cols)})",
                [row[k] for k in cols])


def test_portfolio_filters_by_status_and_search(signed_in, app):
    _second_project(app, "archived")

    page = signed_in.get("/projects").get_data(as_text=True)
    assert "Sibline Port" in page and "Old harbour job" in page
    assert "Archived" in page                                     # its chip

    active = signed_in.get("/projects?status=active").get_data(as_text=True)
    assert "Sibline Port" in active and "Old harbour job" not in active

    found = signed_in.get("/projects?q=harbour").get_data(as_text=True)
    assert "Old harbour job" in found and "Sibline Port –" not in found

    none = signed_in.get("/projects?q=nothing-like-this").get_data(as_text=True)
    assert "No project matches" in none

    # An unknown status is ignored rather than emptying the list.
    assert "Old harbour job" in signed_in.get("/projects?status=bogus").get_data(as_text=True)


def test_portfolio_download_follows_the_filter(signed_in, app):
    _second_project(app, "archived")
    ws = _sheet(signed_in.get("/projects.xlsx"))
    head = _header_row(ws)
    codes = {ws.cell(row=r, column=1).value for r in range(head + 1, ws.max_row + 1)}
    assert codes == {"SIBLINE-PORT", "OLD-JOB"}

    ws = _sheet(signed_in.get("/projects.xlsx?status=archived"))
    head = _header_row(ws)
    assert [ws.cell(row=r, column=1).value for r in range(head + 1, ws.max_row + 1)] == ["OLD-JOB"]
