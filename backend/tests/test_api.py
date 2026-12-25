"""
API behaviour tests. They write to the database, so they refuse to run against anything
but a local one:

    DATABASE_URL=postgresql://user@localhost:5432/civic_test python -m pytest backend/tests
"""
import io
import json
import os
import random
from datetime import datetime, timedelta
from unittest.mock import patch

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from backend.app.core.config import settings

if not any(host in settings.SQLALCHEMY_DATABASE_URI for host in ("@localhost", "@127.0.0.1")):
    pytest.exit("Set DATABASE_URL to a local test database first.", returncode=2)

from backend.app.core.database import SessionLocal
from backend.app.main import app
from backend.app.models.complaint import Complaint, Notification
from backend.app.models.department import Department
from backend.app.models.system import MediaFile, RateLimit, ScheduledJob
from backend.app.services import email as mailer
from backend.app.services import predictive
from backend.app.services.ai import classify_complaint_structured

API = "/api/v1"
MATCH = ("MATCH", 0.95, "Potholes & Damaged Roads", "A pothole.")
MISMATCH = ("MISMATCH", 0.95, "Sofa", "Indoor furniture.")
VISION = "backend.app.services.evidence.evaluate_semantic_match"

client = TestClient(app)


@pytest.fixture(autouse=True)
def fresh_limits():
    with SessionLocal() as db:
        db.query(RateLimit).delete()
        db.commit()


def login(email, password):
    reply = client.post(f"{API}/auth/login", data={"username": email, "password": password})
    assert reply.status_code == 200, reply.text
    return {"Authorization": f"Bearer {reply.json()['access_token']}"}


@pytest.fixture(scope="module")
def citizen():
    return login("citizen@gmail.com", "citizenpassword")


@pytest.fixture(scope="module")
def admin():
    return login("admin@civicai.gov.in", "adminpassword")


@pytest.fixture(scope="module")
def officer():
    return login("officer.bbmp@civicai.gov.in", "officerpassword")


@pytest.fixture(scope="module")
def neighbour():
    email = f"neighbour{random.random()}@example.com"
    made = client.post(f"{API}/auth/register", json={"name": "Neighbour", "email": email, "password": "long-enough"})
    assert made.status_code in (200, 201), made.text
    return login(email, "long-enough")


def photo():
    pixels = np.random.randint(0, 255, (400, 400, 3), dtype=np.uint8)
    out = io.BytesIO()
    Image.fromarray(pixels).save(out, "JPEG")
    return ("photo.jpg", out.getvalue(), "image/jpeg")


def report(headers, lat=None, verdict=MATCH, description="Deep pothole on the main road near the bus stop", **extra):
    form = {"description": description, "location_latitude": lat or random.uniform(13.2, 14.0),
            "location_longitude": 77.6, "location_address": "Bellandur, Bengaluru", **extra}
    with patch(VISION, return_value=verdict):
        return client.post(f"{API}/complaints", data=form, files={"file": photo()}, headers=headers)


# ── Accounts ──────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("role", ["Officer", "Admin"])
def test_nobody_can_register_as_staff(role):
    reply = client.post(f"{API}/auth/register", json={
        "name": "X", "email": f"x{random.random()}@example.com", "password": "long-enough", "role_name": role})
    assert reply.status_code == 403


def test_short_passwords_are_refused():
    reply = client.post(f"{API}/auth/register", json={"name": "X", "email": "short@example.com", "password": "123"})
    assert reply.status_code == 422


def test_password_guessing_is_limited():
    codes = [client.post(f"{API}/auth/login", data={"username": "guess@example.com", "password": "no"}).status_code
             for _ in range(12)]
    assert codes[0] in (400, 401) and codes[-1] == 429


def test_only_admins_create_officers(admin, citizen):
    body = {"name": "New Officer", "email": f"o{random.random()}@example.com", "password": "long-enough",
            "department_id": 1}
    assert client.post(f"{API}/admin-control/officers", json=body, headers=citizen).status_code == 403
    made = client.post(f"{API}/admin-control/officers", json=body, headers=admin)
    assert made.status_code == 201, made.text
    login(body["email"], "long-enough")


# ── Complaints ────────────────────────────────────────────────────────────────
def test_report_stores_an_embedding_and_a_clean_photo(citizen):
    made = report(citizen)
    assert made.status_code == 201, made.text
    with SessionLocal() as db:
        assert len(db.get(Complaint, made.json()["id"]).embedding) == 384 * 2
    url = made.json()["images"][0]["image_url"]
    picture = client.get(f"{API}/complaints/media-stream/{url.rsplit('/', 1)[1]}")
    assert picture.status_code == 200 and "immutable" in picture.headers["cache-control"]
    assert not Image.open(io.BytesIO(picture.content)).getexif()
    assert client.get(url).content == picture.content  # older links
    part = client.get(url, headers={"Range": "bytes=0-9"})
    assert part.status_code == 206 and part.content == picture.content[:10]


def test_photos_can_live_in_the_database(citizen):
    with patch.object(settings, "STORAGE_BACKEND", "database"):
        made = report(citizen)
    name = made.json()["images"][0]["image_url"].rsplit("/", 1)[1]
    assert not os.path.exists(os.path.join(settings.UPLOAD_DIR, name))
    with SessionLocal() as db:
        assert db.get(MediaFile, name).size > 0
    assert client.get(f"{API}/complaints/media-stream/{name}").status_code == 200


def test_mismatched_photo_needs_confirmation_then_goes_to_an_officer(citizen):
    assert report(citizen, verdict=MISMATCH).status_code == 400
    made = report(citizen, verdict=MISMATCH, confirm_mismatch="true")
    assert made.status_code == 201, made.text
    assert made.json()["evidence_check"]["verification_decision"] == "MANUAL_REVIEW"


def test_unreadable_photo_is_refused(citizen):
    reply = client.post(f"{API}/complaints", headers=citizen, files={"file": ("a.jpg", b"not a photo", "image/jpeg")},
                        data={"description": "Pothole", "location_latitude": 13, "location_longitude": 77})
    assert reply.status_code == 400
    reply = client.post(f"{API}/complaints", headers=citizen, files={"file": ("a.html", b"<script>", "text/html")},
                        data={"description": "Pothole", "location_latitude": 13, "location_longitude": 77})
    assert reply.status_code == 400


def test_neighbours_report_is_linked_even_under_a_related_category(citizen, neighbour):
    lat = random.uniform(14.1, 14.9)
    categories = {c["name"]: c["id"] for d in client.get(f"{API}/complaints/departments-categories").json()
                  for c in d["categories"]}
    first, second = [categories[n] for n in ("Potholes & Damaged Roads", "Road Damage") if n in categories] or (None, None)
    parent = report(citizen, lat, category_id=first).json()
    check = client.post(f"{API}/complaints/check-duplicate", headers=neighbour, data={
        "latitude": lat, "longitude": 77.6, "category_name": "Road Damage",
        "description": "Deep pothole on the main road near the bus stop"}).json()
    assert check["is_duplicate"] and check["duplicate_of_id"] == parent["id"]

    child = report(neighbour, lat, category_id=second, duplicate_of_id=parent["id"]).json()
    assert child["is_duplicate"] and child["parent_complaint_id"] == parent["id"] and child["impact_count"] == 2
    # The neighbour may open the complaint they are linked to.
    assert client.get(f"{API}/complaints/{parent['id']}", headers=neighbour).status_code == 200


def test_similar_wording_asks_the_citizen_instead_of_deciding(citizen, neighbour):
    lat = random.uniform(18, 18.9)
    parent = report(citizen, lat, description="Dead dog lying on the main road, please remove the dead animal").json()
    text = "Stray dog died on the road and nobody has removed it"
    check = client.post(f"{API}/complaints/check-duplicate", headers=neighbour, data={
        "latitude": lat, "longitude": 77.6, "category_name": parent["category_name"], "description": text}).json()
    assert check["possible_duplicate"] and not check["is_duplicate"] and check["duplicate_of_id"] == parent["id"]
    own = report(neighbour, lat, description=text, separate_issue="true").json()
    assert not own["is_duplicate"] and own["evidence_check"]["verification_decision"] != "MANUAL_REVIEW"


def test_cannot_join_a_faraway_complaint_to_read_it(citizen, neighbour):
    victim = report(citizen, 19.5).json()
    mine = report(neighbour, 20.5, duplicate_of_id=victim["id"]).json()
    assert not mine["is_duplicate"]
    assert client.get(f"{API}/complaints/{victim['id']}", headers=neighbour).status_code == 403


def test_different_problem_at_the_same_place_is_not_a_duplicate(citizen, neighbour):
    lat = random.uniform(15.0, 15.9)
    report(citizen, lat)
    check = client.post(f"{API}/complaints/check-duplicate", headers=neighbour, data={
        "latitude": lat, "longitude": 77.6, "category_name": "Damaged Streetlights",
        "description": "Street light is not working, the lane is dark"}).json()
    assert not check["is_duplicate"]


def test_list_is_paged_light_and_private(citizen, neighbour):
    mine = report(neighbour, description="Garbage piled up beside the park gate").json()
    page = client.get(f"{API}/complaints?page_size=5", headers=citizen).json()
    assert len(page["items"]) == 5 and page["total"] == page["counts"]["all"] > 5
    assert "images" not in page["items"][0]
    again = client.get(f"{API}/complaints?page_size=5&page=2", headers=citizen).json()
    assert not {c["id"] for c in page["items"]} & {c["id"] for c in again["items"]}

    theirs = client.get(f"{API}/complaints?search=park gate&tab=open", headers=neighbour).json()
    assert [c["id"] for c in theirs["items"]] == [mine["id"]]
    assert client.get(f"{API}/complaints?search=100%25", headers=neighbour).json()["total"] == 0  # % is not a wildcard
    assert client.get(f"{API}/complaints/{mine['id']}", headers=citizen).status_code == 403
    assert client.get(f"{API}/complaints").status_code == 401


def test_nearby_never_names_anyone(citizen):
    lat = random.uniform(16, 17)
    made = report(citizen, lat).json()
    near = client.get(f"{API}/complaints/nearby?latitude={lat}&longitude=77.6&radius_meters=200", headers=citizen).json()
    assert [c["id"] for c in near] == [made["id"]]
    assert not {"citizen_name", "description", "original_description"} & set(near[0])
    far = client.get(f"{API}/complaints/nearby?latitude={lat + 0.01}&longitude=77.6&radius_meters=200", headers=citizen)
    assert far.json() == []


def test_officer_cannot_open_another_departments_complaint(citizen):
    made = report(citizen).json()
    bescom = login("officer.bescom@civicai.gov.in", "officerpassword")
    assert client.get(f"{API}/complaints/{made['id']}", headers=bescom).status_code == 403
    reply = client.put(f"{API}/complaints/{made['id']}/status", headers=bescom, json={"status": "Accepted"})
    assert reply.status_code == 403


# ── Voice ─────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("outcome,ok", [(("Pothole on my street", "groq"), True), (("", "no_speech"), False),
                                        (("", "unavailable"), False)])
def test_transcribe(citizen, outcome, ok):
    with patch("backend.app.routers.complaints.transcribe_audio", return_value=outcome):
        reply = client.post(f"{API}/complaints/transcribe", headers=citizen,
                            files={"audio_file": ("v.webm", b"\x1aE\xdf\xa3 audio", "audio/webm")})
    assert reply.status_code == 200
    assert reply.json()["ok"] is ok and bool(reply.json()["message"]) is not ok


def test_checked_transcript_is_not_transcribed_again(citizen):
    form = {"description": "Pothole near the school", "location_latitude": 17.5, "location_longitude": 77.6,
            "audio_transcribed": "true"}
    with patch(VISION, return_value=MATCH), patch("backend.app.routers.complaints.transcribe_audio") as speech:
        made = client.post(f"{API}/complaints", data=form, headers=citizen,
                           files={"file": photo(), "audio_file": ("v.webm", b"audio", "audio/webm")})
    assert made.status_code == 201, made.text
    speech.assert_not_called()
    assert made.json()["audio_url"].endswith(".webm") and made.json()["ai_prediction"]["transcription_used"]


# ── Dashboards, deadlines and notifications ───────────────────────────────────
def test_admin_totals_add_up(admin):
    data = client.get(f"{API}/dashboard/admin", headers=admin).json()
    c, sla = data["complaints"], data["sla_monitoring"]
    assert c["total"] == c["open"] + c["resolved"] + c["closed"]
    assert c["open"] == c["registered"] + c["accepted"] + c["in_progress"] + c["reopened"]
    assert c["open"] == sla["sla_normal"] + sla["sla_warning"] + sla["sla_breached"]
    assert sum(data["category_distribution"].values()) == c["total"]


@pytest.mark.parametrize("who", ["citizen", "officer", "admin"])
def test_dashboards_use_few_queries(who, request):
    from sqlalchemy import event
    from backend.app.core.database import engine
    headers = request.getfixturevalue(who)
    client.get(f"{API}/dashboard/{who}", headers=headers)
    seen = []
    event.listen(engine, "before_cursor_execute", lambda *a: seen.append(a[2]))
    assert client.get(f"{API}/dashboard/{who}", headers=headers).status_code == 200
    stats, seen[:] = len(seen), []
    client.get(f"{API}/complaints?page_size=50", headers=headers)
    assert stats <= 13 and len(seen) <= 6


def test_overdue_complaint_is_escalated_and_notified_once(citizen):
    made = report(citizen).json()
    with SessionLocal() as db:
        row = db.get(Complaint, made["id"])
        row.created_at, row.sla_deadline = datetime.utcnow() - timedelta(days=4), datetime.utcnow() - timedelta(days=3)
        db.query(ScheduledJob).delete()
        db.commit()
    before = client.get(f"{API}/notifications", headers=citizen).json()["unread"]
    client.get(f"{API}/dashboard/citizen", headers=citizen)  # runs the check, as it is due
    detail = client.get(f"{API}/complaints/{made['id']}", headers=citizen).json()
    assert detail["sla_status"] == "Breached" and detail["is_escalated"]

    def sent():
        with SessionLocal() as db:
            return db.query(Notification).filter(Notification.complaint_id == made["id"],
                                                 Notification.notification_type.like("SLA%")).count()
    first = sent()
    with SessionLocal() as db:
        db.query(ScheduledJob).delete()
        db.commit()
    client.get(f"{API}/dashboard/citizen", headers=citizen)
    assert first > 0 and sent() == first
    assert client.get(f"{API}/notifications", headers=citizen).json()["unread"] > before


def test_scheduled_check_needs_the_secret():
    url = f"{API}/dashboard/cron/sla-check"
    with patch.object(settings, "CRON_SECRET", None):
        assert client.get(url, headers={"Authorization": "Bearer "}).status_code == 401
    with patch.object(settings, "CRON_SECRET", "s3cret"):
        assert client.get(url).status_code == 401
        assert client.get(url, headers={"Authorization": "Bearer s3cret"}).status_code == 200


def test_forecast_is_from_history(admin):
    data = client.get(f"{API}/predictive/overview", headers=admin).json()
    assert len(data["forecast"]) == 14 and data["volume_check"]["error_pct"] < 25 and data["delay_check"]["auc"] > 0.8
    road = client.post(f"{API}/predictive/estimate", headers=admin, json={
        "category": "Potholes & Damaged Roads", "ward": "5th Main, Bellandur, Bengaluru", "priority": "High"}).json()
    assert road["ward"] == "Bellandur" and road["sla_target_hours"] == 48 and road["long_delay_pct"] > 20
    assert predictive.find_ward("Somewhere else entirely") is None


def test_health():
    assert client.get("/health").json()["status"] == "ok"


def test_every_category_has_the_intended_kind():
    names = {c["name"] for d in client.get(f"{API}/complaints/departments-categories").json() for c in d["categories"]}
    kinds = {n: predictive.kind_of(n) for n in names}
    assert kinds["Damaged Streetlights"] == "Street lights"
    assert kinds["Garbage Not Collected"] == "Garbage"
    assert kinds["Sewage Overflow & Gutter Water"] == "Drains"
    assert kinds["Stray Animal & Dead Animal Removal"] == "Animals"


ROUTING_CASES = json.load(open(os.path.join(os.path.dirname(__file__), "routing_cases.json"), encoding="utf-8"))


@pytest.mark.parametrize("text,department", ROUTING_CASES)
def test_complaints_reach_the_right_department(text, department):
    result = classify_complaint_structured(text)
    assert department in (result["agency"], result["secondary_agency"]), result


# ── Closing, inactive officers and email ─────────────────────────────────────
@pytest.fixture
def new_officer(admin):
    """A fresh BBMP officer: (headers, officer id, email)."""
    email = f"officer{random.random()}@example.com"
    with SessionLocal() as db:
        department = db.query(Department).filter(Department.code == "BBMP").one().id
    made = client.post(f"{API}/admin-control/officers", headers=admin, json={
        "name": "New Officer", "email": email, "password": "long-enough", "department_id": department})
    assert made.status_code == 201, made.text
    yield login(email, "long-enough"), made.json()["id"], email
    set_officer(admin, made.json()["id"], "Inactive")


def set_officer(admin, officer_id, status):
    reply = client.put(f"{API}/admin-control/officers/{officer_id}/status", headers=admin, json={"status": status})
    assert reply.status_code == 200, reply.text
    return reply.json()["message"]


def set_status(headers, complaint_id, status):
    return client.put(f"{API}/complaints/{complaint_id}/status", headers=headers, json={"status": status}).status_code


def give(complaint_id, officer_id):
    with SessionLocal() as db:
        db.get(Complaint, complaint_id).assigned_officer_id = officer_id
        db.commit()


def test_officer_can_never_close_a_complaint(citizen, new_officer):
    headers, officer_id, _ = new_officer
    complaint = report(citizen).json()["id"]
    give(complaint, officer_id)
    for step in ("Accepted", "In Progress"):
        assert set_status(headers, complaint, "Closed") == 400
        assert set_status(headers, complaint, step) == 200
    assert set_status(headers, complaint, "Closed") == 400


def test_citizen_can_withdraw_only_a_report_nobody_shares(citizen, neighbour):
    lat = 13.2 + random.random() / 100
    shared = report(citizen, lat=lat).json()["id"]
    linked = report(neighbour, lat=lat).json()
    assert linked["duplicate_of_complaint_id"] == shared
    assert set_status(citizen, shared, "Closed") == 400
    assert set_status(neighbour, linked["id"], "Closed") == 200
    assert set_status(citizen, shared, "Closed") == 200


def test_inactive_officer_is_locked_out_and_work_is_handed_over(citizen, admin, new_officer):
    headers, officer_id, email = new_officer
    complaint = report(citizen).json()["id"]
    give(complaint, officer_id)
    assert client.get(f"{API}/auth/me", headers=headers).status_code == 200

    assert "moved to other officers" in set_officer(admin, officer_id, "Inactive")
    assert client.get(f"{API}/auth/me", headers=headers).status_code == 401
    assert client.post(f"{API}/auth/login", data={"username": email, "password": "long-enough"}).status_code == 403
    with SessionLocal() as db:
        assert db.get(Complaint, complaint).assigned_officer_id not in (None, officer_id)

    set_officer(admin, officer_id, "On Duty")
    assert client.get(f"{API}/auth/me", headers=headers).status_code == 200


@pytest.fixture
def mail(monkeypatch):
    """Email switched on, with a pretend server that collects what is sent."""
    sent = []

    class Server:
        def __init__(self, *args, **kwargs): pass
        def __enter__(self): return self
        def __exit__(self, *args): return False
        def login(self, *args): pass
        def send_message(self, message): sent.append(message)

    monkeypatch.setattr(settings, "SMTP_USER", "sender@test.invalid")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "secret")
    monkeypatch.setattr(mailer.smtplib, "SMTP_SSL", Server)
    return sent


def link_token(message):
    return message.get_content().split("token=")[1].split()[0]


def make_citizen():
    email = f"person{random.random()}@mail.test-domain.org"
    made = client.post(f"{API}/auth/register", json={"name": "Person", "email": email, "password": "long-enough"})
    assert made.status_code == 201, made.text
    return email


def test_updates_are_emailed_only_after_the_address_is_confirmed(mail):
    email = make_citizen()
    headers = login(email, "long-enough")
    token = link_token(mail.pop())
    report(headers)
    assert not mail

    assert client.post(f"{API}/auth/confirm-email", json={"token": token}).status_code == 200
    assert client.get(f"{API}/auth/me", headers=headers).json()["email_confirmed"] is True
    report(headers)
    assert mail and all(m["To"] == email for m in mail)


def test_password_reset_link_works_once(mail):
    email = make_citizen()
    confirm = link_token(mail.pop())
    assert client.post(f"{API}/auth/forgot-password", json={"email": email}).status_code == 200
    token = link_token(mail.pop())
    reset = lambda value: client.post(f"{API}/auth/reset-password", json={"token": value, "password": "another-one"})
    assert reset(confirm).status_code == 400  # a link for one purpose does not work for another
    assert client.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401
    assert reset(token).status_code == 200
    assert reset(token).status_code == 400
    login(email, "another-one")


def test_forgot_password_does_not_reveal_accounts(mail):
    known, unknown = (client.post(f"{API}/auth/forgot-password", json={"email": e})
                      for e in (make_citizen(), "nobody@mail.test-domain.org"))
    assert known.json() == unknown.json()


def test_email_is_never_sent_to_demo_addresses(mail):
    assert not mailer.send([("citizen@gmail.com", "x", "x"), ("officer.bbmp@civicai.gov.in", "x", "x")])
    assert not mail


def test_a_mail_failure_does_not_fail_the_request(mail, monkeypatch):
    def broken(*args, **kwargs):
        raise OSError("no connection")
    monkeypatch.setattr(mailer.smtplib, "SMTP_SSL", broken)
    make_citizen()


def test_without_email_the_site_says_so():
    assert client.get("/health").json()["email"] is False
    assert client.post(f"{API}/auth/forgot-password", json={"email": "a@mail.test-domain.org"}).status_code == 503
