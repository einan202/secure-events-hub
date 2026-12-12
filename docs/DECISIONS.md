# Decisions

| Decision | Reason |
|---|---|
| FastAPI + PostgreSQL, existing React + Vite frontend | Chosen stack; request validation built in |
| Proof of concept follows `docs/api_contract.md` first | Working app early, hardening after |
| Bearer JWT for the proof of concept, session cookies later | Quick start; cookies allow revocation and hide the token from scripts |
| Users see their own events, admins see all | Assignment: no access to other users' data |
| Viewers get no IP addresses, raw event data or download; admins and analysts do | Viewers need the picture, not the network details |
| IPs are removed by the API; hiding raw data and download is done in the frontend | A viewer must not obtain IPs by calling the API; the other two only change how permitted data is presented |
| Email is the login name | Matches the existing form and contract |
| Argon2id password hashes; 8+ characters with lower, upper, number, special | Resists guessing and database theft |
| Proof of concept returns IP addresses as in the contract; server name mapping comes after | Contract first; the mapping in THREATS.md is an improvement |
| Docker Compose from the proof of concept on | One command runs database, API and frontend |
| API base URL comes from `.env` (`VITE_API_URL`) | Kept out of the repository; still visible in the browser bundle |
| Docker frontend on port 8088 | 8080 is often taken by other local services |
| Unit, integration and npm tests; no browser end-to-end tests yet | Kept the proof of concept small |
| `npm audit fix` without `--force` | 0 findings in shipped packages; 7 moderate remain in development tools |
| Database and backend health checks every 10 seconds; the backend check only tests that the port is open | Matches the reference project and keeps the logs quiet |
| Events include `userId`, although the API contract does not list it | Confirmed against `data/mock_events.json`, where every event has a `userId`; matches the starter code's `SecurityEvent`. We want to change this later |
| Login limit of 5 attempts per address and email in 5 minutes, kept in memory | Slows password guessing without extra services |
| At most 30 failed logins per address in 5 minutes | Stops one client trying many emails; high enough not to block normal use |
| nginx proxies the API and limits it to 120 requests a minute per address | Rejects floods before they reach the application; same API address as before |
| nginx replaces `X-Forwarded-For`, and the API port is not published | The login limits see the real client address, which cannot be forged |
| Admin-created users must change their password at first login; seeded users do not | The admin knows the temporary password; seeded passwords are random |
| The existing `users` table gets the new column at startup | No migration tool, and existing users must be kept |
| CORS preflights have their own nginx limit (60 a minute) instead of none | Exempting them let anyone bypass the request limit |
| Viewer IP masking covers IPv4 (also defanged), IPv6 and `0x` hex, not bare decimal numbers | Decimal numbers cannot be told from other numbers; listed as a limit |
| The database address is built from separate settings in the backend, not a URL in Compose | A password containing `@`, `/` or `#` no longer breaks the connection |
| A failed login logs the email only if it looks like one | The field sometimes holds a password pasted by mistake |
| CI runs tests, lint, a security scan and the full stack on every push and pull request | Catches regressions and known-vulnerable packages before they reach `main` |
| CI lint only checks for real errors (`ruff` rules E4, E7, E9, F), not formatting, import order or types | The default rules flag FastAPI's normal `Depends(...)` pattern and would rewrite 23 files; `mypy` reports 9 findings, mostly false alarms about the settings class. Both can be added after a cleanup |
| `main` is protected: the four CI jobs must pass before a pull request merges; force-pushes and deleting `main` are blocked; the repository owner can still push directly | Makes CI a gate, not just a signal, without blocking the owner's own workflow. To rewrite history later (for example to remove an email address), protection has to be lifted temporarily |
| CI tools (`ruff`, `bandit`, `pip-audit`) are pinned to exact versions | A new release cannot change what CI checks or break it without a commit |
| CI actions are pinned by version tag (`@v4`, `@v5`), not by commit hash | Simpler to maintain; a production setup should pin hashes |
| Project layout: `frontend/` and `backend/` at the top, folders by purpose inside (`components`, `pages`, `services`, `hooks`; `api`, `services`, `core`) | Follows common full-stack structure, keeps routes, logic and settings apart, and separates what is built into the frontend image from the rest. The single `.env` stays in the repository root, and Vite reads it from there |
| Logs go to standard output as one JSON object per line (`LOG_FORMAT=json`), with a readable `text` option | Container platforms collect stdout, and JSON lines can be searched by field |
| Every request gets an id, created by nginx and returned in `X-Request-ID`; the API only accepts a caller's id if it is short and plain | Lines from one request, including security warnings, can be found together, and a caller cannot forge or flood the log |
| The request log records method, raw path, status, duration and client, and never the query string, headers or body | Tokens and passwords can appear in those, and they must not reach the logs |
| The raw path is logged with control characters escaped, not `request.url.path` | `request.url.path` silently drops line breaks, which would hide a probe |
| uvicorn's access log is switched off (`--no-access-log`) and replaced by the request log; uvicorn's other messages use the same format | One format instead of two, and the access line gains timing and the request id |
| The traceback of an unexpected error is logged by the request middleware, not the error handler | The middleware knows the request id; the client still only sees the generic error |
| The database engine hides query parameters in error messages (`hide_parameters=True`) | An unexpected database error is logged with its traceback, and SQLAlchemy would otherwise include the query's values: emails and, on user creation or a password change, the password hash |
| Events can be filtered and paged with optional `limit`, `offset`, `severity` and `search`; the response stays an array and the total is in `X-Total-Count` | The contract calls pagination optional and shows an array. A caller that sends no parameters gets exactly the contract's response, and the total travels outside the body |
| `limit` is capped at 100 and has no default | The cap stops one request asking for an unbounded page. With no default, existing callers that do not page still get everything |
| Filtering and paging run in the API after IP addresses are removed, not in the database query | A search over the stored text would let a viewer find an event by an address they may not see. The cost: every event the user may see is read for each request, which is fine for thousands of events. For many more, store the masked text and filter in SQL |
| The page asks the server for each page and filter, and sends the search 300 ms after typing stops | Filtering in the browser would only cover the page on screen. The delay keeps typing from using up the nginx request limit |
| Export asks the server for every event that matches, with no limit | Export used to cover the whole filtered list, and a page-sized export would silently contain less |
| The pager describes the rows on screen, not the page being loaded | While a page loads the old rows stay visible, and text announcing the new range would disagree with them |

## Roles and permissions

Decided: viewers get a reduced view of events; only admins manage users.

| Capability | Admin | Analyst | Viewer |
|---|---|---|---|
| View events | All | Own only | Own only |
| Open details, search, filter | Yes | Yes | Yes |
| See IP addresses | Yes | Yes | **No** |
| See raw event data | Yes | Yes | **No** |
| Download events (JSON) | Yes | Yes | **No** |
| Manage users (list, add, role, enable/disable, delete) | Yes | **No** | **No** |
| Log in, log out, change own password | Yes | Yes | Yes |

How each restriction is enforced:

- **Own events only** and **user management:** by the API (404 for another user's event, 403 for user routes).
- **IP addresses:** by the API. A viewer's events have no `assetIp` or `sourceIp`, and addresses inside text read `[IP hidden]`.
- **Raw event data and download:** by the frontend only. A viewer can still read their own events from the API, which contain no IP addresses.
- Admins cannot delete, disable or change the role of their own account.

## Session length

A session lasts 15 minutes from login (previously 30), without renewal. A stolen token is useful for less time; users log in more often.

## Where to keep the login token

| Option | Pros | Cons |
|---|---|---|
| `localStorage` (**current**) | Simple; survives reloads and works across tabs; not sent automatically, so no CSRF | Any script on the page can read and copy it |
| `sessionStorage` | Cleared when the tab closes; no CSRF | Still readable by scripts; each new tab needs a login |
| In memory only | Nothing stored to steal afterwards | A reload logs you out; injected script can still act while the page is open |
| JWT in an `HttpOnly` cookie | Scripts cannot read it; no session table | Needs CSRF protection; early revocation still needs a database check |
| Server session in an `HttpOnly` cookie (**planned**) | Scripts cannot read it; logout can end one session or all | Needs CSRF protection, a `sessions` table and a lookup per request; differs from the API contract |

With any cookie, injected script can no longer copy the token but can still send requests while the page is open, so preventing XSS stays necessary.

## Effort to move to cookie sessions (estimate)

| Step | AI minutes |
|---|---|
| `sessions` table, cookie on login, revocation on logout, disable and password change | 10 |
| CSRF protection: `SameSite=Strict` and an `Origin` check | 5 |
| Serve the API from the frontend's origin through nginx; remove the stored token and CORS | 5 |
| Update unit, integration, live and npm tests (most send a token header today) | 10 |
| Documentation | 5 |
| **Total** | **about 35** |

Plus about 15 to 20 minutes of review and browser checks. Existing sessions end at the upgrade; users and events are unaffected.

A **JWT in an `HttpOnly` cookie** needs no new table, because we already reload the user and check the token version on every request. That makes it about **30 minutes** instead of 35, plus the same review. The difference is that only a server session can end a single device; the JWT cookie, like today's token, signs you out everywhere. With either option the browser can no longer read the token's expiry, so the expiry time would have to come from `GET /api/auth/me`.

## Decision: keep the stored token for now

An `HttpOnly` cookie is the **better implementation**: a script running on the page, for example through a future cross-site scripting hole, could no longer copy the token. We have not made the change yet, and the trade-offs are:

| | Stored token (today) | `HttpOnly` cookie |
|---|---|---|
| Token readable by scripts | Yes | No |
| Cross-site request forgery | Not possible, since the browser never sends the token by itself | Possible, so it needs `SameSite=Strict` and an `Origin` check |
| API address | Works from a different port, as it does now | Best served from the same address as the web page (nginx change) |
| Tests | Work as they are | Most send a token header and must be rewritten |
| Effort | None | About 30 to 35 minutes, plus review |
| Required by the assignment | Yes, met | No |

What already limits the risk of a stolen token: both cross-site scripting holes in the starter are fixed, a Content-Security-Policy is set, sessions last 15 minutes, and logout or disabling an account revokes the token at once.

The cookie change is listed in the README under Known gaps and Production deployment as the next step.

## Differences from the API contract

The contract calls its response shapes and status codes suggestions. Base URL is unchanged: `http://localhost:3001`.

| Difference | Reason |
|---|---|
| Non-admins get only their own events | The assignment forbids access to other users' data |
| Events include `userId` | Matches the starter code; we want to change this later |
| Viewers get no `assetIp` or `sourceIp` | Role restriction, see Roles and permissions |
| New `POST /api/auth/change-password`; `mustChangePassword` in login and me while true; 403 until changed | A temporary password known to the admin must not give access |
| 429 for repeated failed logins and too many requests | Slows password guessing and floods |
| 400 for unknown fields, weak passwords and changes to your own admin account | Stops extra values being slipped in and keeps a working admin |
| New `GET /api/health` | Used by Docker to check the backend |
