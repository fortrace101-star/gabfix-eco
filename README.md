# gabfix-eco

Four independent apps on one Supabase backend:

| Folder | App |
|---|---|
| `client-app/` | Customer Expo app |
| `erp-app/` | Staff Expo app (all roles) |
| `admin-web/` | React + Vite operations console |
| `backend/` | Supabase project, migrations and functions |

## Where to read

- `gabfix-eco-progress.md` — ecosystem status, verified evidence and next milestones.
- `Auth/Auth.md` — staff and owner sign-in (invite codes, SMS OTP, master code): design,
  security and traceability. Supporting docs sit beside it:
  `Auth_Implementation_Guide.md`, `Auth_Implementation_Plan.md`, `Auth_Test_Plan.md`,
  `Auth_Security.md`, `Auth_Operations_Runbook.md`, `Auth_API_Reference.md`, and the live
  tracker `Auth_Implementation_Progress.md`.
- `Full_App_Architecture_2.md` — authoritative decisions D1–D25.
- `client-app/Gabfix_UI_Progress.md` — customer page tracker and session log.
- `Technician_App_Setup_Checklist.md` — staff/EAS setup backlog.
- `erp-app/ERP_Release_Readiness_Checklist.md` — ERP release gates, device checks and the
  Android build-quota note.
- `client-app/Client_App_Ecosystem_Alignment.md` — cross-app documentation and code alignment.

## Local start

1. Start Docker Desktop, then run `supabase start` from `backend/` (or `npx supabase start` from the root).
2. Copy the local API URL, anon key and service key from `npx supabase status -o env`.
3. Put the values in each app's own `.env.local` (never commit these files):
   - `client-app/.env.local`: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_API_BASE_URL` (`http://127.0.0.1:54321/functions/v1/api`).
   - `erp-app/.env.local`: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
   - `admin-web/.env.local`: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
   - `backend/supabase/.env.local`: local function secrets for `supabase functions serve api --env-file supabase/.env.local` (keep `PAYMENT_PROVIDER=fake`).
4. On Android devices and emulators, `127.0.0.1` is not your computer: use `10.0.2.2` on an emulator or your machine's LAN IP on a phone (the apps rewrite a loopback URL to the dev host when possible).
5. Start each app: `npm run web` / `npx expo start` in `client-app/` and `erp-app/`, `npm run dev` in `admin-web/`.

Seed accounts and demo data live in `backend/supabase/seed.sql` (local only). After `supabase db reset`, run `backend/scripts/enable-local-push.sql` so local notifications use the local `push-dispatch` URL.

## Verification gates (run before each hand-off)

| App | Commands |
|---|---|
| `client-app` | `npx tsc --noEmit`, `npx expo lint`, `npx jest --ci` |
| `erp-app` | `npx tsc --noEmit`, `npx expo lint`, `npx expo-doctor` |
| `admin-web` | `npm run typecheck`, `npm run build` |
| `backend` | `npx supabase db reset` (local stack up), then `npm test` |

Backend tests need the local Supabase stack and the `api` function running (`supabase functions serve api --env-file supabase/.env.local`).
