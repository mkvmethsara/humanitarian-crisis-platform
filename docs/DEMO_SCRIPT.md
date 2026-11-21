# Live Demo Script

**Target duration: 5–8 minutes**

## Before the demo

Use either local SQL Server or Docker Compose for the backend and database. Compose starts the API and SQL Server, but not the frontend; start Vite separately.

### Option A: Local backend

Configure the SQL Server connection and JWT settings, then apply migrations as described in the root README. From the repository root, start the API:

```powershell
dotnet run --project backend --launch-profile http
```

The API listens at `http://localhost:5129`.

### Option B: Docker backend and database

From the repository root:

```sh
docker compose up --build
```

Compose exposes the API at `http://localhost:5129` and SQL Server at port `1433`. Compose does not apply EF Core migrations; apply them after the database is healthy, following the root README.

### Frontend

In another terminal:

```powershell
cd frontend
npm run dev
```

Open `http://localhost:5173`.

### Demo accounts

- **Coordinator:** `coordinator@humanaid.local` / `Coord@1234!`. This account is seeded only when the backend runs in the Development environment; it is not a production account.
- **FieldVolunteer and ShelterManager:** create both accounts through `/register` before the demo. Those are the selectable self-registration roles; use the FieldVolunteer account for the dispatch lifecycle.

Pre-create the two accounts and have their credentials ready to keep the live demo within time.

## Walkthrough

| Time | Action |
| --- | --- |
| 0:00–0:45 | Open `/` and introduce the public crisis intake. Submit a sample SOS request to show that a person can ask for help without logging in. |
| 0:45–1:45 | Sign in as the Coordinator. Show the overview and open the profile menu to point out the signed-in email and role. Open Notifications and show the alert list/read control. |
| 1:45–2:45 | Go to `/requests`, find the new SOS, and dispatch the available FieldVolunteer. Point out that the volunteer is now unavailable while assigned. |
| 2:45–4:30 | Sign out and sign in as the FieldVolunteer. Open the assignment, select **Acknowledge**, then **En Route**, and finally **Resolve**. Show that resolving the request restores the volunteer's availability. |
| 4:30–5:15 | Sign back in as Coordinator, return to the request, and **Close** it to complete the Public SOS → Dispatch → Acknowledge → En Route → Resolve → Close lifecycle. |
| 5:15–6:15 | Sign in as ShelterManager and open `/shelters`. Briefly demonstrate the role-specific shelter view, then show that a protected route outside that role redirects to the ShelterManager landing page. |
| 6:15–7:15 | Sign in as Coordinator again, visit `/analytics` and `/ai-governance`, and close with the recorded QA result: all active route and lifecycle checks passed, with zero 403 console/network errors. |

If running short, pre-create the accounts and skip re-entering credentials during the walkthrough; preserve the role switches for the lifecycle and RBAC demonstration.
