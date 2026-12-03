# ShepherdMeet

ShepherdMeet helps parishioners find and book a 30-minute meeting with their
parish priest. Schedule administrators set weekly hours and date-specific
exceptions. The API resolves bookings against the current schedule and
PostgreSQL enforces that appointments cannot overlap, even when requests reach
different API instances.

[Open the live church application](https://shepherdmeet.vercel.app/) · [Run the recruiter demo locally](#local-public-demo)

The hosted church application uses Google sign-in. The account-free recruiter
demo in this branch is available locally and requires a dedicated deployment
before it can be offered publicly.

## Recruiter demo

1. Open the demo sign-in screen and choose **Explore as Parishioner**.
2. Open **Book a meeting**, choose an available time, and confirm. The
   **Appointments** page shows the new booking alongside seeded upcoming
   and past appointments. You can cancel the booking there.
3. Choose **Exit demo**, then **Explore as Administrator**. Review and
   cancel fictional appointments or open **Manage availability** to add
   weekly hours and change availability for a specific date.
4. Choose **Reset demo** to restore the fictional schedule for your current role.

The application uses the same calendar, confirmation flow, availability editor,
and scheduling service in demo mode. Fixture dates move forward with the
church-local date. Each workspace starts with upcoming and past appointments,
booked and open times, weekly openings, and a date-specific block.

## Screenshots

Captured from the local application with disposable databases and synthetic
appointments.

| Sign-in with demo options | Parishioner dashboard |
| --- | --- |
| ![Google sign-in above the two demo options](docs/demo-login.png) | ![Parishioner demo dashboard with upcoming appointments and history](docs/demo-parishioner.png) |
| **Appointment booking** | **Administrator availability** |
| ![Demo booking calendar with open and booked times](docs/demo-booking.png) | ![Demo administrator availability editor in light mode](docs/demo-availability.png) |

[Administrator editor in dark mode](docs/demo-availability-dark.png) ·
[Mobile sign-in with stacked demo cards](docs/demo-mobile.png)

## Features

- Book and cancel appointments and view appointment history.
- Open recurring weekly hours within a selected date range and make exceptions
  for individual dates.
- Sign in with Google for the church workspace. The API enforces parishioner,
  schedule administrator, and account administrator access.
- Use the responsive calendar and dashboards with the device color scheme or
  a light or dark preference saved in the browser.
- Explore both roles without an account in the isolated demo. Demo
  administrators can review and cancel fictional appointments in their workspace.

## Architecture

React 18 and React Router render the frontend with CSS design tokens. Create
React App builds the static bundle, and nginx serves it in a Docker container.
The C# API uses ASP.NET Core 8 Minimal APIs, EF Core, and Npgsql with PostgreSQL.
The live app runs on Vercel with Neon PostgreSQL. The repository routes
`/api/*` to the backend on the same origin. GitHub Actions builds both
containers' application code and tests the API against disposable PostgreSQL 16.

```mermaid
flowchart LR
    Visitor[Browser] --> ChurchWeb[Church React and nginx]
    ChurchWeb --> ChurchAuth[ASP.NET Core and Google OAuth]
    ChurchAuth --> ChurchSchedule[Church scheduling and authorization]
    ChurchSchedule --> ChurchDB[(Church PostgreSQL)]

    Visitor --> DemoWeb[Demo React and nginx]
    DemoWeb --> DemoAuth[ASP.NET Core demo cookie and role]
    DemoAuth --> Lease[PostgreSQL workspace lease]
    Lease --> DemoSchedule[Shared scheduling code]
    DemoSchedule --> DemoDB[(Dedicated demo PostgreSQL)]
    DemoDB --> Workspace[One schema per leased workspace]

    CI[GitHub Actions] --> Tests[React tests and disposable PostgreSQL]
    CI --> Review[Reviewed deployment]
    Review --> ChurchWeb
    Review --> DemoWeb
```

### Concurrency-safe appointment booking

The client submits an availability ID. The API derives the appointment from
the selected slot and authenticated user, validates the interval and existing
blocks, and writes under a transaction-scoped PostgreSQL advisory lock. A
unique appointment-to-slot index rejects duplicate claims on the same slot. A
GiST exclusion constraint also rejects overlapping UTC intervals on different
slots. Intervals are half-open, so adjacent appointments are valid. A stale or
competing booking receives HTTP 409. Cancellation removes the appointment
while preserving the availability record and any schedule block.

### Timezone-aware scheduling

Availability represents church-local wall time. New appointments store exact
start and end instants as PostgreSQL timestamps with time zone. The API rejects
openings that cross skipped or ambiguous daylight-saving times. Weekly hours
expand into dated slots. Date-specific blocks take precedence over weekly
openings and can be restored by explicitly opening that date. The API rejects
partial overlaps with off-grid legacy blocks.

### Authentication and authorization

Google OAuth establishes an HTTP-only cookie session, secured over HTTPS in
production. PostgreSQL stores the ASP.NET Core Data Protection key ring so
multiple API instances can validate sessions. The API checks appointment
ownership and enforces independent schedule and account administrator
allowlists. The church availability endpoint returns calendar states without
attendee information. State-changing browser requests are checked against
configured origins.

### Secure demo architecture

The proposed hosted setup uses a separate origin, API deployment, PostgreSQL
database, database credentials, cookie, and Data Protection key ring. The
demo process accepts only the demo database connection, uses server-assigned
fictional identities and roles, and has no integrations that send email or
notifications. The development fixture sign-in is registered exclusively
under the ASP.NET Core Development environment and is separate from the
public demo endpoint.

The demo database has 16 reusable workspace schemas. Each schema contains its
own users, slots, appointments, migration history, and exclusion constraint.
A signed cookie references a lease, and the API locks and validates the lease
before database access. The database connection searches only that workspace
schema for scheduling tables. A lease expires after 30 minutes of inactivity or
two hours total. Exit releases the lease. Reset rebuilds fictional fixtures
and preserves the current role. An expired or released workspace is cleaned
before the next assignment, so retained data and workspace count stay bounded.
Visitors can change roles by exiting and selecting the other role.

The demo limits entry requests per API instance and applies a shared budget
of 120 mutation requests per lease. Availability edits are limited to the
next 60 days. A full workspace pool returns a retry message. Application-level
leases isolate visitors from each other, while the separate database and
credentials isolate the demo deployment from church data. The church
application's existing anonymous availability endpoint remains independently
reachable on the church origin and returns slot states only.

## Local development

Prerequisites are Docker with Compose, or .NET 8, Node.js 20, npm, and
PostgreSQL 16. Python 3 and the PostgreSQL client tools are required for the
integration tests.

```sh
cp .env.example .env
docker compose up --build
```

Open [localhost:3000](http://localhost:3000). Compose starts PostgreSQL on
port 5433 and the API on 5209, applying migrations before the API starts.
This uses the Development fixture sign-in and a disposable church-style
database. Google OAuth configuration is optional for this workflow.

For standalone development, start local PostgreSQL and create a database,
then run the API from the repository root. Set `PGUSER` or `PGPASSWORD`
for your local PostgreSQL setup when required.

```sh
createdb -h localhost -p 5433 -U postgres shepherdmeet
export ASPNETCORE_ENVIRONMENT=Development PORT=5209
export ConnectionStrings__DefaultConnection='Host=localhost;Port=5433;Database=shepherdmeet;Username=postgres'
dotnet run --project backend -- --migrate
dotnet run --project backend
```

In a second terminal:

```sh
cd frontend
npm ci
npm start
```

### Local public demo

Use a second, empty local database. In the API terminal:

```sh
createdb -h localhost -p 5433 -U postgres shepherdmeet_demo
export ASPNETCORE_ENVIRONMENT=Development PORT=5211
export ConnectionStrings__DefaultConnection=''
export ConnectionStrings__DemoConnection='Host=localhost;Port=5433;Database=shepherdmeet_demo;Username=postgres'
export Demo__PublicInstance=true
export FrontendUrl=http://localhost:3001 AllowedOrigins=http://localhost:3001
dotnet run --project backend -- --provision-demo
dotnet run --project backend
```

In a second terminal, open [localhost:3001](http://localhost:3001) after running:

```sh
cd frontend
npm ci
PORT=3001 REACT_APP_API_URL=http://localhost:5211/api npm start
```

To exercise navigation from a separate local church frontend, set its API's
`Demo__PublicUrl=http://localhost:3001`. Set
`Demo__ExitUrl=http://localhost:3000` on the demo API to send visitors back.

### Configuration

| Setting | Scope and purpose |
| --- | --- |
| `ConnectionStrings__DefaultConnection` | Church API only. PostgreSQL URL or Npgsql connection string. Empty on the public demo API. |
| `Authentication__Google__ClientId`, `Authentication__Google__ClientSecret` | Church API only. Register `<church-origin>/api/signin-google` as the callback. |
| `AdminEmails`, `AccountAdminEmails` | Independent church schedule and account administrator allowlists. Use comma-separated Google account emails. |
| `FrontendUrl`, `AllowedOrigins` | Each API's frontend origin and comma-separated allowed browser origins. |
| `Scheduling__TimeZone` | IANA timezone. Defaults to `America/Los_Angeles`. |
| `Demo__Enabled` | Development fixture sign-in toggle. Defaults on in Development. |
| `Demo__PublicUrl` | Optional demo origin advertised by the church API. Leave empty to hide public demo links. |
| `Demo__PublicInstance` | Enables the public demo API on the separate demo deployment. Defaults off. |
| `ConnectionStrings__DemoConnection` | Dedicated demo database and role. Use a direct or session-pooled PostgreSQL connection for provisioning. |
| `Demo__ExitUrl` | Optional church origin used when exiting the demo. |
| `REACT_APP_API_URL` | Frontend build-time API base. Standalone default is `http://localhost:5209/api`; container default is `/api`. |

## Testing and CI

```sh
dotnet restore ShepherdMeet.sln
dotnet build ShepherdMeet.sln --no-restore
dotnet test ShepherdMeet.sln --no-build
```

The .NET solution has no standalone unit test project. The backend behavioral
suite exercises running APIs and PostgreSQL. Start the church-style
Development API on 5209 and another instance on 5210 against the same
disposable database. Provision the second database for demo mode and start
two demo API instances on 5211 and 5212.

```sh
export PGHOST=localhost PGPORT=5433 PGUSER=postgres PGDATABASE=shepherdmeet
SHEPHERDMEET_SECOND_TEST_URL=http://localhost:5210/api python3 -B tests/scheduling_integration.py
psql -v ON_ERROR_STOP=1 -f tests/appointment_constraints.sql

SHEPHERDMEET_DEMO_TEST_DATABASE=shepherdmeet_demo \
  SHEPHERDMEET_SECOND_DEMO_TEST_URL=http://localhost:5212/api python3 -B tests/demo_integration.py
PGDATABASE=shepherdmeet_demo PGOPTIONS='-c search_path=demo_workspace_1' \
  psql -v ON_ERROR_STOP=1 -f tests/appointment_constraints.sql
```

The API suites exercise concurrent bookings across instances, owner-only
cancellation, date overrides, DST validation, independent demo bookings at
the same time, replay after lease expiry, and cookie and data isolation. SQL
assertions verify overlap and duration constraints directly in PostgreSQL.
GitHub Actions also checks repeated provisioning and verifies the development
sign-in route is absent when ASP.NET Core runs in Production.

```sh
cd frontend
npm ci
npx --no-install eslint src --ext .js
CI=true npm test -- --watchAll=false --runInBand
CI=true REACT_APP_API_URL=/api npm run build
```

Frontend tests cover booking, theme preference, both demo cards, pending and
failed sign-in, reset, and exit.

## Deployment checklist

- [ ] Create a separate demo project and an empty PostgreSQL database with a
  dedicated credential that has no access to the church database. Confirm the
  demo project has no church secrets or integration credentials.
- [ ] Set the demo settings above. Use HTTPS and same-origin frontend/API routing.
  Provision workspace schemas with `dotnet ShepherdMeet.dll --provision-demo`
  against the dedicated database before serving demo traffic. Run future demo
  schema provisioning with demo traffic disabled.
- [ ] Deploy both containers to the demo project. Check `/api/health` and
  `/api/auth/options`, then start both roles. Verify booking, cancellation,
  an availability edit, reset, exit, cookie scoping, and workspace independence.
- [ ] Deploy the church frontend and backend together. Set `Demo__PublicUrl`
  only after the demo checks pass. Verify production Google sign-in and make
  sure demo cookies do not authenticate on the church origin.
- [ ] To disable public entry, remove `Demo__PublicUrl` from the church
  deployment and disable access to the demo deployment. Removing the links
  alone leaves the demo origin reachable directly.

This change adds no church database migration. Existing church deployments
still need the repository's migrations, including
`20261127180000_ProtectAppointmentSlots`. Apply those explicitly with
`dotnet ShepherdMeet.dll --migrate` under the existing rollout procedure.

## Known limitations

- The application schedules one priest. Weekly availability expands over a
  bounded date range rather than storing indefinite recurrence rules.
- Historical appointments without slot IDs and UTC intervals remain readable.
  Ambiguous recorded times are conservatively treated as potential conflicts.
  If a legacy booking removed its slot, canceling that booking does not
  recreate the slot automatically.
- The demo pool supports up to 16 active visitors. Reset restores the current
  role's fixtures and keeps the same lease expiry and mutation budget.
- The demo has been exercised locally. A hosted demo, production Google
  sign-in and deployment-specific cookie behavior still require verification
  during rollout.
