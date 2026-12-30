"""The lifecycle's answers to an issue beyond fix, close and wait: a quick repair, fixing it better,
and the best-value answer the page recommends."""

import pytest

from app import marine_life


@pytest.fixture()
def berth(app, signed_in):
    answer = signed_in.post("/marinetwin/demo")
    demo = answer.headers["Location"]
    with app.app_context():
        from app.db import query, query_one
        asset_id = int(demo.rstrip("/").split("/")[-1])
        asset = query_one("SELECT * FROM marine_assets WHERE id = ?", (asset_id,))
        elements = query("SELECT * FROM marine_elements WHERE asset_id = ?", (asset_id,))
    return demo, asset, [dict(e) for e in elements]


def _first_issue(asset, elements, kinds=("fender", "wall", "deck")):
    """The first issue on a part of one of ``kinds``, waiting on any other until then."""
    choices = []
    run = marine_life.run(asset, elements, "game", choices)
    while run["pending"]:
        issue = run["pending"][0]
        if issue["kind"] in kinds:
            return run, issue, choices
        choices.append([issue["id"], "wait", issue["m"]])
        run = marine_life.run(asset, elements, "game", choices)
    pytest.fail("no issue on a fender, the wall or the deck")


def test_an_issue_offers_a_quick_and_a_better_repair_with_best_value_advice(berth):
    _, asset, elements = berth
    _, issue, before = _first_issue(asset, elements)
    o = issue["options"]
    assert {"fix", "close", "wait"} <= set(o)
    assert "quick" in o or "better" in o
    if "quick" in o:
        assert o["quick"]["days"] <= o["fix"]["days"] and o["quick"]["buys"] > 0
    if "better" in o and o["fix"]["price"]:
        assert o["better"]["price"] > o["fix"]["price"]
    advice = issue["advice"]
    assert advice["act"] in ("quick", "fix", "better", "wait") and advice["why"]
    assert advice["act"] == "wait" or advice["est"][advice["act"]] == min(advice["est"].values())


def test_every_answer_is_played_and_logged(berth):
    _, asset, elements = berth
    for act in ("quick", "better", "fix"):
        _, issue, before = _first_issue(asset, elements)
        if act not in issue["options"]:
            continue
        after = marine_life.run(asset, elements, "game", before + [[issue["id"], act, issue["m"]]])
        fixed = [e for e in after["events"] if e.get("issue") == issue["id"] and e["kind"] == "fix"]
        assert fixed and fixed[0]["how"] == act
        key = {"quick": "quick_fixes", "better": "better_fixes", "fix": "fixes"}[act]
        if after["finished"]:
            assert after["totals"][key] >= 1


def test_a_quick_repair_comes_back_sooner_than_a_better_one(berth):
    _, asset, elements = berth
    _, issue, before = _first_issue(asset, elements)
    if not {"quick", "better"} <= set(issue["options"]):
        pytest.skip("this issue has no quick and better repair")

    def back(act):
        choices = before + [[issue["id"], act, issue["m"]]]
        run = marine_life.run(asset, elements, "game", choices)
        # Wait on everything else, so only this part's story matters.
        while run["pending"]:
            nxt = run["pending"][0]
            if nxt["part"] == issue["part"]:
                return nxt["m"]
            choices.append([nxt["id"], "wait", nxt["m"]])
            run = marine_life.run(asset, elements, "game", choices)
        return run["months"]

    assert back("quick") < back("better")


def test_best_value_costs_no_more_than_fixing_as_you_go(berth):
    _, asset, elements = berth
    both = marine_life.compare(asset, elements)
    smart, fixing = both["smart"]["totals"], both["fix"]["totals"]
    assert both["smart"]["finished"] and both["smart"]["policy_name"] == "Best value"
    assert smart["quick_fixes"] + smart["better_fixes"] > 0
    assert smart["cost_moves"] <= fixing["cost_moves"] * 1.02


def test_the_lifecycle_page_shows_best_value(signed_in, berth):
    demo, _, _ = berth
    page = signed_in.get(demo + "/lifecycle").get_data(as_text=True)
    assert "Best value" in page
    run = signed_in.get(demo + "/lifecycle.json?policy=smart").get_json()
    assert run["policy"] == "smart" and run["finished"]


def test_a_berth_that_hardly_works_is_rebuilt_not_left_idle_for_years(berth):
    _, asset, elements = berth
    nothing = marine_life.run(asset, elements, "nothing")
    rebuilt = [e for e in nothing["events"] if e["kind"] == "condemned"]
    months = nothing["totals"]["rebuild_months"]
    # Outside the months a new quay is being built, the berth never works under the idle share for a year.
    building = {m for e in rebuilt for m in range(e["m"], e["m"] + months + 1)}
    run_ = 0
    for row in nothing["rows"]:
        if row[0] in building:
            run_ = 0
            continue
        run_ = run_ + 1 if row[1] < marine_life.IDLE_SHARE else 0
        assert run_ <= marine_life.IDLE_MONTHS


def test_out_of_hours_costs_more_but_loses_fewer_moves(berth):
    _, asset, elements = berth
    _, issue, before = _first_issue(asset, elements)
    o = issue["options"]
    assert "night" in o
    if o["fix"]["price"]:
        assert o["night"]["price"] > o["fix"]["price"]
    assert o["night"]["lost_moves"] < o["fix"]["lost_moves"] or o["fix"]["lost_moves"] == 0
    after = marine_life.run(asset, elements, "game", before + [[issue["id"], "night", issue["m"]]])
    done = [e for e in after["events"] if e.get("issue") == issue["id"] and e["kind"] == "fix"]
    assert done and done[0]["how"] == "night" and "out of hours" in done[0]["text"]


def test_fix_all_like_it_mends_the_others_at_a_bundle_price(berth):
    _, asset, elements = berth
    choices = []
    run = marine_life.run(asset, elements, "game", choices)
    # Wait on everything until an issue offers to fix the others like it.
    while run["pending"] and "all" not in run["pending"][0]["options"]:
        issue = run["pending"][0]
        choices.append([issue["id"], "wait", issue["m"]])
        run = marine_life.run(asset, elements, "game", choices)
    if not run["pending"]:
        pytest.skip("no issue with others like it on this berth")
    issue = run["pending"][0]
    bundle = issue["options"]["all"]
    assert bundle["count"] >= 2 and bundle["names"]
    choices.append([issue["id"], "all", issue["m"]])
    after = marine_life.run(asset, elements, "game", choices)
    # Other issues raised the same month are answered too, so the month is played.
    while after["pending"] and after["done"] <= issue["m"]:
        nxt = after["pending"][0]
        choices.append([nxt["id"], "wait", nxt["m"]])
        after = marine_life.run(asset, elements, "game", choices)
    mended = {e["part"] for e in after["events"] if e["m"] == issue["m"] and e.get("how") == "bundle"}
    assert len(mended) == bundle["count"]


def test_the_structure_step_offers_ways_to_mend_what_it_flags(signed_in, berth):
    demo, _, _ = berth
    page = signed_in.get(demo).get_data(as_text=True)
    assert "Ways to do it" in page and "Fix like for like" in page and "Watch it closer" in page and "Best value" in page


def test_element_options_watch_a_warning_and_mend_a_critical():
    rates = marine_life.rates_for("container")
    warn = marine_life.element_options("fender", "warning", rates, 8, 50, "containers")
    crit = marine_life.element_options("fender", "critical", rates, 8, 50, "containers")
    assert warn["best"] == "watch" and crit["best"] in ("fix", "quick", "better", "night")
    assert {r["act"] for r in crit["rows"]} >= {"fix", "quick", "better", "night", "watch"}
    assert marine_life.element_options("crane_rail", "critical", rates, 8, 50)["best"] == "fix"
    assert marine_life.element_options("ladder", "critical", rates, 8, 50) is None


def test_operations_actions_carry_ways_to_handle_them(signed_in, berth):
    demo, _, _ = berth
    page = signed_in.get(demo + "/operations").get_data(as_text=True)
    assert "Ways to handle it" in page and "Shift each ship" in page


def test_each_risk_offers_ways_to_meet_it(signed_in, berth):
    from app import marine_risk
    demo, _, _ = berth
    page = signed_in.get(demo + "/risks").get_data(as_text=True)
    assert "Ways to meet it" in page and "Accept and recover" in page and "Insure the damage" in page
    blind = {"total": 1_000_000, "repair": 400_000, "lost_value": 600_000}
    known = {"total": 300_000}
    e = marine_risk.event_for("great_storm")
    out = marine_risk.responses(e, blind, known, 1 / 25, 50, {})
    by = {o["key"]: o for o in out}
    assert by["accept"]["left"] == 2_000_000 and by["early"]["left"] == 600_000
    assert by["insure"]["upfront"] == round(2 * 400_000 * 1.3)
    assert by["early"]["best"] and sum(o["best"] for o in out) == 1


def test_sensors_plan_offers_ways_to_pay(signed_in, berth):
    from app import marine_plan
    demo, _, _ = berth
    page = signed_in.get(demo + "/plan").get_data(as_text=True)
    assert "Ways to pay for it" in page and "Rent it as a service" in page
    cost = {"rate": 0.08, "pv": 1_000_000, "capex": 600_000}
    gain = {"pv": 5_000_000, "per_year_in_life": 300_000}
    out = {o["key"]: o for o in marine_plan.funding(cost, gain, 50)}
    assert out["service"]["upfront"] == 0 and out["service"]["cost_pv"] == 1_200_000
    assert out["phased"]["upfront"] == 300_000 and out["phased"]["cost_pv"] < 1_000_000
    assert out["phased"]["gain_pv"] < 5_000_000
    assert sum(o["best"] for o in out.values()) == 1
