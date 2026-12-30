"""The simulation's ways of working: arrivals, berth order, night berthing, tides, shifts, the gate, dual cycling."""

from app import marine_sim

BASE = marine_sim.vocab("container")["defaults"]


def run(**change):
    return marine_sim.run(7, {**BASE, **change}, detail=False)["kpis"]


def test_the_choices_are_kept_and_unknown_values_fall_back():
    p = marine_sim.clean({**BASE, "shifts": "hot", "gate_pattern": "nonsense"})
    assert p["shifts"] == "hot" and p["gate_pattern"] == "peaks" and p["arrivals"] == "windows"


def test_booked_gate_slots_shorten_the_peak_queue():
    assert run(gate_pattern="appointments")["gate_backlog"] <= run(gate_pattern="peaks")["gate_backlog"]


def test_hot_seat_changes_and_dual_cycling_do_not_slow_the_ships():
    base = run()
    assert run(shifts="hot")["mean_service"] <= base["mean_service"]
    assert run(dual_cycling="yes")["mean_service"] <= base["mean_service"]


def test_daylight_only_berthing_and_tides_make_ships_wait():
    base = run()
    night = run(night_berthing="no")
    assert night["waited_night"] > 0 and night["mean_wait"] >= base["mean_wait"]
    tide = run(tide_share=100)
    assert tide["waited_tide"] > 0 and tide["mean_wait"] >= base["mean_wait"]


def test_practices_try_every_other_choice_and_changes_name_them():
    r = marine_sim.assess(7, BASE, detail=False)
    tried = {(x["key"], x["value"]) for x in r["practices"]}
    expected = {(k, v) for k, _, options, default, _ in marine_sim.CHOICES for v, _ in options if v != default}
    assert tried == expected
    words = marine_sim.changes(BASE, {**BASE, "shifts": "hot"})
    assert any("Shifts" in w and "Hot-seat" in w for w in words)
