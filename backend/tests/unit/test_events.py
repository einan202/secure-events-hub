"""app/events.py: the event endpoints and the ownership filter."""

import pytest

from app.api.events import visible_to

CONTRACT_EVENT = {
    "id": "evt-1", "timestamp": "2025-02-18T14:32:01Z", "severity": "HIGH", "title": "t", "description": "d",
    "assetHostname": "web-01", "assetIp": "10.0.0.1", "sourceIp": "203.0.113.9", "tags": ["x"], "userId": "usr-2",
}


def test_list_events_returns_contract_fields(client, signed_in):
    signed_in("admin")

    response = client.get("/api/events")

    assert (response.status_code, response.json()) == (200, [CONTRACT_EVENT])


def test_get_event_returns_contract_fields(client, signed_in):
    signed_in("admin")

    assert client.get("/api/events/evt-1").json() == CONTRACT_EVENT


def test_get_missing_event_is_not_found(client, signed_in, db):
    signed_in("admin")
    db.event = None

    response = client.get("/api/events/evt-9")

    assert (response.status_code, response.json()) == (404, {"error": "Event not found"})


@pytest.mark.parametrize("role, filtered", [("analyst", True), ("viewer", True), ("admin", False)],
                         ids=["analyst-own-only", "viewer-own-only", "admin-all"])
def test_event_query_filters_by_owner(make_user, role, filtered):
    # Inspects the SQL because the fake database cannot filter. Real filtering is an integration test.
    assert ("events.user_id =" in str(visible_to(make_user(role=role)))) is filtered


@pytest.mark.parametrize("role, sees_ips", [("admin", True), ("analyst", True), ("viewer", False)])
def test_only_admin_and_analyst_get_ip_addresses(client, signed_in, event, role, sees_ips):
    event.description = "From 198.51.100.7:22 to 10.0.0.0/24, version 1.2.3."
    signed_in(role)

    body = client.get("/api/events/evt-1").json()

    assert ("assetIp" in body, "sourceIp" in body) == (sees_ips, sees_ips)
    assert ("198.51.100.7" in body["description"]) is sees_ips
    assert "version 1.2.3." in body["description"]


# --- Filtering and paging. The fake database holds one event, so these cover the rules, not the page arithmetic
# (the integration tests page through the real data).

def listing(client, query=""):
    response = client.get(f"/api/events?{query}")
    return response.json(), response.headers.get("X-Total-Count")


def test_the_total_is_reported_in_a_header_and_the_body_stays_an_array(client, signed_in):
    signed_in("admin")

    body, total = listing(client)

    assert (body, total) == ([CONTRACT_EVENT], "1")


@pytest.mark.parametrize("query, found", [
    ("severity=HIGH", True), ("severity=LOW", False),
    ("search=web-01", True), ("search=WEB-01", True), ("search=nothing", False),   # hostname, any case
    ("search=d", True),                                                             # description
    ("severity=HIGH&search=nothing", False), ("severity=LOW&search=web-01", False),  # both must match
])
def test_filters_keep_only_matching_events(client, signed_in, query, found):
    signed_in("admin")

    body, total = listing(client, query)

    assert (len(body), total) == ((1, "1") if found else (0, "0"))


@pytest.mark.parametrize("query, shown", [("limit=1", 1), ("limit=1&offset=1", 0), ("offset=1", 0), ("offset=100", 0)])
def test_limit_and_offset_slice_the_matching_events(client, signed_in, query, shown):
    signed_in("admin")

    body, total = listing(client, query)

    assert (len(body), total) == (shown, "1")  # the total ignores the page


@pytest.mark.parametrize("role, finds_it", [("admin", True), ("analyst", True), ("viewer", False)])
def test_search_cannot_find_an_event_by_an_address_the_role_may_not_see(client, signed_in, event, role, finds_it):
    event.description = "From 198.51.100.7:22 to the web tier."
    signed_in(role)

    body, total = listing(client, "search=198.51.100.7")

    assert (len(body), total) == ((1, "1") if finds_it else (0, "0"))


@pytest.mark.parametrize("query", ["limit=0", "limit=101", "limit=ten", "offset=-1", "offset=x", "severity=CRITICAL",
                                   "severity=high", f"search={'x' * 101}"])
def test_bad_parameters_are_refused_in_the_contracts_error_shape(client, signed_in, query):
    signed_in("admin")

    response = client.get(f"/api/events?{query}")

    field = query.split("=")[0]
    assert response.status_code == 400
    assert list(response.json()) == ["error"] and response.json()["error"].startswith(f"{field}: ")


def test_the_page_may_read_the_total_across_origins(client, signed_in):
    signed_in("admin")

    response = client.get("/api/events", headers={"Origin": "http://localhost:8080"})

    assert "X-Total-Count" in response.headers["access-control-expose-headers"]
