# Humanitarian Crisis Platform

A web platform for coordinating crisis response. It brings request intake, shelter and volunteer coordination, inventory tracking, AI-assisted decision support, and operational analytics into one interface.

## Project modules

- **Crisis Requests** — submit and manage assistance requests, assess severity, and coordinate response.
- **Shelters** — review shelter capacity and manage shelter information.
- **Volunteers** — manage volunteer profiles and coordinate field assignments.
- **Inventory** — track supplies and available resources.
- **AI Governance** — review AI-assisted decisions and their audit records.
- **Analytics & SitRep** — view operational summaries and situation-report analytics at `/analytics`.
- **Live crisis updates** — the ASP.NET Core SignalR hub is available at `/crisishub` (hub name: `CrisisHub`).

## Technology stack

- **Frontend:** React, TypeScript, Vite, Axios, and Microsoft SignalR client
- **Backend:** ASP.NET Core 10 Web API, Entity Framework Core, ASP.NET Core Identity, JWT authentication, and SignalR
- **Database:** Microsoft SQL Server
- **AI services:** backend classification, decision-support, and resource-matching services

## Ports and URLs

| Service | URL |
| --- | --- |
| Frontend (Vite) | <http://localhost:5173> |
| Backend API base | <http://localhost:5129/api> |
| Swagger UI (Development) | <http://localhost:5129/swagger> |
| SignalR `CrisisHub` | <http://localhost:5129/crisishub> |
| SQL Server | `localhost:1433` |
| Analytics & SitRep page | <http://localhost:5173/analytics> |

The backend listens on port `5129` for local development. Docker maps host port `5129` to container port `8080`. The frontend's API and SignalR clients use port `5129`.

## Local development

### Prerequisites

- .NET 10 SDK
- Node.js and npm
- SQL Server, available locally on port `1433` (or update the connection string below)
- The `dotnet-ef` CLI tool for applying EF Core migrations. Install it if needed with `dotnet tool install --global dotnet-ef`.

### Start the backend

From the repository root, configure the local SQL Server connection and JWT settings in the terminal where you will run the backend. For PowerShell:

```powershell
$env:ConnectionStrings__DefaultConnection = "Server=localhost,1433;Database=HumanitarianPlatformDb;User Id=sa;Password=<your-sql-password>;TrustServerCertificate=True;Encrypt=False"
$env:Jwt__Key = "<a-long-random-signing-key>"
$env:Jwt__Issuer = "HumanitarianPlatform.API"
$env:Jwt__Audience = "HumanitarianPlatform.API"
dotnet ef database update --project backend
dotnet run --project backend --launch-profile http
```

The `http` launch profile serves the API at `http://localhost:5129`. Use a SQL Server account and password configured for your own instance.

### Gmail SMTP email verification and password resets

Registration and password reset send 6-digit email codes through the same SMTP sender. Configure Gmail SMTP credentials with .NET user-secrets from the repository root; no Gmail credentials belong in `appsettings.json`. Create a Gmail App Password first, then set:

```powershell
dotnet user-secrets init --project backend
dotnet user-secrets set "Email:SmtpHost" "smtp.gmail.com" --project backend
dotnet user-secrets set "Email:SmtpPort" "587" --project backend
dotnet user-secrets set "Email:Username" "<your-gmail>" --project backend
dotnet user-secrets set "Email:Password" "<gmail-app-password>" --project backend
dotnet user-secrets set "Email:FromAddress" "<your-gmail>" --project backend
dotnet user-secrets set "Email:FromName" "Human Aid" --project backend
```

The previous `Smtp:*` settings remain supported as a fallback.

### Start the frontend

In a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open <http://localhost:5173>.

## Docker

From the repository root, start the API and SQL Server:

```sh
docker compose up --build
```

The API is available at <http://localhost:5129>; Swagger is available at <http://localhost:5129/swagger> in the configured Development environment. Compose sets the API connection string to use the `db` service and persists SQL Server data in a named volume.

Compose starts SQL Server but does not apply EF Core migrations. Once the database is healthy, open a second terminal and apply the migrations from the repository root. Set `SA_PASSWORD` to the same value used by Compose, or use its development fallback:

```powershell
$sqlPassword = if ($env:SA_PASSWORD) { $env:SA_PASSWORD } else { "YourStrong@Passw0rd" }
$env:ConnectionStrings__DefaultConnection = "Server=localhost,1433;Database=HumanitarianPlatformDb;User Id=sa;Password=$sqlPassword;TrustServerCertificate=True;Encrypt=False"
dotnet ef database update --project backend
```

Set these variables in the environment before running Compose to override its defaults:

| Variable | Purpose |
| --- | --- |
| `SA_PASSWORD` | SQL Server `sa` password; also used in the API's Compose connection string |
| `JWT_KEY` | Compose override for the API's `Jwt__Key` signing key |
| `JWT_ISSUER` | Compose override for the API's `Jwt__Issuer` |
| `JWT_AUDIENCE` | Compose override for the API's `Jwt__Audience` |

For local backend runs, `ConnectionStrings__DefaultConnection`, `Jwt__Key`, `Jwt__Issuer`, and `Jwt__Audience` are standard .NET configuration environment variables (the double underscore represents a configuration-section separator). The issuer and audience default to `HumanitarianPlatform.API` when omitted. Compose constructs `ConnectionStrings__DefaultConnection` automatically for its `db` service.

> **Development-only defaults:** Compose includes a fallback SQL Server password (`YourStrong@Passw0rd`) and JWT signing key (`DevelopmentOnlySigningKey-ReplaceBeforeProduction-1234567890`) so a development instance can start without additional setup. These values are public, insecure development defaults—always provide your own strong values and never use them in production.

## Database seed data

EF Core migrations create and update the database schema and seed the application roles (`Coordinator`, `ShelterManager`, and `FieldVolunteer`). Operational data and users are not seeded except for the development-only default Coordinator account documented below.

## Development-Only Default Coordinator Account

When the backend is running with `ASPNETCORE_ENVIRONMENT=Development`, it seeds this account automatically if it does not already exist:

| Field | Value |
| --- | --- |
| Email | `coordinator@humanaid.local` |
| Password | `Coord@1234!` |
| Role | `Coordinator` |

This account is development-only and is never seeded in Production.

## QA & Demo

- [End-to-end QA verification](docs/QA_VERIFICATION.md)
- [Live demo script](docs/DEMO_SCRIPT.md)
