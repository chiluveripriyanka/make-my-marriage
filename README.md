# Make My Marriage

Make My Marriage is a full-stack wedding-management application for collaboratively planning and managing Indian weddings.

## Technology stack

- Next.js App Router
- React
- TypeScript
- MongoDB with Mongoose
- Zod validation
- Custom server-side session authentication
- Vitest

## Requirements

- Node.js 18.18 or newer
- npm
- MongoDB

## Local setup

Install the dependencies:

```bash
npm install
```

Create the local environment file from the example:

```bash
cp .env.example .env.local
```

Update `MONGODB_URI` in `.env.local`, then start the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## MongoDB setup

Wedding creation saves a wedding and its Admin membership in one transaction.
Use MongoDB Atlas or a replica set; standalone MongoDB does not support this flow.
Compass is a database client, not a database server.

For local development with Docker Desktop installed:

```bash
docker compose up -d --wait
docker compose exec mongo mongosh --quiet --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"localhost:27017"}]})'
docker compose exec mongo mongosh --quiet --eval 'db.hello().isWritablePrimary'
```

Run `rs.initiate` only once for a new volume. Wait until the final command returns
`true`, then use the replica-set URI in `.env.example` for both Next.js and Compass.
Port 27017 must be free. This local database has no authentication and is bound
to loopback; it is not a production configuration. `docker compose down` preserves
the named data volume. Atlas users should use their own URI instead.

## Local secrets and authentication

`.env.local` and `.mcp.json` are ignored local configuration files. Copy
`.mcp.example.json` to `.mcp.json` and supply the Stitch key only in that local
file or your MCP client's secret store. Never commit keys. If the previous key
was shared, revoke/rotate it in its Google project and update the local config.

Authentication currently supports signup, login, and logout. Password reset has
been removed. Resend credentials are needed only for wedding invitations. `APP_URL` is retained for origin
validation and must match the actual browser origin, including its port.

Signup/login share a MongoDB-backed aggregate limit of 100 attempts per 15-minute
window, checked before parsing the body or performing password hashing. Each
account/action also allows 10 attempts per window. Client-supplied forwarding
headers are not trusted. The aggregate cap protects against rotating email
addresses but can temporarily affect all users during an attack; production
deployments should additionally enforce per-IP limits at a trusted edge proxy.

## Wedding team invitations

Open Dashboard → Your Wedding Team. Admins can invite an email as Manager (the
default) or Admin, and resend pending or expired invitations. Managers can view
the active team. Membership starts only when the recipient signs in with the
invited email and presses Accept Invitation. Login/signup preserves the invitation.
Each account can belong to only one wedding; acceptance uses a MongoDB transaction.

Add these local settings to `.env.local` and restart the server:

```dotenv
APP_URL=http://localhost:3000
RESEND_API_KEY=your-local-resend-key
RESEND_FROM_EMAIL=Make My Marriage <invitations@your-verified-domain.example>
```

Use a verified sender in Resend and a publicly reachable HTTPS `APP_URL` when
inviting people on other devices. See [Resend sending documentation](https://resend.com/docs/api-reference/emails/send-email).
No email credentials are exposed to the browser. Only token hashes are stored;
links last seven days. Resending rotates the token and invalidates the old link.
Sending is limited to ten attempts per wedding per 15 minutes, with a one-minute
resend cooldown. A provider failure leaves a pending invitation with delivery
unconfirmed so the admin can resend. “Sent” means accepted by the email provider,
not confirmed inbox delivery. Admins can change other members' Admin/Manager roles
or remove their wedding membership with confirmation. Accounts and historical
activity remain intact. Self-removal and self-role changes are blocked, and
transactional changes preserve at least one Admin even during concurrent requests.
Revoking pending invitations is outside this increment.

Accepted invitations open Wedding Members directly. Normal login opens the
dashboard; the workspace header links directly to Wedding Team.

Run database invitation checks against your configured replica set with
`RUN_INVITATION_DB_TESTS=1 npm test -- tests/integration/invitations.test.ts`.
These create uniquely named temporary records, mock email delivery, and clean up
their own records afterward. The normal test run skips database integration.

## Wedding events

Admins and Managers can create, edit, and remove ceremonies at `/app/events`.
Times are entered/displayed in Asia/Kolkata and stored in UTC. End time, venue,
address, and notes are optional; overnight events require an explicit end date.
Removal archives the event, preserving records for future references. The dashboard
shows live wedding details, event counts, upcoming ceremonies, and task data;
unfinished planning sections remain labelled sample data.

`tests/events-browser.mjs` exercises the production build in Chrome against a
uniquely named temporary `mmm_events_e2e_*` database on the configured MongoDB
server. It never writes to the configured app database and drops only its own test
database afterward. The database account must allow creating/dropping that test
database. Run `npm run build` first, then run
`PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node tests/events-browser.mjs`.
Install Playwright separately for this optional check. `CHROME_PATH` overrides the
default macOS Chrome executable; `EVENTS_TEST_PORT` overrides port 3101.
Screenshots are written to `/tmp/mmm-events-*-verified.png`.

## Wedding tasks

Admins and Managers can manage tasks at `/app/tasks`, including optional event
links, member assignments, due dates, priorities, and completion status. All Tasks,
My Tasks, Completed, filters, and pagination use the current wedding's records.
Due dates are calendar dates displayed consistently across browser timezones;
overdue labels use the current date in Asia/Kolkata. Removing a task permanently
deletes only that task. Archived events and removed members display as unavailable
on existing tasks, which can be reassigned or cleared. The dashboard shows live
completion totals and the next four pending duties, with working task actions.

After `npm run build`, run
`PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node tests/tasks-browser.mjs`
for Chrome checks covering CRUD, filters, dashboard integration, access isolation,
historical references, and hydration. Like the event checks, this uses and drops
only a unique temporary `mmm_tasks_e2e_*` database. `TASKS_TEST_PORT` overrides port
3110, and `CHROME_PATH` overrides the Chrome executable. Screenshots are written
to `/tmp/mmm-tasks-*-verified.png`.

## Wedding guests

The Guest List at `/app/guests` follows the approved individual-person design:
one record is one person, and an optional family/group label does not add extra
headcount. Admins and Managers can add, edit, and remove guests, record optional
phone/email details, choose Bride/Groom/Both affiliation, and link existing events.
Shared household contact details are allowed. Search covers name, phone, email,
and family/group; side/event filters combine with search and eight-row pagination.
Dashboard guest totals and side counts use saved records. Removing one guest leaves
other family members and wedding events unchanged. Existing archived event links
remain visible as unavailable and can be kept or cleared when editing.

Invitation sending, tokens, RSVP, import, and party-size management are deferred.
The individual-person contract supersedes the older party/invitation proposal in
the database design for this increment. Guests are not authenticated workspace members.

After `npm run build`, run
`PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node tests/guests-browser.mjs`.
This optional Chrome check creates and drops only its unique `mmm_guests_e2e_*`
database, covering guest flows, access controls, dashboard counts, and CSS loading
after navigation. `GUESTS_TEST_PORT` overrides port 3111; `CHROME_PATH` overrides
the Chrome executable. Screenshots are saved to `/tmp/mmm-guests-*-verified.png`.

## Development commands

```bash
npm run dev        # Start the development server
npm run build      # Create a production build
npm run start      # Start the production server
npm run lint       # Run ESLint
npm run typecheck  # Run the TypeScript compiler checks
npm test           # Run the test suite
```

## Project structure

```text
src/app/       Next.js routes, layouts, and pages
src/config/    Environment and application configuration
src/server/    Database, authentication, and HTTP utilities
src/types/     Shared TypeScript types
tests/         Unit and integration tests
docs/          Product, database, and system design documents
```

## Documentation

- [Product requirements](docs/PRD.md)
- [System design](docs/SYSTEM_DESIGN.md)
- [Database design](docs/DATABASE_DESIGN.md)
