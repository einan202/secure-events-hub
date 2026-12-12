# Flow diagrams

How the main paths through PenguWave work. They are Mermaid diagrams, which GitHub draws in place. Each one names the files that implement it, so it can be checked against the code.

| # | Diagram | Files |
|---|---|---|
| 1 | [Login, session and first password change](#1-login-session-and-first-password-change) | `backend/app/api/auth.py`, `services/rate_limit.py`, `services/tokens.py` |
| 2 | [Fetching events](#2-fetching-events) | `backend/app/api/deps.py`, `api/events.py`, `services/ip_masking.py` |
| 3 | [Logout and revocation](#3-logout-and-revocation) | `backend/app/api/deps.py`, `api/auth.py`, `api/users.py` |
| 4 | [Containers, ports and startup](#4-containers-ports-and-startup) | `docker-compose.yml`, `frontend/nginx.conf.template` |
| 5 | [CI and merging](#5-ci-and-merging) | `.github/workflows/ci.yml` |

---

## 1. Login, session and first password change

Every failed login looks the same to the caller, and the limits are checked before the password is.

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant N as nginx
    participant A as API
    participant D as PostgreSQL

    B->>N: POST /api/auth/login with email and password
    N->>A: forwarded with X-Request-ID
    rect rgba(108, 71, 255, 0.08)
    Note over A: Counted before the password is checked
    A->>A: 30 tries per address and 5 per address and email, per 5 minutes
    alt a limit is reached
        A-->>B: 429 with Retry-After
    end
    end
    A->>D: find the user by lowercased email
    D-->>A: the user row, or nothing
    A->>A: verify the Argon2id hash, against a dummy hash if there is no such user
    alt unknown email, wrong password or disabled account
        A-->>B: 401 Invalid email or password, the same answer for all three
    else correct
        A->>A: this success is not counted against the limits
        A->>A: sign a token with user id, role, token version and a 15 minute expiry
        A-->>B: 200 with the token and the user
        B->>B: keep the token in localStorage
    end
    opt the account still has a temporary password
        Note over B,A: Events and users answer 403 Password change required, while me, logout and change-password still work
        B->>A: POST /api/auth/change-password with current and new password
        A->>A: at most 5 tries per 5 minutes, the current password must be right
        A->>A: the new password must be different and follow the password rule
        A->>D: store the new hash, clear the temporary flag, raise the token version
        A-->>B: 200 with a fresh token, every earlier token has stopped working
    end
```

**To notice:** a limit counts failures only. Unknown emails are counted too, so the limit cannot be used to find which emails exist.

---

## 2. Fetching events

What happens to `GET /api/events?limit=10&offset=0&severity=HIGH&search=ssh`.

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant N as nginx
    participant A as API
    participant D as PostgreSQL

    B->>N: GET /api/events with the Bearer token
    rect rgba(108, 71, 255, 0.08)
    Note over N: Request limit
    N->>N: 120 a minute per address, bursts of 40
    alt over the limit
        N-->>B: 429 Too many requests
    end
    N->>A: forwarded with X-Request-ID and the client address
    end
    Note over A: The request log wraps the whole request and records the id, status and time
    rect rgba(23, 178, 106, 0.08)
    Note over A,D: Who is calling
    A->>A: check signature, expiry and required claims, else 401
    A->>D: load the user named in the token
    D-->>A: the user row
    A->>A: must be active, with the same token version, else 401
    A->>A: a pending password change gives 403
    end
    A->>A: check limit 1 to 100, offset, severity and search, else 400
    rect rgba(240, 68, 56, 0.07)
    Note over A,D: What this user may see
    A->>D: select events, only the user's own unless the role is admin
    D-->>A: those events
    A->>A: viewers get every IP address removed, from fields and from text
    A->>A: keep events matching severity and search, judged on the text the user can see
    A->>A: count the matches, then cut the page with offset and limit
    end
    A-->>B: 200 with the array of events and the X-Total-Count header
```

**To notice:** the search is judged after IP addresses are removed, so a viewer cannot find an event by an address they are not allowed to see. The total counts only events this user may see.

---

## 3. Logout and revocation

A token stays valid only while the user's `token_version` matches and the account is active, and the user is read from the database on every request.

```mermaid
sequenceDiagram
    autonumber
    participant U as User's browser
    participant A as API
    participant D as PostgreSQL
    participant X as Admin's browser

    Note over U,D: Each token carries the user's token version, for example 0
    U->>A: GET /api/events with the token
    A->>D: load the user
    D-->>A: version 0, active
    A-->>U: 200

    rect rgba(108, 71, 255, 0.08)
    Note over U,D: Logout
    U->>A: POST /api/auth/logout
    A->>D: raise the token version from 0 to 1
    A-->>U: 200
    U->>U: forget the token
    end
    U->>A: the old token is used again, for example a copy of it
    A->>D: load the user
    D-->>A: version 1
    A-->>U: 401, version 0 no longer matches

    rect rgba(240, 68, 56, 0.07)
    Note over X,D: An admin removes access
    X->>A: PATCH /api/users/:id with status disabled
    A->>D: store the new status
    U->>A: next request with a token that has not expired
    A->>D: load the user
    D-->>A: status disabled
    A-->>U: 401
    end

    Note over U,A: A change of role applies at once too, because the role is read from the database and not from the token
    Note over U,A: A token that was never revoked still expires after 15 minutes
```

**Also ends every earlier session:** changing the password (diagram 1) raises the token version. **Known gap:** if the logout request cannot reach the server, the browser still forgets the token, but the server's version is unchanged, so a copy of the token works until it expires.

---

## 4. Containers, ports and startup

### Who talks to whom

```mermaid
flowchart LR
    browser["Browser"]
    subgraph compose["Docker Compose, published on 127.0.0.1 only"]
        subgraph fe["frontend container, nginx"]
            web["port 8088 on the host<br/>serves the React app<br/>CSP and security headers"]
            gate["port 3001 on the host<br/>the API gateway<br/>120 requests a minute per address<br/>60 preflights a minute"]
        end
        be["backend container, FastAPI<br/>port 3001, not published<br/>runs as a non-root user"]
        db[("db container, PostgreSQL 17<br/>not published<br/>volume db-data")]
    end
    browser -->|"loads the page"| web
    browser -->|"API calls with the token"| gate
    gate -->|"adds X-Request-ID and the client address"| be
    be -->|"SQL"| db
```

**To notice:** the database and the API containers publish no ports. The API is reached only through nginx, on `127.0.0.1`, which limits requests before they reach it.

### Startup order

```mermaid
flowchart TD
    up["docker compose up"] --> db["db starts"]
    db -->|"healthy: pg_isready every 10 seconds"| sync["db-sync sets the password from .env on an existing database"]
    sync -->|"POSTGRES_USER or POSTGRES_DB differs from the database"| stop["stops with a message, the API does not start"]
    sync -->|"completed"| be["backend starts: seeds users and events if the tables are empty, then runs the API"]
    be -->|"healthy: port 3001 answers, checked every 10 seconds"| fe["frontend starts: nginx fills in the API address and the ports"]
```

---

## 5. CI and merging

```mermaid
flowchart LR
    push["Branch pushed,<br/>pull request opened against main"] --> ci
    subgraph ci["GitHub Actions: four jobs run side by side"]
        direction TB
        j1["Backend tests<br/>PostgreSQL service, unit and integration tests"]
        j2["Frontend lint, tests and build<br/>eslint, vitest, tsc and vite"]
        j3["Security checks<br/>ruff for real errors, bandit, pip-audit, npm audit"]
        j4["Full stack and live API tests<br/>docker compose up, then real HTTP calls through nginx"]
    end
    ci --> gate{"all four passed?"}
    gate -->|"no"| blocked["merge is blocked<br/>fix it and push again, a newer push replaces the run in progress"]
    gate -->|"yes"| merge["the pull request can be merged"]
    merge --> main["main, where CI runs again on the merge"]
```

**Rules on `main`:** the four checks must pass, force pushes and deleting the branch are refused, and the owner may still push directly.

**To notice:** the checks run on pull requests and on `main`, not on every branch push. They lint for real errors, not formatting or strict typing, which is recorded in `docs/DECISIONS.md`.
