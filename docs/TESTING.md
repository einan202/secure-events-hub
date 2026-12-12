# Testing

| Suite | What it covers | Command |
|---|---|---|
| Backend unit | Password rule, hashing, and every contract endpoint with a fake database | `docker compose run --rm --build backend-tests pytest tests/unit -v -p no:cacheprovider` |
| Backend unit + integration | The above plus the API against PostgreSQL | `docker compose run --rm --build backend-tests` |
| Live API calls | Real HTTP requests to the running API through nginx, one test per contract endpoint | `docker compose run --rm --build live-tests` |
| Frontend (npm) | API wrapper, route guards, role and status changes, markup shown as text | `cd frontend && npm test` |

Run `./scripts/setup-env.sh` once first. Integration tests use their own database, `penguwave_test`, and refuse to drop tables anywhere else.
Live tests use the real database and delete the temporary user they create. They need the seeded admin password to be unchanged.
`./scripts/check-rate-limits.sh` checks both limits on the running stack without blocking your browser.
There are no browser end-to-end tests yet.

## Edge cases

| Area | Cases |
|---|---|
| Password rule | Exactly 8 and 128 characters; 7 and 129; each missing character type; space and non-ASCII characters |
| Hashing | Salted Argon2id; empty, missing or corrupt stored hash never verifies |
| Login | Wrong password, unknown email, disabled account and injection string give the same answer; email case; empty, oversized, extra or invalid JSON input; password not echoed in errors |
| Tokens | Missing, garbage, expired, forged and unsigned tokens; logout ends all of that user's tokens and nobody else's |
| Rate limit | Limit and window boundaries; unknown email and other letter case; right password while blocked; other accounts unaffected; success resets; 30 failures across many emails; successes and already blocked attempts do not count; spoofed `X-Forwarded-For` |
| Security headers | Present on success, 401 and 404 responses |
| IP masking | Standard, defanged, IPv6, IPv4 inside IPv6 and hex forms are hidden; times, MAC addresses, version numbers, ports in URLs and bare decimals are left alone |
| Database settings | Passwords with `@ / : # ? % space` reach the driver unchanged |
| Logs | A failed login logs an email but never other text typed in the field |
| Logging | One JSON line per event, escaped line breaks, request id only while a request runs, an extra field cannot replace the level, exceptions stay on one line, text format cannot forge a line, setup can run twice, bad `LOG_LEVEL` or `LOG_FORMAT` stops startup |
| Request log | One line per request with method, path, status, duration and client; health only at `DEBUG`; unsafe request ids replaced; no query string, header or body in the log; a raw path with a line break is escaped; security warnings share the request id; a 500 is logged with its traceback and the client sees only the generic error |
| Database errors | The error text of a failing query has no parameter values (emails, password hashes) but still says what failed, also in the logged traceback |
| Viewer restrictions | No IP in any viewer response, including inside text, ports and ranges; version numbers kept; promotion applies at once; no IPs, raw data or export on screen |
| First login | Every other route refused, also for a new admin; weak or unchanged password; wrong current password limited; old token and temporary password stop working; seeded users not forced |
| Admin only | Every user route without a token (401) and as analyst or viewer (403); self-promotion |
| Users | Duplicate email in another case; weak password; client-chosen id; empty update; unknown id; admin locking themselves out |
| Account changes | Disable then re-enable does not revive old tokens; role change applies to a live token; deleted user stays deleted after reseeding and their events remain for admins |
| Events | Own events only; another user's event is indistinguishable from a missing one; query parameters cannot widen access; seeding twice adds nothing |
| Event paging and filters | Pages follow each other without gaps or repeats; a page past the end is empty but reports the total; the total counts only the caller's events; severity and search (title, description, hostname, any case) and their combination; every invalid parameter is refused as 400 with the contract's error shape; the total header is readable across origins; a viewer cannot find an event by a hidden address (checked to fail against an implementation that searches the stored text) |
| Contract shape | List and single event equal the source data field for field; login returns only id, email and role |
| Frontend | Signed out on every route; rejected stored token; non-admin on `/users`; missing `VITE_API_URL`; timeout; offline logout; non-JSON error; markup in description and search |
| Events page paging | Ten per page with the range and total; Next and Previous, stopping at the ends; a new severity or search starts again at page one; the search is sent after a pause, once; no pager when everything fits; export asks for every match without a limit; a slow answer to an older request is ignored; the pager describes the rows on screen while the next page loads (the last two checked to fail without the fix) |

## Found by these tests
An empty stored password hash could be verified with the internal dummy password. Fixed in `backend/app/services/passwords.py`, covered by `test_missing_or_corrupt_hash_never_verifies`.

## Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and on every pull request:

| Job | What it runs |
|---|---|
| Backend tests | Unit and integration tests against a PostgreSQL service |
| Frontend lint, tests and build | `npm run lint`, `npm test`, `npm run build` |
| Security checks (tool versions pinned) | `ruff` for real errors (unused or undefined names, syntax), `bandit` for medium and high findings, `pip-audit` on the Python packages, `npm audit` on the packages that ship (high and above) |
| Full stack and live API tests | `./scripts/setup-env.sh`, `docker compose up`, then `docker compose run --rm live-tests` |

`main` is protected on GitHub: a pull request can only merge when these four jobs pass. The repository owner can still push to `main` directly, and force-pushes and deletion of `main` are blocked.

To run the same checks locally, use the commands in the table at the top of this document, plus:

```bash
pip install ruff==0.17.7 bandit==1.9.4 pip-audit==2.10.1
ruff check --select E4,E7,E9,F backend
bandit -q -r backend/app -ll
pip-audit -r backend/requirements.txt
(cd frontend && npm audit --omit=dev --audit-level=high)
```
