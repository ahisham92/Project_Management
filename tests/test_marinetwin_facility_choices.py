"""Choices on the Facility step: renewing the equipment and cutting the carbon."""

import pytest

from app import marine_facility


@pytest.fixture()
def demo(signed_in):
    return signed_in.post("/marinetwin/demo").headers["Location"]


def _asset(kind="container", since="2008-01-01"):
    return {"id": 1, "terminal_type": kind, "commissioned": since}


def test_renewals_offer_ways_for_every_kind_and_mark_one():
    rows = marine_facility.renewals(_asset())
    assert rows and all(sum(o["best"] for o in r["options"]) == 1 for r in rows)
    tractors = next(r for r in rows if r["prefix"] == "TT")
    keys = {o["key"] for o in tractors["options"]}
    assert {"replace", "electric"} <= keys
    best = tractors["best"]
    assert best["a_year"] == min(o["a_year"] for o in tractors["options"])


def test_young_equipment_does_not_offer_running_on():
    rows = marine_facility.renewals(_asset(since="2025-01-01"))
    cranes = next(r for r in rows if r["prefix"] == "STS")
    assert "run_on" not in {o["key"] for o in cranes["options"]}


def test_carbon_levers_sorted_by_cost_per_tonne():
    out = marine_facility.levers(_asset())
    costs = [o["per_t"] for o in out]
    assert costs == sorted(costs) and out[0].get("best")
    assert {"solar", "ppa", "lighting"} <= {o["key"] for o in out}


def test_facility_pages_show_the_choices(signed_in, demo):
    assert "Renewal choices" in signed_in.get(demo + "/equipment").get_data(as_text=True)
    assert "Ways to cut the carbon" in signed_in.get(demo + "/carbon").get_data(as_text=True)
