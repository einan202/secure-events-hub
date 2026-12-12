# Problems solved during development

## 1. Login with an empty password hash
- **Problem:** unknown emails are checked against a dummy hash, so response times match. An account with an empty stored hash fell back to that dummy too, so the dummy password in the source would have been accepted.
- **Fix:** verification always fails without a stored hash (`services/passwords.py`).
- **Impact:** found by tests; account creation always stores a hash, so it was not reachable through the app.
- **Test:** `test_missing_or_corrupt_hash_never_verifies`.

## 2. IP addresses leaking to viewers
- **Problem:** removing the IP fields was not enough. Addresses also appear in titles, descriptions and tags, in several formats, and search could reveal which event held a hidden one.
- **Fix:** the API removes addresses first, then searches, counts and pages what the user may see (`api/events.py`).
- **Trade-off:** filtering runs in the application, not the database. Fine for thousands of events, not millions.
- **Tests:** `test_addresses_are_hidden`, `test_a_viewer_cannot_find_an_event_by_an_address_that_is_hidden_from_them`.

## 3. Ending a session before the token expires
- **Problem:** a signed token stays valid until it expires, even after logout or disabling the account.
- **Fix:** each user has a token version, checked on every request. Logout, disabling, password change and reset make old tokens stop working.
- **Trade-off:** one database read per request, and logout signs the user out on all devices.
- **Tests:** `test_logout_ends_every_token_of_that_user_only`, `test_password_reset_makes_the_user_choose_a_new_password`.

## 4. Bypassing the rate limits
- **Problem:** a client could fake `X-Forwarded-For` to look like a new address, and unlimited browser preflight requests would get around the request limit.
- **Fix:** nginx overwrites the header, the API is reachable only through nginx, and preflights have their own limit.
- **Trade-off:** login counts are kept in memory, so a restart clears them.
- **Checks:** `test_login_is_rate_limited` (live), and `./scripts/check-rate-limits.sh` for preflights, run by hand.
