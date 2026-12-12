# Testing

Run `./scripts/setup-env.sh` once first.

- The frontend tests need Node.js 20.19 or newer.
- The live tests and the rate limit check need the stack running (`docker compose up -d --wait`).
- The live tests sign in as the seeded admin with the password in `.env`, so they fail if it was changed in the app.

| Suite | Command |
|---|---|
| Backend unit and integration | `docker compose run --rm --build backend-tests` |
| Real HTTP calls to the running stack | `docker compose run --rm --build live-tests` |
| Frontend | `cd frontend && npm install && npm test` |
| Rate limits, on the running stack | `./scripts/check-rate-limits.sh` |

## What is covered

- **Sign-in:** password rule limits, identical answers for every failed login, forged and expired tokens, logout and revocation, rate limits, forced password change, admin password reset.
- **Authorization:** every protected route without a token and with the wrong role, other users' events, admin self-lockout.
- **Data:** IP removal in all viewer responses, including inside text; paging, filters and invalid parameters.
- **Frontend:** route guards, markup shown as text, paging, errors and timeouts.

There are no browser end-to-end tests. CI runs these suites, lint and security scans on every pull request.
