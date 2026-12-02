# Auth: Operations Runbook

Configuring, deploying, rolling out and running staff authentication. Written for whoever has access to the Supabase project and the hosting for the two apps. For requirements see [Auth.md](Auth.md); for risks see [Auth_Security.md](Auth_Security.md).

---

## 1. Configuration reference

All are **Supabase function secrets** (hosted) or entries in `backend/supabase/.env.local` (local, git-ignored).

| Name | Required | Default | Purpose |
|---|---|---|---|
| `ADMIN_MASTER_CODE` | For owner sign-up and recovery | unset = feature disabled | The owner master code. **12+ random characters**; shorter values are refused. |
| `STAFF_SMS_WEBHOOK_URL` | **Yes in production** | unset | Endpoint that delivers the OTP by SMS (contract in §4). When set, echo mode is off. |
| `STAFF_SMS_WEBHOOK_TOKEN` | Optional | unset | Sent as `Authorization: Bearer …` to the webhook. |
| `STAFF_OTP_ECHO` | Never in production | unset | `true` returns the OTP in API responses on a **non-local** project (for staging tests only). |
| `STAFF_CODE_PEPPER` | Optional | the service key | Extra secret mixed into code and OTP hashes. Changing it invalidates unused codes and in-flight OTPs. |

Behaviour matrix:

| Webhook set | Local stack or `STAFF_OTP_ECHO=true` | Result |
|---|---|---|
| Yes | any | OTP is SMS'd; never returned |
| No | Yes | **Echo mode**: OTP returned in the response and shown on screen |
| No | No | Sign-in/sign-up/recovery fail with 503 `sms_not_configured` (fail closed) |

Generate a master code:

```bash
openssl rand -base64 24 | tr -d '=+/' | cut -c1-24
```

Set it:

```bash
supabase secrets set ADMIN_MASTER_CODE="<value>"
supabase secrets set STAFF_SMS_WEBHOOK_URL="https://…" STAFF_SMS_WEBHOOK_TOKEN="<token>"
supabase functions deploy api      # redeploy so the function reads new secrets
```

## 2. Environments

| Environment | Echo mode | Master code | SMS |
|---|---|---|---|
| **Local** | On automatically | In `.env.local` | None |
| **Staging** | `STAFF_OTP_ECHO=true` allowed | Separate value from production | Stub or real |
| **Production** | **Must be off** | Unique, private | Real webhook required |

Never reuse the production master code outside production.

## 3. First deployment (new project, or first release of this feature)

1. **Back up** the database.
2. `supabase link --project-ref <ref>` then `supabase db push --dry-run --remote` and review. Expect one new migration: `20261201090000_staff_access_codes.sql`.
3. `supabase db push --remote`.
4. Set the secrets in §1 (at minimum `ADMIN_MASTER_CODE` and `STAFF_SMS_WEBHOOK_URL`).
5. `supabase functions deploy api`.
6. Smoke test: `GET <base>/health` returns `{ ok: true }`.
7. Deploy **admin-web** to hosting (Vercel) with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
8. Build and release the **erp-app** (see §6 on ordering).
9. Create the first owner (§5.1).

## 4. SMS webhook contract

The API sends, for each OTP:

```http
POST <STAFF_SMS_WEBHOOK_URL>
Authorization: Bearer <STAFF_SMS_WEBHOOK_TOKEN>      # only if configured
Content-Type: application/json

{ "to": "+256772123456", "message": "Gabfix verification code: 123456. It expires in 10 minutes. Never share it." }
```

- Reply **any 2xx** when the message has been accepted for delivery. Any other status makes the API return 502 `sms_failed` and the person sees "We could not send the verification code".
- Reply quickly (a few seconds). Do the provider call asynchronously if it is slow.
- Do **not** log the `message` body; it contains the OTP.
- Authenticate the request (check the bearer token) so nobody else can use the endpoint to send SMS.
- Only Ugandan numbers (`+2567…`) are sent.

Adapter outline (a small function in front of your SMS provider; follow the provider's own API docs for the actual call):

```ts
// receiver.ts: validates the call, then forwards to the provider
Deno.serve(async (req) => {
  if (req.headers.get('authorization') !== `Bearer ${Deno.env.get('SMS_RECEIVER_TOKEN')}`) {
    return new Response('unauthorized', { status: 401 });
  }
  const { to, message } = await req.json();
  if (!/^\+2567\d{8}$/.test(to) || typeof message !== 'string') {
    return new Response('bad request', { status: 400 });
  }
  const ok = await sendWithProvider(to, message);   // provider SDK / HTTP call goes here
  return new Response(null, { status: ok ? 202 : 502 });
});
```

Choosing the provider is open decision D12 (Auth.md O1). **Adjustment to consider:** the API's webhook call has no timeout; wrap it in `AbortSignal.timeout(8000)` once a real provider is connected so a slow provider can't hang sign-in.

Test the channel before launch: sign up a throwaway technician against production using a real phone you control, confirm the SMS arrives and that the API response contains **no** `debugCode`.

## 5. Day-to-day tasks

### 5.1 Create the first owner

1. Give the master code to the person privately.
2. Admin dashboard → **Create an account with a code** → master code, name, work email, **their own phone**, password.
3. Enter the SMS code. They are signed in as Owner.
4. Decide what to do with the master code (Auth.md O2): keep it somewhere safe, rotate it, or unset it to disable owner creation (§5.7).

### 5.2 Onboard a team member

1. Owner → **People → Team access** → **Issue an access code**.
2. Choose the role. Add their name and **their phone** (strongly recommended: it makes the code useless on any other number). Pick an expiry.
3. Send the code privately. Tell them which app to use (admin dashboard for manager/customer support; staff app for everyone).
4. They create their account and confirm the SMS code.
5. The code shows as **Used** with their name.

### 5.3 Someone forgot their password

1. Confirm who they are (call them; don't rely on the channel they messaged you from).
2. **Team access → Team → Recovery code** next to their name. Send it privately.
3. They use **Forgot your password?**, enter the code, their email and a new password, then the SMS code.

If the person also lost their phone or number, update the phone first (§5.5).

### 5.4 An owner forgot their password

The owner uses **Forgot your password?** on the admin dashboard with the **master code**. It resets the password, makes sure the account is `admin` and `active`, and signs them in. The SMS goes to the phone on file.

### 5.5 Change someone's phone number

Not self-service. Verify the person's identity out-of-band, then:

```sql
update public.profiles
set phone = '07XXXXXXXX'          -- must be unique and match ^07[0-9]{8}$
where id = '<profile id>';
```

Their next OTP goes to the new number.

### 5.6 Revoke a code or remove someone

- Unused code sent to the wrong person → **Revoke** in Team access.
- Someone leaves → deactivate the profile with your existing process. Sign-in and recovery are refused for deactivated accounts. Also sign them out everywhere (§7).

### 5.7 Disable owner creation and recovery

Unset the secret and redeploy:

```bash
supabase secrets unset ADMIN_MASTER_CODE
supabase functions deploy api
```

Invite codes keep working. To re-enable, set a new value.

### 5.8 Rotate the master code

```bash
supabase secrets set ADMIN_MASTER_CODE="<new value>"
supabase functions deploy api
```

Effective immediately. Existing owners are unaffected. Tell the new value only to whoever needs it.

## 6. Rollout plan for a live system

Existing staff will be moved onto the new scheme the first time they sign in through it. The order matters.

**Why:** after that first sign-in, an account's Supabase password is a random secret. Any *old* build of the staff app (which signs in with email + password directly) can no longer sign that person in. And until they migrate, old builds can still sign in without 2FA.

1. **Prepare data.** Every staff profile needs a valid phone. Check:
   ```sql
   select id, full_name, role from public.profiles
   where role <> 'customer' and status = 'active' and phone is null;
   ```
   Fix every row before rollout.
2. **Stage first.** Run the whole sequence on a staging project with a copy of production data.
3. **Backend.** Push the migration, set secrets, deploy `api` (§3 steps 1–6). Nothing changes for people yet; old sign-in still works.
4. **Staff app first.** Release the new erp-app build (EAS build / update; mind the Android build quota noted in `erp-app/ERP_Release_Readiness_Checklist.md`). Announce that everyone must update before using the admin dashboard's new sign-in.
5. **Admin dashboard.** Deploy admin-web. From now on, signing in there migrates the account.
6. **Cut-over.** At an agreed time, end every existing staff session so nobody keeps a pre-2FA session:
   ```sql
   delete from auth.sessions
   where user_id in (
     select auth_user_id from public.profiles
     where role <> 'customer' and auth_user_id is not null
   );
   ```
   Run as the `postgres` role. Everyone signs in again and goes through the SMS step.
7. **Monitor** for an hour (§8).
8. **Retire seeded accounts** in production (`*@gabfix.ug` with password `gabfix2026`): deactivate or change them. They must not exist in production with the seed password.

**Rollback** (before most people have migrated): redeploy the previous `api`, admin-web and erp-app builds. Accounts that already migrated have random Supabase passwords; reset those people's passwords with the Supabase Auth admin API/dashboard (set a temporary password) and ask them to change it. The new tables can stay; they are inert without the routes.

## 7. Useful SQL (run in the SQL editor as an admin)

```sql
-- Codes that can still be used
select id, kind, role, code_hint, invitee_name, expires_at
from public.staff_access_codes
where consumed_at is null and revoked_at is null and expires_at > now()
order by created_at desc;

-- Who was created with the master code (review regularly)
select created_at, actor_id, new_value
from public.audit_log
where table_name = 'staff_access' and action = 'staff_signup'
  and new_value ->> 'via' = 'master_code'
order by created_at desc;

-- Recent staff access activity
select created_at, action, actor_id, new_value
from public.audit_log
where table_name = 'staff_access'
order by created_at desc limit 100;

-- Who has been moved onto the new scheme
select p.full_name, p.role, (c.profile_id is not null) as migrated
from public.profiles p
left join public.staff_credentials c on c.profile_id = p.id
where p.role <> 'customer' order by migrated, p.full_name;

-- Sign one person out everywhere
delete from auth.sessions
where user_id = (select auth_user_id from public.profiles where id = '<profile id>');

-- A customer already uses this phone and blocks a staff sign-up
select id, full_name, role, status from public.profiles where phone = '07XXXXXXXX';
```

For the last one, decide with the person: use another number, or (if the customer record is theirs) change that profile's phone or merge accounts deliberately. Do not just delete a customer profile: bookings reference it.

## 8. Monitoring and maintenance

**Watch for**

| Signal | Query / source | Meaning |
|---|---|---|
| Spike of throttle rows | `select bucket, count(*) from public.staff_auth_attempts where created_at > now() - interval '1 hour' group by 1 order by 2 desc limit 20;` | Guessing or a user locked in a loop |
| Unexpected `staff_signup` with `via: master_code` | audit query above | Someone used the master code. Confirm it was you |
| 502 `sms_failed` / 503 `sms_not_configured` in function logs | Supabase logs | SMS channel down or misconfigured: staff cannot sign in |
| Many `invalid_code` on `/staff/signup/start` | logs | Mistyped codes, or probing |

**Scheduled cleanup** (weekly is plenty; use pg_cron or run by hand):

```sql
delete from public.staff_challenges where expires_at < now() - interval '1 day';
delete from public.staff_access_codes
where created_at < now() - interval '30 days'
  and (consumed_at is not null or revoked_at is not null or expires_at < now());
delete from public.staff_auth_attempts where created_at < now() - interval '1 day';
```

## 9. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| "Verification codes cannot be sent right now" (503 `sms_not_configured`) | No webhook and not local/echo | Set `STAFF_SMS_WEBHOOK_URL`, redeploy |
| "We could not send the verification code" (502) | Webhook returned non-2xx or is unreachable | Check the receiver and provider; check the bearer token |
| No SMS arrives but the API said OK | Provider or number problem | Check the provider dashboard; confirm the profile's phone |
| "That access code is not valid, has expired or was already used" | Used, expired, revoked, mistyped, wrong app or role, or a different pepper | Issue a new code; check expiry; check the app |
| "This code was issued for a different phone number" | Invite locked to another number | Use that number, or issue a new code without a phone lock |
| "No phone number is registered on this account" | Profile has no phone | Set it (§5.5) |
| "That phone number already belongs to an account" | Phone already on a profile (customer or staff) | §7 last query |
| "The admin console is for admin, manager and customer-support accounts" | Wrong app for the role | Use the staff app |
| Old staff app can't sign in someone who already migrated | Old build signs in with a password that was replaced | Update the app (§6) |
| Everyone gets 401 at the gateway on `/staff/*` | JWT verification vs the key type | See Implementation Guide §9 item 1 |
| "Too many attempts" | Throttle | Wait 15 minutes; if on a shared network, check whether `x-forwarded-for` is set |
| Master code "doesn't work" | Unset, < 12 chars, whitespace, wrong surface, or not an owner email in recovery | Check the secret and redeploy; use the admin dashboard; use the owner's email |
| Login works but the app shows nothing for the role | Role/capabilities mismatch | Check `profiles.role` and `role_capabilities` |
| Contract tests fail for staff accounts after manual testing | Seeded Supabase passwords were rotated | `supabase db reset` |

## 10. Handover checklist

- [ ] Secrets set in the correct project; echo is off.
- [ ] SMS tested end to end with a real phone.
- [ ] First owner created and confirmed able to sign in twice (OTP both times).
- [ ] Master code stored somewhere private and its future (keep/rotate/unset) decided.
- [ ] Every staff member has a phone number; seeded accounts retired.
- [ ] Old sessions ended; staff app update confirmed on all handsets.
- [ ] Two people know how to issue codes and recover accounts (§5).
- [ ] Weekly cleanup scheduled; someone owns reviewing the master-code audit query.
