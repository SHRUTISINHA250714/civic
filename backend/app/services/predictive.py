"""
Forecasts and delay risk, learnt from ~1.2 million real BBMP complaints.

Everything here is read from ml_models/grievance_history.json, which
backend/scripts/build_history.py builds from the public dataset together with its accuracy
on data it was not built from. There is no model to load, and nothing is invented: if the
dataset cannot answer a question (such as how many hours a repair took), neither does this.
"""
import json
import os
import re
from datetime import datetime, timedelta
from functools import lru_cache
from typing import Any, Dict, List, Optional

from backend.app.core.clock import now_ist

HISTORY_PATH = os.path.join(os.path.dirname(__file__), "..", "ml_models", "grievance_history.json")
SLA_TARGET_HOURS = {"Critical": 24, "High": 48, "Medium": 72, "Low": 120}

# First match wins, so the more specific words come first.
KIND_WORDS = [
    ("Street lights", ("streetlight", "street light")),
    ("Animals", ("animal",)),
    ("Drains", ("drain", "sewage", "sewer", "manhole", "waterlogging")),
    ("Garbage", ("garbage", "waste", "dumping", "smell")),
    ("Roads", ("road", "pothole", "footpath", "debris")),
    ("Trees & parks", ("tree", "park", "lake")),
]


@lru_cache(maxsize=1)
def history() -> Dict[str, Any]:
    with open(HISTORY_PATH, encoding="utf-8") as handle:
        return json.load(handle)


def _plain(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", re.sub(r"\bward\b", "", name.lower()))


@lru_cache(maxsize=1)
def _wards_by_length() -> List[tuple]:
    pairs = [(_plain(w["ward"]), w) for w in history()["wards"]]
    return sorted((p for p in pairs if len(p[0]) >= 5), key=lambda p: -len(p[0]))


def find_ward(address: Optional[str]) -> Optional[dict]:
    """The known ward named in an address, if any (the longest match wins)."""
    text = _plain(address or "")
    return next((ward for key, ward in _wards_by_length() if key in text), None)


def kind_of(category: str) -> str:
    text = category.lower()
    return next((kind for kind, words in KIND_WORDS if any(w in text for w in words)), "Other")


def delay_risk_pct(category: str, address: Optional[str] = None) -> float:
    """How often complaints like this one were still open 30+ days after being filed, in percent."""
    kind, ward = kind_of(category), find_ward(address)
    delay = history()["delay"]
    rate = delay["by_zone"].get(kind, {}).get(ward["zone"]) if ward else None
    return round(100 * (delay["by_kind"][kind] if rate is None else rate), 1)


def estimate(category: str, address: Optional[str] = None, priority: str = "Medium") -> Dict[str, Any]:
    kind, ward = kind_of(category), find_ward(address)
    risk = delay_risk_pct(category, address)
    reasons = [f"{kind}: {round(100 * history()['delay']['by_kind'][kind], 1)}% of past complaints "
               "across the city were still open after 30 days"]
    if ward:
        reasons.append(f"{ward['zone']} zone: {risk}% for the same kind of issue")
        if ward["change_pct"] >= 25:
            reasons.append(f"{ward['ward']} is getting {ward['change_pct']:.0f}% more complaints than a year earlier")
    return {
        "category": category, "kind": kind, "ward": ward["ward"] if ward else None,
        "zone": ward["zone"] if ward else None, "priority": priority,
        "long_delay_pct": risk,
        "risk_level": "High" if risk >= 25 else "Medium" if risk >= 10 else "Low",
        "sla_target_hours": SLA_TARGET_HOURS.get(priority, 72),
        "reasons": reasons,
    }


def volume_forecast(days: int = 14) -> List[Dict[str, Any]]:
    data = history()
    margin = data["volume_check"]["error_pct"] / 100
    today: datetime = now_ist()
    result = []
    for ahead in range(1, days + 1):
        day = today + timedelta(days=ahead)
        by_issue = dict(zip(data["groups"], data["weekday_volume"][day.weekday()]))
        total = sum(by_issue.values())
        result.append({
            "date": day.strftime("%d %b"), "total": round(total),
            "low": round(total * (1 - margin)), "high": round(total * (1 + margin)), "by_issue": by_issue,
        })
    return result


def wards_to_watch(limit: int = 12) -> List[Dict[str, Any]]:
    """Wards adding the most complaints compared with the same three months a year earlier."""
    rising = [w for w in history()["wards"] if w["change_pct"] >= 10]
    rising.sort(key=lambda w: w["last_90_days"] - w["same_period_last_year"], reverse=True)
    return rising[:limit]


def overview() -> Dict[str, Any]:
    data = history()
    forecast = volume_forecast()
    return {
        "source": data["source"],
        "forecast": forecast,
        "forecast_total": sum(day["total"] for day in forecast),
        "forecast_by_issue": {g: round(sum(day["by_issue"][g] for day in forecast)) for g in data["groups"]},
        "volume_check": data["volume_check"],
        "wards": wards_to_watch(),
        "ward_names": sorted(w["ward"] for w in data["wards"]),
        "delay_by_kind": {kind: round(100 * rate, 1) for kind, rate in data["delay"]["by_kind"].items()},
        "delay_check": data["delay"]["check"],
    }
