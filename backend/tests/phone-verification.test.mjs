// Contract tests for the number-verification migration
// (`20261211120000_phone_verification.sql`).
//
// These run against the LOCAL Supabase database with psql, because the guarantees
// under test live in the database, not the edge function: the verified-only unique
// index, the column guard trigger, the atomic claim, and the RLS/grants on the new
// tables. HTTP-level cases (purpose-binding, throttles, recovery) need the functions
// runtime and are listed in Number_Verification_Progress.md.
//
// Run: node backend/tests/phone-verification.test.mjs
// Environment: PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE (defaults below).

import { execFileSync } from 'node:child_process';

const PSQL = process.env.PSQL_BIN ?? 'psql';
const ENV = {
  ...process.env,
  PGHOST: process.env.PGHOST ?? '127.0.0.1',
  PGPORT: process.env.PGPORT ?? '54322',
  PGUSER: process.env.PGUSER ?? 'postgres',
  PGPASSWORD: process.env.PGPASSWORD ?? 'postgres',
  PGDATABASE: process.env.PGDATABASE ?? 'postgres',
};

/** Run SQL and return stdout; throws with stderr on a non-zero exit. */
const sql = (statement, { expectFailure = false } = {}) => {
  try {
    const out = execFileSync(
      PSQL,
      ['-v', 'ON_ERROR_STOP=1', '-At', '-c', statement],
      { env: ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    if (expectFailure) throw new Error(`expected failure, got: ${out.trim()}`);
    return out.trim();
  } catch (error) {
    if (expectFailure) return `${error.stderr ?? ''}${error.message}`;
    throw new Error(`${statement}\n${error.stderr ?? error.message}`);
  }
};

/** True when captured psql output contains no error (it also prints command tags). */
const clean = (out) => typeof out === 'string' && !/ERROR/.test(out);

let failures = 0;
const check = (name, condition, detail = '') => {
  if (condition) {
    console.log(`  ok   ${name}`);
  } else {
    failures += 1;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

// Deterministic test phones in a range the app never issues to a real customer.
const P1 = '0799000011';
const P2 = '0799000022';

console.log('phone verification migration');
check(
  'profiles.phone_verified_at exists',
  sql(
    "select count(*) from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='phone_verified_at';",
  ) === '1',
);
check(
  'verified-only unique index exists',
  sql("select count(*) from pg_indexes where indexname='profiles_phone_verified_uidx';") === '1',
);
check(
  'plain unique constraint on phone is gone',
  sql(
    "select count(*) from pg_constraint where conrelid='public.profiles'::regclass and contype='u' and conname='profiles_phone_key';",
  ) === '0',
);
const staffVerified = Number(
  sql("select count(*) from public.profiles where role <> 'customer' and auth_user_id is not null and phone_verified_at is not null;"),
);
// Customers verify when they prove the number, so an account may be verified by now.
// What must never happen is a profile with no login (a walk-in or staff-created row)
// carrying a verified flag: nothing could have proved that number.
const offlineVerified = Number(
  sql("select count(*) from public.profiles where auth_user_id is null and phone_verified_at is not null;"),
);
check(
  'staff backfilled as verified, offline rows never verified',
  staffVerified > 0 && offlineVerified === 0,
  `staff=${staffVerified} offline=${offlineVerified}`,
);

console.log('uniqueness rules');
// Each case runs inside begin/rollback at the statement level: a DO block cannot roll
// back, and these fixtures must never survive the run.
const duplicateVerified = sql(
  `begin;
   do $$
   begin
     insert into public.profiles (full_name, phone, role, phone_verified_at) values ('Test A', '${P1}', 'technician', now());
     begin
       insert into public.profiles (full_name, phone, role, phone_verified_at) values ('Test B', '${P1}', 'technician', now());
       raise exception 'second verified insert unexpectedly succeeded';
     exception when unique_violation then null;
     end;
   end $$;
   rollback;`,
  { expectFailure: false },
);
check('two verified profiles cannot share a number', clean(duplicateVerified), duplicateVerified.slice(0, 120));

const duplicateUnverified = sql(
  `begin;
   do $$
   declare n int;
   begin
     insert into public.profiles (full_name, phone, role) values ('Test C', '${P2}', 'customer');
     insert into public.profiles (full_name, phone, role) values ('Test D', '${P2}', 'customer');
     select count(*) into n from public.profiles where phone = '${P2}';
     if n <> 2 then raise exception 'expected two unverified rows, got %', n; end if;
   end $$;
   rollback;`,
  { expectFailure: false },
);
check('unverified claims may repeat (no squatting lock)', clean(duplicateUnverified), duplicateUnverified.slice(0, 120));

console.log('atomic claim');
// Clearing only applies to profiles that own an account: a walk-in profile keeps its
// number because its booking history hangs off it (guide Q1). So the fixture needs
// real auth users, which the new-user trigger turns into profiles.
const claimResult = sql(
  `begin;
   do $$
   declare
     ua uuid := gen_random_uuid();
     ub uuid := gen_random_uuid();
     pa uuid;
     pb uuid;
   begin
     insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
     values ('00000000-0000-0000-0000-000000000000', ua, 'authenticated', 'authenticated', 'phone-test-a@example.test', '', now(), now(), now()),
            ('00000000-0000-0000-0000-000000000000', ub, 'authenticated', 'authenticated', 'phone-test-b@example.test', '', now(), now(), now());
     update public.profiles set phone = '${P2}' where auth_user_id = ua returning id into pa;
     select id into pb from public.profiles where auth_user_id = ub;
     perform public.claim_verified_phone(pb, '${P2}');
     if (select phone from public.profiles where id = pa) is not null then
       raise exception 'unverified holder kept the number';
     end if;
     if not exists (select 1 from public.profiles where id = pb and phone = '${P2}' and phone_verified_at is not null) then
       raise exception 'claim did not verify the number';
     end if;
   end $$;
   rollback;`,
  { expectFailure: false },
);
check(
  'claim_verified_phone clears an unverified holder and verifies the winner',
  clean(claimResult),
  claimResult.slice(0, 200),
);

const protectedClaim = sql(
  `begin;
   do $$
   declare a uuid; b uuid;
   begin
     insert into public.profiles (full_name, phone, role, phone_verified_at) values ('Holder C', '${P1}', 'technician', now()) returning id into a;
     insert into public.profiles (full_name, role) values ('Holder D', 'technician') returning id into b;
     begin
       perform public.claim_verified_phone(b, '${P1}');
       raise exception 'a verified number was stolen';
     exception when unique_violation then null;
     end;
   end $$;
   rollback;`,
  { expectFailure: false },
);
check(
  'a verified holder keeps the number against claim_verified_phone',
  clean(protectedClaim),
  protectedClaim.slice(0, 200),
);

console.log('direct write protection (B2)');
// Impersonate a real signed-in user (a profile with an auth account) and try to write
// the columns the API owns. RLS would hide someone else's row, so the claim must be
// that user's own auth id.
const victimAuthId = sql(
  "select auth_user_id from public.profiles where auth_user_id is not null and phone is not null limit 1;",
);
const guard = sql(
  `begin;
   select set_config('request.jwt.claims', '{"sub":"${victimAuthId}","role":"authenticated"}', true);
   set local role authenticated;
   update public.profiles set phone = '0799000033' where auth_user_id = '${victimAuthId}';
   commit;`,
  { expectFailure: true },
);
check(
  'a signed-in user cannot write profiles.phone',
  /phone can only be changed through the verification API|42501|row-level security|permission denied/i.test(guard),
  guard.slice(0, 160),
);
check(
  'a signed-in user cannot write phone_verified_at',
  /phone can only be changed through the verification API|42501|permission denied/i.test(
    sql(
      `begin;
       select set_config('request.jwt.claims', '{"sub":"${victimAuthId}","role":"authenticated"}', true);
       set local role authenticated;
       update public.profiles set phone_verified_at = now() where auth_user_id = '${victimAuthId}';
       commit;`,
      { expectFailure: true },
    ),
  ),
);

console.log('new tables');
check(
  'sms_events accepts the new purposes',
  sql(
    `begin;
     do $$
     begin
       insert into public.sms_events (purpose, phone_last4, outcome) values ('customer_phone_verify', '0011', 'sent');
       insert into public.sms_events (purpose, phone_last4, outcome) values ('customer_recover', '0011', 'sent');
       insert into public.sms_events (purpose, phone_last4, outcome) values ('staff_phone_setup', '0011', 'sent');
     end $$;
     rollback;`,
    { expectFailure: false },
  ).includes('ERROR') === false,
);
check(
  'a client role cannot read auth_tickets',
  /permission denied|violates row-level security/i.test(
    sql(
      `begin;
       set local role authenticated;
       select count(*) from public.auth_tickets;
       commit;`,
      { expectFailure: true },
    ),
  ),
);
check(
  'a client role cannot read phone_events',
  /permission denied|violates row-level security/i.test(
    sql(
      `begin;
       set local role authenticated;
       select count(*) from public.phone_events;
       commit;`,
      { expectFailure: true },
    ),
  ),
);

console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
