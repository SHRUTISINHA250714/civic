"""
Turns the public BBMP grievance dataset (citizen-grievances.csv, ~1.2 million real complaints)
into the small JSON file the forecasts are served from. Run from the repository root when a
newer export is available:

    python backend/scripts/build_history.py citizen-grievances.csv

Three things are learnt from it:
  1. Daily volume: the average of the last four same weekdays. ("Same date last year, scaled by
     growth" was tried too and was far worse on past data: 45% error against 16%.)
  2. Ward demand: which wards are rising compared with the same three months last year.
  3. Delay risk: how often a kind of complaint is still open 30+ days after it was filed.

Volume and delay risk are both checked on data they were not built from; the scores are saved
alongside and shown in the admin dashboard.
"""
import csv
import json
import os
import sys
from collections import Counter, defaultdict
from datetime import date, timedelta

OUTPUT = os.path.join(os.path.dirname(__file__), "..", "app", "ml_models", "grievance_history.json")

GROUPS = ["Street lights", "Garbage", "Roads", "Trees & parks", "Drains", "Animals", "Health", "Other"]
OPEN = {"Registered", "In Progress", "ReOpen", "Long Term Solution"}
DONE = {"Closed", "Resolved"}
DRAIN_WORDS = ("drain", "water stagnation", "sewage", "manhole")


def group_of(category: str, sub: str) -> str:
    c, s = category.lower(), sub.lower()
    if any(w in s for w in DRAIN_WORDS) or "drain" in c:
        return "Drains"
    if c.startswith("electrical"):
        return "Street lights"
    if "garbage" in c:
        return "Garbage"
    if c.startswith("road"):
        return "Roads"
    if c.startswith("forest") or c.startswith("park"):
        return "Trees & parks"
    if c.startswith("veterinary"):
        return "Animals"
    if c.startswith("health"):
        return "Health"
    return "Other"


def load(path):
    rows = []
    with open(path, encoding="utf-8", errors="replace") as handle:
        for r in csv.DictReader(handle):
            try:
                day = date.fromisoformat(r["Grievance Date"][:10])
            except ValueError:
                continue
            # The export contains a few impossible dates (1900 and 2048).
            if date(2020, 1, 1) <= day <= date.today():
                rows.append((day, group_of(r["Category"], r["Sub Category"]), r["Zone Name"].strip(),
                             r["Ward Name"].strip(), r["Grievance Status"].strip()))
    return rows


def total(series, start, days):
    return sum(series.get(start + timedelta(d), 0) for d in range(days))


def predict(series, origin, target):
    """Volume on `target`, using only data up to `origin`: the mean of the last four same weekdays."""
    last = origin - timedelta((origin.weekday() - target.weekday()) % 7)
    return sum(series.get(last - timedelta(7 * k), 0) for k in range(4)) / 4


def check_volume(series, end, lead):
    """14-day totals forecast `lead` days ahead over the past year, against what really happened."""
    errors = []
    for back in range(24):
        start = end - timedelta(13 + 14 * back)
        actual = total(series, start, 14)
        expected = sum(predict(series, start - timedelta(lead), start + timedelta(d)) for d in range(14))
        errors.append(abs(expected - actual) / actual)
    return {"windows": len(errors), "lead_days": lead, "error_pct": round(100 * sum(errors) / len(errors), 1)}


def delay_rates(rows, start, end):
    """Share still open, by kind of issue and by kind + zone (small cells pulled towards the kind's rate)."""
    kind, cell = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0])
    for day, group, zone, _, status in rows:
        if start <= day <= end and status in OPEN | DONE:
            for bucket in (kind[group], cell[(group, zone)]):
                bucket[0] += status in OPEN
                bucket[1] += 1
    by_kind = {g: o / n for g, (o, n) in kind.items()}
    by_cell = {k: (o + 50 * by_kind[k[0]]) / (n + 50) for k, (o, n) in cell.items()}
    return by_kind, by_cell


def check_delay(rows, by_kind, by_cell, start, end):
    """ROC AUC on complaints filed after the period the rates came from (0.5 is a coin toss)."""
    scored = Counter()
    for day, group, zone, _, status in rows:
        if start <= day <= end and status in OPEN | DONE:
            scored[(by_cell.get((group, zone), by_kind.get(group, 0)), status in OPEN)] += 1
    positives = sum(n for (_, late), n in scored.items() if late)
    negatives = sum(n for (_, late), n in scored.items() if not late)
    wins, below = 0.0, 0
    for score in sorted({s for s, _ in scored}):
        late, on_time = scored[(score, True)], scored[(score, False)]
        wins += late * (below + on_time / 2)
        below += on_time
    return {"complaints": positives + negatives, "auc": round(wins / (positives * negatives), 3),
            "still_open_pct": round(100 * positives / (positives + negatives), 1)}


def main(path):
    rows = load(path)
    counts = Counter(r[0] for r in rows)
    end = max(day for day, n in counts.items() if n > 200)  # ignore a partial last day
    rows = [r for r in rows if r[0] <= end]

    daily = {g: Counter() for g in GROUPS}
    for day, group, *_ in rows:
        daily[group][day] += 1
    everything = Counter(r[0] for r in rows)

    # One row per weekday (Monday first), one column per group.
    monday = end + timedelta(7 - end.weekday())
    weekday_volume = [[round(predict(daily[g], end, monday + timedelta(d)), 1) for g in GROUPS] for d in range(7)]

    recent_from, year_from = end - timedelta(89), end - timedelta(89 + 364)
    wards = defaultdict(lambda: {"recent": 0, "before": 0, "kinds": Counter(), "zones": Counter()})
    for day, group, zone, ward, _ in rows:
        if not ward or day < year_from:
            continue
        w = wards[ward]
        if day >= recent_from:
            w["recent"] += 1
            w["kinds"][group] += 1
            w["zones"][zone] += 1
        elif day < year_from + timedelta(90):
            w["before"] += 1
    ward_list = [
        {"ward": name, "zone": w["zones"].most_common(1)[0][0], "last_90_days": w["recent"],
         "same_period_last_year": w["before"],
         "change_pct": round(100 * (w["recent"] / w["before"] - 1), 1),
         "top_issue": w["kinds"].most_common(1)[0][0],
         "top_issue_share_pct": round(100 * w["kinds"].most_common(1)[0][1] / w["recent"])}
        # Wards were redrawn during this period: only compare those with a real year-ago baseline.
        for name, w in wards.items() if w["recent"] >= 150 and w["before"] >= 75
    ]
    ward_list.sort(key=lambda w: w["last_90_days"], reverse=True)

    # Older complaints teach the rates; newer ones (all at least 30 days old) test them.
    held_out = check_delay(rows, *delay_rates(rows, end - timedelta(365), end - timedelta(121)),
                           end - timedelta(120), end - timedelta(30))
    by_kind, by_cell = delay_rates(rows, end - timedelta(365), end - timedelta(30))
    cells = defaultdict(dict)
    for (group, zone), rate in by_cell.items():
        if zone:
            cells[group][zone] = round(rate, 4)

    result = {
        "source": {"name": "BBMP citizen grievances", "records": len(rows),
                   "from": min(r[0] for r in rows).isoformat(), "to": end.isoformat()},
        "groups": GROUPS,
        "weekday_volume": weekday_volume,
        "volume_check": check_volume(everything, end, lead=126),
        "wards": ward_list,
        "delay": {"by_kind": {g: round(r, 4) for g, r in by_kind.items()}, "by_zone": cells, "check": held_out},
    }
    with open(OUTPUT, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(result, handle, ensure_ascii=False, separators=(",", ":"))
    print(json.dumps({k: result[k] for k in ("source", "volume_check")}, indent=1))
    print("delay", json.dumps(result["delay"]["by_kind"]), held_out)
    print(len(ward_list), "wards; top:", ward_list[:4])
    print("fastest rising:", sorted(ward_list, key=lambda w: -w["change_pct"])[:4])
    print(f"{os.path.getsize(OUTPUT) / 1024:.0f} KB")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "citizen-grievances.csv")
