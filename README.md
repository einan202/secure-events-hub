# Secure Events Hub

Portal for viewing security events and managing users. React + Vite frontend, FastAPI backend, PostgreSQL.
This is a proof of concept.

Documents: [threats](THREATS.md), [analysis of the initial code](docs/ANALYSIS_INITIAL_CODE.md), [decisions](docs/DECISIONS.md), [testing](docs/TESTING.md), [problems solved](docs/debug.md), [flow diagrams](docs/FLOWS.md), [API contract](docs/api_contract.md).

## Run

Diagram: [containers, ports and startup](docs/FLOWS.md#4-containers-ports-and-startup).

Needs Docker with Compose v2 (running), `bash`, `openssl`, and free ports 8088 and 3001.

```bash
git clone https://github.com/einan202/secure-events-hub.git
cd secure-events-hub
./scripts/setup-env.sh
docker compose up -d --build --wait
```

The setup script creates `.env` with random secrets, once. The last command builds the images, seeds the database and starts everything.

### Open the app: http://localhost:8088

Sign in with one of the users below. The API is at http://localhost:3001.

| User | Password in `.env` | Sees |
|---|---|---|
| admin@penguwave.io | `SEED_ADMIN_PASSWORD` | all events, user management |
| analyst@penguwave.io | `SEED_ANALYST_PASSWORD` | own events |
| viewer@penguwave.io | `SEED_VIEWER_PASSWORD` | own events, without IP addresses |

The setup script generated the passwords. To see them, run this in the project folder:

```bash
grep SEED_ .env
```

`.env` keeps the original passwords, also after one is changed in the app.

Keep `.env` while you keep the database. Optional settings are in `.env.example`, tests in [testing](docs/TESTING.md), with a diagram of [CI and merging](docs/FLOWS.md#5-ci-and-merging).

## Authentication

Diagrams: [login and first password change](docs/FLOWS.md#1-login-session-and-first-password-change), [logout and revocation](docs/FLOWS.md#3-logout-and-revocation).

- **Login:** the password is checked against its Argon2id hash. Unknown email, wrong password and disabled account get the same answer. Failed attempts are limited to 5 per account and 30 per address in 5 minutes; nginx also limits all API requests.
- **Session:** a signed token (JWT, HS256), valid for 15 minutes, kept in `localStorage` and sent as `Authorization: Bearer <token>`.
- **Protected pages:** signed-out visitors see only the login form, and the API answers 401 without a valid token. You stay signed in across pages and reloads until the token expires.
- **Every request:** the API checks the signature and expiry, then reloads the user, so disabling, deleting or demoting an account applies at once.
- **Logout:** ends all of that user's sessions, on every device. So do disabling the account, changing the password and an admin resetting it.
- **First login:** a user created by an admin must replace the temporary password before doing anything else. When an admin resets a password, the user signs in and must choose a new one the same way; the admin never sets or sees it.

## Authorization

Diagram: [how a request for events is checked and filtered](docs/FLOWS.md#2-fetching-events).

The API enforces the rules, so calling it directly does not get around them. Hidden links and guarded routes in the frontend are only for usability.

| Capability | Admin | Analyst | Viewer |
|---|---|---|---|
| View events | All | Own only | Own only |
| Open details, search, filter | Yes | Yes | Yes |
| See IP addresses | Yes | Yes | **No** |
| See raw event data | Yes | Yes | **No** |
| Download events (JSON) | Yes | Yes | **No** |
| Manage users (list, add, role, enable/disable, reset password, delete) | Yes | **No** | **No** |
| Log in, log out, change own password | Yes | Yes | Yes |

- **Identity comes only from the signed token**, never from anything else in the request.
- **Every protected route declares its check** (`backend/app/api/deps.py`), and a test calls each one without a token.
- **Other users' events:** queries filter by owner; asking for one returns 404, so IDs cannot be probed.
- **User management** requires the admin role, and admins cannot delete, disable, demote or reset the password of themselves.
- **IP addresses** are removed from viewers' responses, including from free text (bare decimal forms are not recognised).
- **Raw data and download** are hidden from viewers on screen only; the API still returns their own events, without IPs.

## Decision: admins and analysts see real IP addresses

The [threat description](THREATS.md) proposed showing server names instead of IP addresses. I decided to leave this out of scope:

- Admins and analysts need the real addresses to investigate and respond, for example to block a source or match it against firewall logs.
- A source IP is usually an outside address with no server name, and the data has no inventory to map from. Events already show the affected asset's hostname.
- The exposure is limited by role: the API removes IP addresses from everything it sends to viewers.

## Production deployment

The Compose file is for local use. To go live, I would change:

1. **HTTPS:** put a TLS proxy in front, add HSTS, and set `VITE_API_URL` and `CORS_ORIGINS` to the real domain.
2. **Client addresses:** configure nginx to trust that proxy's forwarded address, or all users share one rate limit.
3. **Secrets:** new values from a secret manager instead of `.env`.
4. **Data:** real named accounts and event sources instead of the seeded users and mock events, on a database with backups.

## Known gaps

- The login token is in `localStorage`, so a script on the page could read it (see [decisions](docs/DECISIONS.md#token-storage)).
- After a session expires, an already loaded page stays visible until its next request to the API.
