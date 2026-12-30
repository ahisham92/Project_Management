"""The answers a question offers, as the engineer picks them: each once, never
a lone "or", a whole answer where the master splits one into pieces, the
suggestion always a button, and a choice with a place of its own to fill
marked so it is finished in the box rather than taken with the place open."""

from __future__ import annotations

import json

from app import specs, specs_blanks
from app.specs_questions import picked, same_words, unique_choices

from .test_specs_kinds import set_id_of

BODY = """# GENERAL
## MATERIALS
- Sealer: low-viscosity {{opt_sealer|[epoxy] [or] [high-molecular-weight methacrylate]}} penetrating sealer.
- Galvanized-steel sheet: {{opt_sheet|[Grade 33] [Grade 40], [G60 (Z180)] [G90 (Z275)]}} zinc coating.
- Coating applied by manufacturer: {{opt_coating|[Galvanized] [none] [Sherardized]}}.
- Coating of fixings: {{opt_coating|[None] [galvanized] [Zinc plated]}}.
- Water/cement ratio: {{opt_wc|[0.40] [0.35]}}; elsewhere {{opt_wc|[0.4] [0. 35] [0.45]}}.
- Reports on site: {{opt_reports|[A complete set], [available for inspection]}}.
- Ground water level {{opt_gw|[as per Environmental report] [as per drawing no. <Insert number>]}}.
- Laps: {{opt_laps|[Stagger end laps] [and] [Stagger laps in fabric to each face]}}.
"""
QUESTIONS = [
    {"key": "opt_sealer", "label": "Sealer type", "grp": "Concrete materials",
     "suggested": "epoxy or high-molecular-weight methacrylate"},
    {"key": "opt_sheet", "label": "Sheet grade and coating", "grp": "Concrete materials",
     "suggested": "Grade 33, G60 (Z180)"},
    {"key": "opt_coating", "label": "Coating", "grp": "Concrete materials", "suggested": "None"},
    {"key": "opt_wc", "label": "Maximum w/c", "grp": "Concrete materials", "suggested": "0.40"},
    {"key": "opt_reports", "label": "Reports kept on site", "grp": "Concrete materials",
     "suggested": "A complete set, available for inspection"},
    {"key": "opt_gw", "label": "Design ground water level", "grp": "Concrete materials"},
    {"key": "opt_laps", "label": "Laps in fabric", "grp": "Concrete materials", "many": True,
     "suggested": "Stagger end laps"},
]


def test_same_words():
    for a, b in [("0.40", "0.4"), ("0. 35", "0.35"), ("Not required", "not required."),
                 ("38 mm", "38mm"), ("Type VI, 276-kPa", "Type VI, 276 kpa"), ("28-days", "28 days"),
                 ("As per Preliminaries/ General Requirements", "As per Preliminaries/General Requirements"),
                 ("Finish # 4", "Finish #4"), ("400 kg/m³", "400 kg/m3")]:
        assert same_words(a) == same_words(b), (a, b)
    for a, b in [("0.4", "0.45"), ("10.05", "10.5"), ("-6mm +15mm", "6mm +15mm"), ("Grade 40", "Grade 4")]:
        assert same_words(a) != same_words(b), (a, b)


def test_unique_choices_keeps_the_suggestions_words():
    assert unique_choices(["Galvanized", "none", "None", "galvanized"]) == ["Galvanized", "none"]
    assert unique_choices(["Galvanized", "none", "None"], prefer="None") == ["Galvanized", "None"]


def test_combined_answers_of_a_run():
    assert specs_blanks.combined("[epoxy] [or] [methacrylate]") == (["epoxy or methacrylate"], False)
    assert specs_blanks.combined("[Grade 33] [Grade 40], [G60] [G90]") == (
        ["Grade 33, G60", "Grade 33, G90", "Grade 40, G60", "Grade 40, G90"], True)
    # A plain list, a single bracket and a typed place give nothing more.
    assert specs_blanks.combined("[Galvanized], [none] [Sherardized]") == ([], False)
    assert specs_blanks.combined("[20 mm]") == ([], False)
    assert specs_blanks.combined("[A] [or] <Insert>") == ([], False)
    assert specs_blanks.combined("[Stagger end laps] [and] [Stagger laps]")[0] == ["Stagger end laps and stagger laps"]


def test_a_picked_answer_matches_its_button_in_other_words():
    q = {"choices": ["0.40", "0.35"], "many": False}
    assert picked(q, "0.4", True) == (["0.40"], "")
    assert picked(q, "0.5", True) == ([], "0.5")


def _asked(app, signed_in):
    from app import specs_questions, specs_store
    from app.db import execute

    with app.app_context():
        nodes = specs.align([], specs.from_text(BODY))
        section_id = specs_store.save_section("033990", "OPTIONS", nodes, family="15A")
        specs_questions.save_definitions(QUESTIONS)
    set_id = set_id_of(signed_in.post("/specs/sets", data={"name": "Options", "family": "15A"}))
    signed_in.post(f"/specs/sets/{set_id}/sections", data={"section_id": [str(section_id)]})
    with app.app_context():
        row = specs_store.spec_set(set_id)
        chosen = json.loads(row["options"] or "{}")
        chosen["structures"] = "Buildings"
        execute("UPDATE spec_sets SET options = ? WHERE id = ?", (json.dumps(chosen), set_id))
        row = specs_store.spec_set(set_id)
        qs = specs_questions.asked(specs_store.set_sections(set_id), specs_store.chosen_for(row), row)
    return set_id, {q["key"]: q for q in qs}


def test_the_options_a_project_is_offered(app, signed_in):
    _, qs = _asked(app, signed_in)
    # No lone "or"; the two together are an answer, and the suggested one.
    assert qs["opt_sealer"]["choices"] == ["epoxy", "high-molecular-weight methacrylate",
                                           "epoxy or high-molecular-weight methacrylate"]
    # A grade and a coating: each pair is one answer, a grade alone is not.
    assert qs["opt_sheet"]["choices"] == ["Grade 33, G60 (Z180)", "Grade 33, G90 (Z275)",
                                          "Grade 40, G60 (Z180)", "Grade 40, G90 (Z275)"]
    # The same words twice are one button, written as the suggestion writes them.
    assert qs["opt_coating"]["choices"] == ["Galvanized", "None", "Sherardized", "Zinc plated"]
    assert qs["opt_wc"]["choices"] == ["0.40", "0.35", "0.45"]
    # The suggestion is a button, first.
    assert qs["opt_reports"]["choices"][0] == "A complete set, available for inspection"
    # Ticking both of a list already says "A and B": no third button for it.
    assert qs["opt_laps"]["choices"] == ["Stagger end laps", "Stagger laps in fabric to each face"]


def test_a_choice_with_its_own_place_is_finished_in_the_box(app, signed_in):
    set_id, _ = _asked(app, signed_in)
    page = signed_in.get(f"/specs/sets/{set_id}/details").get_data(as_text=True)
    assert 'value="as per drawing no. &lt;Insert number&gt;" data-fill' in page
    assert 'value="as per Environmental report" data-fill' not in page
    assert "spec-fill.js" in page
    story = signed_in.get(f"/specs/sets/{set_id}/story").get_data(as_text=True)
    assert "spec-fill.js" in story


def test_more_same_words():
    for a, b in [("(1.21 mm), minimum", "1.21 mm, minimum"), ("ASTM A615/A615M, (Grade 420)", "ASTM A615/A615M (Grade 420)"),
                 ("and the following Procedures:", "and the following Procedures")]:
        assert same_words(a) == same_words(b), (a, b)


def test_choice_labels():
    from app.specs_questions import choice_label

    assert str(choice_label("or BS EN 450-1")) == '<span class="spec-pill-join">…or</span> BS EN 450-1'
    assert str(choice_label(". A computer system shall be available")) == "A computer system shall be available"
    assert "Nothing more" in str(choice_label("."))
    assert str(choice_label("Orange <b>")) == "Orange &lt;b&gt;"
    assert str(choice_label("and/or sealant")) == '<span class="spec-pill-join">…and/or</span> sealant'


def test_the_library_adds_answers_beyond_the_masters(app, signed_in):
    from app import specs_questions

    with app.app_context():
        specs_questions.save_definitions([dict(QUESTIONS[3], more_choices=[
            {"choice": "0.45", "why": "already there"},
            {"choice": "0.50", "why": "BS 8500-1 Table A.4"},
            {"choice": "0.30", "kinds": ["03A"], "why": "British only"},
            {"choice": "0.55", "why": "ACI 318", "checked": "ACI 318M-19 Table 19.3.2.1"},
        ])])
        assert specs_questions.packed()  # the library file carries them
        assert [m["choice"] for m in next(q for q in specs_questions.packed() if q["key"] == "opt_wc")["more_choices"]] == ["0.45", "0.50", "0.30", "0.55"]
    set_id, qs = _asked(app, signed_in)
    q = qs["opt_wc"]
    # Added after the master's own, once, and only for the kinds named (this is 15A).
    assert q["choices"] == ["0.40", "0.35", "0.45", "0.50", "0.55"]
    assert q["added"] == {"0.50": {"why": "BS 8500-1 Table A.4", "checked": ""},
                          "0.55": {"why": "ACI 318", "checked": "ACI 318M-19 Table 19.3.2.1"}}
    page = signed_in.get(f"/specs/sets/{set_id}/details").get_data(as_text=True)
    assert "spec-added-chip" in page and "BS 8500-1 Table A.4" in page
    # The chip tells a choice checked in a code we hold from one not checked.
    assert "added · not checked" in page and "added · in code" in page
    assert "checked in the code: ACI 318M-19 Table 19.3.2.1" in page
