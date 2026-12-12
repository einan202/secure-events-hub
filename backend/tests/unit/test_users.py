"""app/users.py: user management."""

import pytest


def test_list_users_returns_users_without_passwords(client, signed_in):
    signed_in("admin")

    assert client.get("/api/users").json() == [
        {"id": "usr-2", "email": "analyst@penguwave.io", "role": "analyst", "status": "active"}]


def test_create_user_lowercases_email_and_hides_password(client, signed_in):
    signed_in("admin")

    response = client.post("/api/users", json={"email": "New@penguwave.io", "password": "Right#123", "role": "viewer"})

    assert response.status_code == 201
    assert response.json()["email"] == "new@penguwave.io"
    assert "password" not in response.text


def test_update_user_changes_role(client, signed_in):
    signed_in("admin")

    assert client.patch("/api/users/usr-2", json={"role": "viewer"}).json()["role"] == "viewer"


def test_delete_user_removes_the_user(client, signed_in, db):
    signed_in("admin")

    response = client.delete("/api/users/usr-2")

    assert response.json() == {"message": "User deleted"}
    assert db.deleted == [db.user]


@pytest.mark.parametrize("method, body", [("patch", {"role": "viewer"}), ("delete", None)], ids=["update", "delete"])
def test_unknown_user_is_not_found(client, signed_in, method, body):
    signed_in("admin")

    response = client.request(method, "/api/users/nope", json=body)

    assert (response.status_code, response.json()) == (404, {"error": "User not found"})


@pytest.mark.parametrize("role", ["analyst", "viewer"])
def test_non_admin_is_forbidden(client, signed_in, role):
    signed_in(role)

    response = client.get("/api/users")

    assert (response.status_code, response.json()) == (403, {"error": "Forbidden"})


def test_reset_password_requires_a_new_password_and_ends_sessions(client, signed_in, db):
    signed_in("admin")
    stored = db.user.password_hash

    response = client.post("/api/users/usr-2/reset-password")

    assert response.status_code == 200
    assert "password" not in response.text
    assert db.user.password_hash == stored  # the admin sets nothing
    assert (db.user.must_change_password, db.user.token_version) == (True, 1)


def test_admin_cannot_reset_their_own_password(client, signed_in, db):
    db.user = signed_in("admin")

    response = client.post("/api/users/usr-1/reset-password")

    assert (response.status_code, response.json()) == (400, {"error": "You cannot reset your own password"})
    assert db.user.must_change_password is False


def test_reset_password_of_unknown_user_is_not_found(client, signed_in):
    signed_in("admin")

    response = client.post("/api/users/nope/reset-password")

    assert (response.status_code, response.json()) == (404, {"error": "User not found"})
