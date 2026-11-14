# Backend Security Review

## Authentication and authorization configuration

- JWT bearer authentication is configured in `backend/Program.cs:36-67`.
- JWT validation checks issuer, audience, lifetime, and signing key in `backend/Program.cs:43-51`.
- Authorization services are registered in `backend/Program.cs:70`.
- Authentication and authorization middleware are correctly ordered in `backend/Program.cs:128-129`.
- Controllers are mapped in `backend/Program.cs:131`.
- No `backend/appsettings.json` exists. JWT settings are present only in `backend/appsettings.Development.json:11-15`; production startup requires those settings from another configuration source.
- There is no global or fallback authorization policy. Endpoint protection therefore depends on controller and action attributes.

## Findings

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🔴 CRITICAL | `backend/Controllers/AuthController.cs` | 34-35, 48-52, 78-85 | Unauthenticated registration accepts privileged roles, allowing attackers to create Coordinator or ShelterManager accounts and receive privileged JWT claims. | 10/10 |
| 2 | 🟠 HIGH | `backend/Controllers/InventoryController.cs` | 8, 44-55 | Inventory retrieval and creation are unauthenticated, allowing anonymous access and modification of inventory data. | 9/10 |
| 3 | 🟠 HIGH | `backend/Controllers/AssistanceRequestsController.cs` | 59-61, 100-102, 117-119, 159-160 | Sensitive request operations use bare authentication and lack role, ownership, or resource-level checks. Any valid JWT can list requests, override severity, dispatch volunteers, or change status. | 9/10 |
| 4 | 🟠 HIGH | `backend/Controllers/SheltersController.cs` | 11, 46-83 | Class-level authentication allows any authenticated user to create, update, or delete any shelter without role restrictions. | 9/10 |
| 5 | 🟠 HIGH | `backend/Controllers/VolunteersController.cs` | 14, 51-111 | Any authenticated user can create, update, change availability, or delete volunteer records without appropriate role or ownership checks. | 9/10 |

## Existing protected endpoints

- `backend/Controllers/CoordinatorController.cs:12` requires the `Coordinator` role.
- `backend/Controllers/VolunteersController.cs:116-118` restricts duty-status updates to `FieldVolunteer`.
- `SheltersController`, `VolunteersController`, and `AssistanceRequestsController` use class-level authorization, with explicit anonymous exceptions for selected endpoints.

