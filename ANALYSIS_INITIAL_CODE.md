# Analysis of the initial code

What we found when reading the starter repository, before any change. Line numbers refer to the starter commit `eb162dc` ("Initial commit"). The review was done by reading the code, the mock data and `docs/api_contract.md`; the starter application was not run.

File paths and line numbers in the **Where** columns are those of the starter, before the project was reorganized into `frontend/` and `backend/`. The starter is a React + Vite frontend with 3 pages (events, users, 404), a login modal, 50 mock events and an API contract, but **no backend**. Nothing in the frontend actually talks to an API.

## Summary

| Severity | Count | Examples |
|---|---|---|
| High | 7 | Two cross-site scripting holes, an open users page, hardcoded and visible passwords, passwords written to the console, no login gate |
| Medium | 7 | Token stored without checking the login result, no error handling, IP addresses exposed everywhere, no route protection or logout |
| Low | 7 | Duplicate code, unused API client, committed build output, unclear data model, missing UX states |

Each finding has a status. **Fixed** means it is solved in the current code (see `README.md` and `docs/DECISIONS.md`); **Changed** means the design changed so the problem no longer exists.

## High

| # | Where | Problem | Why it matters | Status |
|---|---|---|---|---|
| 1 | `src/pages/EventsPage.tsx:54` | The search text is put into the page with `dangerouslySetInnerHTML` ("Showing results for: ...") | Typed or linked markup runs as script in the user's browser (reflected cross-site scripting) | Fixed: rendered as text |
| 2 | `src/pages/EventsPage.tsx:137` | An event's `description` is written with `el.innerHTML = selectedEvent.description` ("render rich text descriptions") | Event text often contains attacker-controlled strings, so this is stored cross-site scripting | Fixed: rendered as text, plus a Content-Security-Policy |
| 3 | `src/pages/UsersPage.tsx:5` | `// TODO: add role check before rendering`: the page has no check, and nothing stops any visitor opening `/users` | Anyone can see and use user management | Fixed: admin-only in the API (403) and in the frontend route |
| 4 | `src/pages/UsersPage.tsx:9-11` | Users and their **plaintext passwords** (`admin123`, `pass456`, `view789`) are hardcoded in the source | Credentials in the repository; weak, guessable passwords | Fixed: users live in the database with Argon2id hashes; seed passwords are generated into `.env` |
| 5 | `src/pages/UsersPage.tsx:96, 110`; `src/types.ts:19` | The users table has a **Password column** showing every password, and the `User` type carries a `password` field | Passwords displayed on screen and in the browser's data | Fixed: the column and the field are gone; the API never returns passwords |
| 6 | `src/api.ts:4`; `src/components/LoginModal.tsx:13` | `console.log("Login attempt:", email, password)` and `console.log("Login:", email, password)` | Credentials written to the browser console in clear text | Fixed: no credential logging |
| 7 | `src/App.tsx:15-23`, `src/components/Navbar.tsx:30` | The login modal can be dismissed (remembered in `sessionStorage`), and the app works fully without logging in; there is no route protection | The "login" protects nothing | Fixed: signed-out visitors see only the login form, and the API requires a token |

## Medium

| # | Where | Problem | Status |
|---|---|---|---|
| 8 | `src/api.ts:10-11`, `src/components/LoginModal.tsx:21-23` | The login response is stored without checking it succeeded: a failed login saves `undefined` as the token. The modal closes immediately, before the answer arrives | Fixed: status is checked, errors are shown |
| 9 | `src/api.ts` (all calls) | `res.json()` is returned without checking `res.ok`; errors are never handled and no timeout is set | Fixed: one API client with status, error and timeout handling |
| 10 | `src/pages/EventsPage.tsx:87, 141, 144, 152`; `data/mock_events.json` | IP addresses (asset and source) appear in the table, the event details and the **Raw Event Data**, and the mock data holds them in the repository | Changed: viewers get no IP addresses or raw data; the rest is documented as a known limit |
| 11 | `src/pages/EventsPage.tsx:102` | **Export** downloads everything shown, including `userId` and IPs, to anyone | Changed: not available to viewers |
| 12 | `src/api.ts` (client side); `docs/api_contract.md` | The contract defines logout, "current user", event by ID and user update, but the client has no function for them, and there is no logout button | Fixed: all nine contract calls exist and are used |
| 13 | `src/pages/EventsPage.tsx:2, 10`; `src/pages/UsersPage.tsx:8` | The events page reads the JSON file directly; the users page keeps its list in local state, so changes vanish on reload | Fixed: both load from the API; data is stored in PostgreSQL |
| 14 | `src/pages/UsersPage.tsx:9-11`; `data/mock_events.json` | The data model does not match: users have IDs `"1"`, `"2"`, `"3"`, events are owned by `usr-001`, `usr-002`, `usr-003` | Fixed: one ID format, so events can be filtered by owner |

## Low

| # | Where | Problem | Status |
|---|---|---|---|
| 15 | `src/api.ts` | The whole API client is **never imported**; `LoginModal` makes its own `fetch` | Fixed: every call goes through `frontend/src/services/api.ts` |
| 16 | `src/api.ts:1`, `src/components/LoginModal.tsx:16` | The API address `http://localhost:3001` is hardcoded in two places | Fixed: `VITE_API_URL` from `.env` |
| 17 | `src/pages/UsersPage.tsx:68` | The new-user password field is `type="text"` (visible while typing), with no strength rule | Fixed: hidden input, strong-password rule, temporary password changed at first login |
| 18 | `src/pages/UsersPage.tsx:113-120` | Delete is a link (`href="#"`) with no confirmation | Fixed: a button with a confirmation step |
| 19 | `dist/`, no `.gitignore` | The built output (`dist/`, 4 files) is committed and there is no `.gitignore`, so `node_modules/` and `.env` could be committed too | Fixed: `.gitignore` added, `dist/` untracked |
| 20 | `src/components/WelcomeBanner.tsx:23` | A banner shows the assignment text ("frontend-only ... Your assignment is to ...") to every user | Fixed: removed |
| 21 | `tsconfig.app.json:22-23, 28` | `noUnusedLocals` and `noUnusedParameters` are off, and `data` is in the compile scope, which is why the unused client went unnoticed | Not changed: noted only |

## Other observations

- **No tests** at all in the starter.
- **No loading, error or empty states** when data is fetched (there was nothing to fetch yet).
- **The contract and the data disagree:** `userId` is on every mock event and in `SecurityEvent` (`src/types.ts:11`), but not in the contract's event shape. We kept `userId` in the response and recorded it in `docs/DECISIONS.md`.
- **Ownership was undefined:** the assignment says users must not access other users' data, but the starter has no notion of who owns an event beyond `userId`. We defined it: analysts and viewers see only their own events, admins see all.
- **Pagination** is mentioned as optional in the contract. It was left out at first and added later as optional `limit` and `offset` parameters, with filters, see the README.
