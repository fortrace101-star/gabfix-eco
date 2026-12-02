# Auth: Staff Access Specification

**Start here.** This is the specification and index for staff authentication across the Gabfix ecosystem. It says *what* the system must do and *why*. The other documents say how to build, test, secure and run it.

| Document | Read it to… |
|---|---|
| **Auth.md** (this file) | Understand the requirements, roles, flows and design decisions |
| [Auth_Implementation_Guide.md](Auth_Implementation_Guide.md) | Build or verify the feature, step by step, with acceptance criteria |
| [Auth_API_Reference.md](Auth_API_Reference.md) | Get exact request/response shapes, error codes and limits |
| [Auth_Security.md](Auth_Security.md) | Understand the threat model, controls and rules you must not break |
| [Auth_Test_Plan.md](Auth_Test_Plan.md) | Prove it works: automated and manual test cases with IDs |
| [Auth_Operations_Runbook.md](Auth_Operations_Runbook.md) | Configure, deploy, roll out and operate it |

---

## 1. Scope

**In scope:** how *staff* get an account, sign in, and recover access, in two apps:

- **admin-web**: the admin dashboard (React + Vite).
- **erp-app**: the technician / staff app (Expo / React Native).
- **backend**: Supabase (Postgres + Auth) and the single `api` edge function.

**Out of scope:** customer sign-in (client-app, unchanged), staff deactivation (existing process), role/capability definitions (existing `role_capabilities`), SMS provider selection (open decision D12).

## 2. Requirements (as stated by the product owner)

These are the original requirements. Every later section traces back to one of them.

| ID | Requirement |
|---|---|
| R1 | The **developer gives a master code**. Entering it on the admin dashboard opens a **sign-up page** that creates an account with **full administrator rights**, the same as the administrator that exists today. |
| R2 | If an administrator **forgets their credentials**, the **same master code recovers the account** and **reinstates them in their position**. |
| R3 | All other accounts (customer support, technicians, any other role) are created through the administrator. The administrator **creates a code and gives it to the person**. Each code is **assigned to a role**. |
| R4 | When the person creates the account with that code, the system holds that specific person's account and information, with the role the code carried. |
| R5 | The **same workflow applies to the technician app**: no account without a code from the administrator; the code's role decides what the app shows. |
| R6 | If someone **forgets their credentials**, they ask the administrator for a code that is **random and generated on the fly**, which lets them recover the account. |
| R7 | **2FA**: after entering the code, the person verifies with an **OTP sent to the phone number they registered with**. The administrator registers a phone number too. Access to the application is granted only after the OTP is verified. |

## 3. Glossary

| Term | Meaning |
|---|---|
| **Master code** | A secret (`ADMIN_MASTER_CODE`) held by the developer/owner. Creates or recovers *owner* accounts on the admin dashboard only. Not stored in the database. |
| **Access code / invite code** | One-time code issued by an owner. Bound to a role (and optionally a phone). Lets one person create one account. |
| **Recovery code** | One-time, random code issued by an owner for one specific person. Lets that person reset their password. |
| **Challenge** | A pending sign-up, sign-in or recovery waiting for the phone OTP. Identified by a `challengeId`. |
| **OTP** | The 6-digit code texted to the person's registered phone. |
| **Surface** | Which app is calling: `admin` (admin dashboard) or `erp` (technician/staff app). |
| **Owner** | A profile with role `admin`. |
| **Echo mode** | Dev-only behaviour: with no SMS channel, on a local stack or with `STAFF_OTP_ECHO=true`, the OTP is returned in the API response and shown on screen. |

## 4. Roles

| Role | Admin dashboard | Staff app | Created by |
|---|---|---|---|
| `admin` (owner) | ✅ | ✅ (sign-in) | Master code only |
| `manager` | ✅ | ✅ | Invite code |
| `customer_relations` | ✅ | ✅ | Invite code |
| `sales_operator` | ❌ | ✅ | Invite code |
| `technician` | ❌ | ✅ | Invite code |
| `laundry_operator` | ❌ | ✅ | Invite code |
| `customer` | ❌ | ❌ | Customer app (not this feature) |

Rules:
- An invite code is **never** issued for `admin` or `customer`.
- A code for a role not allowed on the calling surface is refused on that surface.
- Creating a `technician` also creates its `technician_profiles` row so the person can be assigned jobs.

## 5. Flows (summary)

Every flow is two steps: **start** (validate, text the OTP) then **verify** (check OTP, complete, return a session). Nothing is created or changed until the OTP is verified.

| # | Flow | Surface | Input at start | Result |
|---|---|---|---|---|
| F1 | Owner sign-up | admin | master code, name, email, phone, password | Admin account + session |
| F2 | Owner recovery | admin | master code, email, new password | Password reset, role `admin`, status `active`, session |
| F3 | Issue invite | admin (owner) | role, optional name/phone/expiry | One-time code shown once |
| F4 | Staff sign-up | admin or erp | invite code, name, email, phone, password | Account with the code's role + session |
| F5 | Sign-in (2FA) | admin or erp | email, password | OTP challenge, then session |
| F6 | Issue recovery | admin (owner) | staff member | One-time code shown once |
| F7 | Staff recovery | admin or erp | recovery code, email, new password | Password reset + session |
| F8 | Revoke code | admin (owner) | code id | Code can no longer be used |

Step-by-step screen behaviour is in the [Implementation Guide §6](Auth_Implementation_Guide.md#6-screen-specifications).

## 6. Design decisions

Each decision is deliberate. If you change one, update the security notes.

| # | Decision | Why |
|---|---|---|
| D-A1 | Master code is an **environment secret**, not a database row. | It must exist before any account does (bootstrap), and must be rotatable without a migration. |
| D-A2 | Master code works **only on the admin dashboard** and **only creates/recovers owners**. | Limits the blast radius of a leaked code. The staff app never sees it. |
| D-A3 | Admin-issued invites **cannot** be for `admin`. | Owner creation stays under the developer's control (R1). |
| D-A4 | Codes are **single-use, expiring, hashed**, shown once. | A database read must not reveal usable codes. |
| D-A5 | Invites can be **locked to a phone number**. | A leaked code is useless on another phone. |
| D-A6 | **Two-step flow**; no account change before the OTP. | Satisfies R7 and avoids half-created accounts. |
| D-A7 | Staff **Supabase Auth passwords are random server secrets**; the real password hash lives in `staff_credentials`. | Otherwise `signInWithPassword` with the public anon key skips 2FA. |
| D-A8 | **Existing staff migrate on first sign-in** through the new flow. | No forced reset, no downtime. |
| D-A9 | Customer routes `/auth/login` and `/auth/otp/verify` **refuse staff profiles**. | Closes two other ways to mint a staff session without 2FA. |
| D-A10 | Recovery by an issued code **does not reactivate** a deactivated account; master-code recovery **does** (owner only). | A deliberate deactivation must not be undone by a code (R2 asks only for owner reinstatement). |
| D-A11 | OTP is **6 digits**, no default/test code. | The customer app's 4-digit default code is a dev shortcut that would defeat 2FA. |
| D-A12 | With no SMS channel the API **echoes the OTP only on a local stack or when `STAFF_OTP_ECHO=true` is set on purpose**; otherwise it **refuses to send** (fail closed, `sms_not_configured`). | Lets developers work now, but a hosted project can never silently ship a fake 2FA. |
| D-A13 | All logic in **one module** (`staff-access.ts`) registered into the existing `api` function. | Keeps the 130 KB `index.ts` readable; matches the "one Hono entry point" rule (D1). |
| D-A14 | **No shared packages** between apps: each app has its own `staff-api.ts` and phone helper. | Architecture rule: the four apps are independent. |

## 7. Open decisions (need a human answer)

| # | Question | Default used |
|---|---|---|
| O1 | Which SMS provider (ties to open D12)? | A generic webhook (`STAFF_SMS_WEBHOOK_URL`). |
| O2 | Should the master code be rotated or removed once the first owner exists? | Left active; rotate manually. |
| O3 | Should recovery sign out other devices? | No (not implemented). |
| O4 | Should staff be able to change their own phone? | No; manual DB change by an owner. |
| O5 | Should sign-in be required to use 2FA on *every* login, or "remember this device"? | Every login. |

## 8. Status of the reference implementation

A complete reference implementation exists in `gabfix-eco-staff-access.zip` (project root `gabfix-eco-main/`).

**It has not been run.** It was written without a running Supabase stack, dependencies, or SMS. What *was* done: syntax checks on every file, and a stubbed type-check of the edge-function module. What was **not** done: a real type-check, lint, the migration applied, the tests executed, any manual UI run. Treat it as a strong draft to verify, not as proven. The [Implementation Guide](Auth_Implementation_Guide.md) tells you how.

## 9. Traceability

| Requirement | Satisfied by |
|---|---|
| R1 | F1, D-A1, D-A2 |
| R2 | F2, D-A10 |
| R3 | F3, F4, D-A3 |
| R4 | F4 (role from code; profile + `technician_profiles`) |
| R5 | F4/F5/F7 on the `erp` surface |
| R6 | F6, F7 |
| R7 | Two-step flow (D-A6), D-A7, D-A9, D-A11 |
