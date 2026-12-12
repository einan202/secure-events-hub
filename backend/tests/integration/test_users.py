"""User management: admin only."""

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_engine
from app.models import Event, User
from app.seed import seed

NEW = {"email": "new@penguwave.io", "password": "Newuser#1", "role": "analyst"}
ROUTES = [
    ("get", "/api/users", None),
    ("post", "/api/users", NEW),
    ("patch", "/api/users/usr-003", {"role": "admin"}),
    ("delete", "/api/users/usr-003", None),
    ("post", "/api/users/usr-003/reset-password", None),
]


@pytest.mark.parametrize("method, path, body", ROUTES)
def test_requires_authentication(client, method, path, body):
    assert client.request(method, path, json=body).status_code == 401


@pytest.mark.parametrize("role", ["analyst", "viewer"])
@pytest.mark.parametrize("method, path, body", ROUTES)
def test_non_admin_is_forbidden(client, login, role, method, path, body):
    response = client.request(method, path, json=body, headers=login(role))
    assert response.status_code == 403
    assert response.json() == {"error": "Forbidden"}


def test_non_admin_cannot_promote_themselves(client, login):
    analyst = login("analyst")
    client.patch("/api/users/usr-002", json={"role": "admin"}, headers=analyst)
    assert client.get("/api/auth/me", headers=analyst).json()["role"] == "analyst"


def test_responses_never_contain_passwords_or_hashes(client, login):
    admin = login("admin")
    responses = [client.get("/api/users", headers=admin), client.post("/api/users", json=NEW, headers=admin)]
    for response in responses:
        assert "password" not in response.text and "argon2" not in response.text


def test_password_is_stored_only_as_a_hash(client, login):
    user_id = client.post("/api/users", json=NEW, headers=login("admin")).json()["id"]
    with Session(get_engine()) as db:
        stored = db.get(User, user_id).password_hash
    assert stored.startswith("$argon2id$") and NEW["password"] not in stored


def test_new_user_sees_no_events_after_setting_a_password(client, login):
    response = client.post("/api/users", json=NEW, headers=login("admin"))
    assert response.status_code == 201
    token = client.post("/api/auth/login", json={"email": NEW["email"], "password": NEW["password"]}).json()["token"]
    changed = client.post("/api/auth/change-password", headers={"Authorization": f"Bearer {token}"},
                          json={"currentPassword": NEW["password"], "newPassword": "Chosen#456"})
    headers = {"Authorization": f"Bearer {changed.json()['token']}"}
    assert client.get("/api/events", headers=headers).json() == []


def test_duplicate_email_is_rejected_regardless_of_case(client, login):
    admin = login("admin")
    response = client.post("/api/users", json={**NEW, "email": "ADMIN@penguwave.io"}, headers=admin)
    assert response.status_code == 400
    assert response.json() == {"error": "A user with this email already exists"}


@pytest.mark.parametrize("changes", [
    {"password": "weak"},
    {"password": "alllowercase1#"},
    {"email": "not-an-email"},
    {"role": "superadmin"},
    {"status": "disabled"},   # not accepted on create
    {"id": "usr-001"},        # a client cannot choose the id
])
def test_invalid_new_user_is_400(client, login, changes):
    response = client.post("/api/users", json={**NEW, **changes}, headers=login("admin"))
    assert response.status_code == 400
    assert list(response.json()) == ["error"]


@pytest.mark.parametrize("body", [{}, {"role": None}, {"role": "root"}, {"email": "x@y.io"}])
def test_invalid_update_is_400(client, login, body):
    assert client.patch("/api/users/usr-002", json=body, headers=login("admin")).status_code == 400


@pytest.mark.parametrize("method, body", [("patch", {"role": "viewer"}), ("delete", None)])
def test_unknown_user_is_404(client, login, method, body):
    response = client.request(method, "/api/users/usr-999", json=body, headers=login("admin"))
    assert response.status_code == 404
    assert response.json() == {"error": "User not found"}


@pytest.mark.parametrize("method, body", [
    ("patch", {"role": "viewer"}), ("patch", {"status": "disabled"}), ("delete", None),
])
def test_admin_cannot_lock_themselves_out(client, login, method, body):
    assert client.request(method, "/api/users/usr-001", json=body, headers=login("admin")).status_code == 400


def test_disabling_ends_sessions_and_re_enabling_does_not_revive_them(client, login):
    admin, analyst = login("admin"), login("analyst")
    client.patch("/api/users/usr-002", json={"status": "disabled"}, headers=admin)
    assert client.get("/api/events", headers=analyst).status_code == 401
    client.patch("/api/users/usr-002", json={"status": "active"}, headers=admin)
    assert client.get("/api/events", headers=analyst).status_code == 401
    assert client.get("/api/events", headers=login("analyst")).status_code == 200


def test_role_change_applies_to_an_existing_token(client, login):
    admin, analyst = login("admin"), login("analyst")
    client.patch("/api/users/usr-002", json={"role": "admin"}, headers=admin)
    assert client.get("/api/users", headers=analyst).status_code == 200


def test_delete_ends_access_keeps_events_and_survives_a_restart(client, login):
    admin, viewer = login("admin"), login("viewer")
    assert client.delete("/api/users/usr-003", headers=admin).json() == {"message": "User deleted"}
    assert client.get("/api/events", headers=viewer).status_code == 401
    with Session(get_engine()) as db:
        seed(db, get_settings())  # what happens on the next start
        assert db.get(User, "usr-003") is None
        assert db.scalar(select(func.count()).where(Event.user_id.is_(None))) == 12
    events = client.get("/api/events", headers=admin).json()
    assert len(events) == 50


def test_weak_password_message_has_no_field_name(client, login):
    response = client.post("/api/users", json={**NEW, "password": "weak"}, headers=login("admin"))
    assert response.json()["error"].startswith("Password must be 8-128 characters")


def test_password_reset_makes_the_user_choose_a_new_password(client, login):
    admin, analyst = login("admin"), login("analyst")

    assert client.post("/api/users/usr-002/reset-password", headers=admin).status_code == 200
    assert client.get("/api/auth/me", headers=analyst).status_code == 401  # signed out at once

    def sign_in(password):
        return client.post("/api/auth/login", json={"email": "analyst@penguwave.io", "password": password})

    again = sign_in("Analyst#Test1")
    assert again.status_code == 200 and again.json()["user"]["mustChangePassword"] is True
    headers = {"Authorization": f"Bearer {again.json()['token']}"}
    assert client.get("/api/events", headers=headers).status_code == 403  # nothing until it is changed

    changed = client.post("/api/auth/change-password", headers=headers,
                          json={"currentPassword": "Analyst#Test1", "newPassword": "Chosen#456"})
    headers = {"Authorization": f"Bearer {changed.json()['token']}"}
    assert client.get("/api/events", headers=headers).status_code == 200
    assert sign_in("Analyst#Test1").status_code == 401  # the old password is gone
    assert client.get("/api/auth/me", headers=admin).status_code == 200  # the admin stays signed in


def test_password_reset_does_not_enable_a_disabled_account(client, login):
    admin = login("admin")
    client.patch("/api/users/usr-002", json={"status": "disabled"}, headers=admin)

    reset = client.post("/api/users/usr-002/reset-password", headers=admin)

    assert reset.json()["status"] == "disabled"
    signed_in = client.post("/api/auth/login", json={"email": "analyst@penguwave.io", "password": "Analyst#Test1"})
    assert signed_in.status_code == 401
