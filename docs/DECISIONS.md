# Decisions

| Decision | Reason |
|---|---|
| FastAPI and PostgreSQL behind the existing React frontend | Built-in request validation and persistent, relational storage |
| Argon2id password hashes; 8+ characters with lowercase, uppercase, number and special character | Resists guessing and database theft |
| 15 minute signed token, no renewal; the user is reloaded on every request | Limits a stolen token; logout and disabling apply at once |
| Analysts and viewers see their own events, admins see all | No access to other users' data |
| Viewers get no IP addresses, removed by the API | Hiding them only on screen would not protect them |
| Admins and analysts see real IP addresses, not server names | They need them to investigate, and a source IP usually has no server name |
| Admin-created users must change their password at first login | The admin knows the temporary one |
| An admin's password reset makes the user choose a new one at next sign-in | The admin never knows the password; the user is signed out everywhere. Without a mail server it cannot help someone who forgot theirs |
| Login limits in the API, request limit in nginx | Slows guessing and floods without extra services |
| Filtering runs after IP removal, not in the database | A viewer cannot find an event by a hidden address. Fine for thousands of events, not millions |
| Logs as JSON lines with a request id; no passwords, tokens or bodies | Searchable, without leaking secrets |

## Token storage

The token is kept in `localStorage`. An `HttpOnly` cookie is better, because scripts on the page could not read it, but it needs CSRF protection and departs from the Bearer token in the API contract. The risk is limited meanwhile: the cross-site scripting holes are fixed, a Content-Security-Policy is set, tokens are short-lived and can be revoked. Moving to cookies is the next step.

## Differences from the API contract

- Non-admins get only their own events; viewers get no `assetIp` or `sourceIp`.
- Events include `userId`, which every mock event has.
- `GET /api/events` accepts optional `limit` (1-100), `offset`, `severity` and `search`; the total is in `X-Total-Count`. Without them the response is as in the contract.
- Added `POST /api/auth/change-password`, `POST /api/users/:id/reset-password` and `GET /api/health`.
- Unknown fields and weak passwords return 400; too many requests return 429.
