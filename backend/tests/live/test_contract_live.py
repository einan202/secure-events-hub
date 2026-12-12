"""Real HTTP calls to the running API through nginx, one per endpoint in docs/api_contract.md.

Run: docker compose run --rm --build live-tests
Uses the real database. Everything it writes belongs to a temporary user that it deletes.
"""

import os
import time
import uuid

import httpx
import pytest

USER_FIELDS = {"id", "email", "role", "status"}
EVENT_FIELDS = {"id", "timestamp", "severity", "title", "description",
                "assetHostname", "assetIp", "sourceIp", "tags", "userId"}
TEMPORARY, PASSWORD = "Temp#Live123", "Live#Test123"


class PatientClient(httpx.Client):
    """Waits out the nginx request limit, which the suite is fast enough to reach.
    The login limit has a different message and is not retried."""

    def send(self, request, **kwargs):
        for _ in range(20):
            response = super().send(request, **kwargs)
            if response.status_code != 429 or response.json()["error"] != "Too many requests. Try again later.":
                return response
            time.sleep(0.5)
        return response


@pytest.fixture(scope="module")
def api():
    with PatientClient(base_url=os.environ["API_URL"], timeout=10) as client:
        yield client


def sign_in(api, email, password):
    response = api.post("/api/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['token']}"}


@pytest.fixture(scope="module")
def admin(api):
    return sign_in(api, "admin@penguwave.io", os.environ["LIVE_ADMIN_PASSWORD"])


@pytest.fixture
def temp_user(api, admin):
    email = f"live-{uuid.uuid4().hex[:8]}@penguwave.io"
    response = api.post("/api/users", headers=admin, json={"email": email, "password": TEMPORARY, "role": "viewer"})
    assert response.status_code == 201, response.text
    changed = api.post("/api/auth/change-password", headers=sign_in(api, email, TEMPORARY),
                       json={"currentPassword": TEMPORARY, "newPassword": PASSWORD})
    assert changed.status_code == 200, changed.text
    yield response.json()
    api.delete(f"/api/users/{response.json()['id']}", headers=admin)


def test_post_login(api, temp_user):
    ok = api.post("/api/auth/login", json={"email": temp_user["email"], "password": PASSWORD})
    assert ok.status_code == 200 and set(ok.json()["user"]) == {"id", "email", "role"}
    bad = api.post("/api/auth/login", json={"email": temp_user["email"], "password": "wrong"})
    assert (bad.status_code, bad.json()) == (401, {"error": "Invalid email or password"})


def test_post_logout(api, temp_user):
    headers = sign_in(api, temp_user["email"], PASSWORD)
    assert api.post("/api/auth/logout", headers=headers).json() == {"message": "Logged out"}
    assert api.get("/api/auth/me", headers=headers).status_code == 401


def test_get_me(api, temp_user):
    assert api.get("/api/auth/me", headers=sign_in(api, temp_user["email"], PASSWORD)).json() == temp_user
    assert api.get("/api/auth/me").json() == {"error": "Authentication required"}


def test_get_events(api, admin, temp_user):
    events = api.get("/api/events", headers=admin).json()
    assert events and set(events[0]) == EVENT_FIELDS
    assert api.get("/api/events", headers=sign_in(api, temp_user["email"], PASSWORD)).json() == []
    assert api.get("/api/events").status_code == 401


def test_get_events_can_be_paged_and_filtered(api, admin):
    everything = api.get("/api/events", headers=admin)
    total = int(everything.headers["X-Total-Count"])
    assert total == len(everything.json())

    page = api.get("/api/events?limit=5&offset=5", headers=admin)
    assert [e["id"] for e in page.json()] == [e["id"] for e in everything.json()[5:10]]
    assert page.headers["X-Total-Count"] == str(total)

    high = api.get("/api/events?severity=HIGH", headers=admin).json()
    assert high and all(e["severity"] == "HIGH" for e in high)

    refused = api.get("/api/events?limit=0", headers=admin)
    assert refused.status_code == 400 and list(refused.json()) == ["error"]


def test_get_event_by_id(api, admin, temp_user):
    event_id = api.get("/api/events", headers=admin).json()[0]["id"]
    assert set(api.get(f"/api/events/{event_id}", headers=admin).json()) == EVENT_FIELDS
    someone_else = api.get(f"/api/events/{event_id}", headers=sign_in(api, temp_user["email"], PASSWORD))
    assert (someone_else.status_code, someone_else.json()) == (404, {"error": "Event not found"})


def test_get_users(api, admin, temp_user):
    users = api.get("/api/users", headers=admin).json()
    assert temp_user in users and all(set(u) == USER_FIELDS for u in users)
    forbidden = api.get("/api/users", headers=sign_in(api, temp_user["email"], PASSWORD))
    assert forbidden.status_code == 403


def test_post_users(api, admin, temp_user):
    assert set(temp_user) == USER_FIELDS  # created with 201 by the fixture
    weak = api.post("/api/users", headers=admin, json={"email": "weak@penguwave.io", "password": "abc", "role": "viewer"})
    assert weak.status_code == 400 and list(weak.json()) == ["error"]


def test_patch_user(api, admin, temp_user):
    changed = api.patch(f"/api/users/{temp_user['id']}", headers=admin, json={"role": "analyst"})
    assert changed.status_code == 200 and changed.json() == {**temp_user, "role": "analyst"}
    missing = api.patch("/api/users/nope", headers=admin, json={"role": "analyst"})
    assert (missing.status_code, missing.json()) == (404, {"error": "User not found"})


def test_reset_password(api, admin, temp_user):
    headers = sign_in(api, temp_user["email"], PASSWORD)
    url = f"/api/users/{temp_user['id']}/reset-password"
    assert api.post(url, headers=headers).status_code == 403
    assert api.post(url, headers=admin).json() == temp_user
    assert api.get("/api/auth/me", headers=headers).status_code == 401
    again = sign_in(api, temp_user["email"], PASSWORD)
    assert api.get("/api/events", headers=again).json() == {"error": "Password change required"}


def test_delete_user(api, admin, temp_user):
    url = f"/api/users/{temp_user['id']}"
    assert api.delete(url, headers=admin).json() == {"message": "User deleted"}
    again = api.delete(url, headers=admin)
    assert (again.status_code, again.json()) == (404, {"error": "User not found"})


def test_login_is_rate_limited(api, temp_user):
    wrong = {"email": temp_user["email"], "password": "wrong"}
    # A different forged X-Forwarded-For each time must not avoid the limit.
    codes = [api.post("/api/auth/login", json=wrong, headers={"X-Forwarded-For": f"9.9.9.{n}"}).status_code for n in range(6)]
    assert codes == [401] * 5 + [429]
    right = api.post("/api/auth/login", json={"email": temp_user["email"], "password": PASSWORD})
    assert right.status_code == 429  # blocked even with the right password


def test_first_login_requires_a_new_password(api, admin, temp_user):
    email = f"first-{uuid.uuid4().hex[:8]}@penguwave.io"
    created = api.post("/api/users", headers=admin, json={"email": email, "password": TEMPORARY, "role": "viewer"})
    try:
        headers = sign_in(api, email, TEMPORARY)
        assert api.get("/api/events", headers=headers).json() == {"error": "Password change required"}
    finally:
        api.delete(f"/api/users/{created.json()['id']}", headers=admin)


def test_change_password(api, temp_user):
    headers = sign_in(api, temp_user["email"], PASSWORD)

    def change(current, new):
        return api.post("/api/auth/change-password", headers=headers,
                        json={"currentPassword": current, "newPassword": new})

    assert change("Wrong#123", "Another#456").json() == {"error": "Current password is incorrect"}
    assert change(PASSWORD, "weak").status_code == 400
    assert change(PASSWORD, "Another#456").status_code == 200
    assert api.get("/api/auth/me", headers=headers).status_code == 401  # the old token stops working
    sign_in(api, temp_user["email"], "Another#456")
