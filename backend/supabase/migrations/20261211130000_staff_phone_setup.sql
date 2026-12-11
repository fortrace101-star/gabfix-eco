-- Recovery from an administrator-cleared number needs a challenge whose purpose is
-- `phone_setup` (the OTP goes to the new number). The original check constraint only
-- allowed signup/login/recover, so the insert was rejected and the technician saw
-- "that code is not right".
--
-- Look the constraint up by name instead of assuming it: the table was recreated once
-- already, and a hard-coded name would make `db push` fail on a different history.

do $$
declare
  constraint_name text;
begin
  select conname into constraint_name
    from pg_constraint
   where conrelid = 'public.staff_challenges'::regclass
     and contype = 'c'
     and pg_get_constraintdef(oid) ilike '%purpose%';
  if constraint_name is not null then
    execute format('alter table public.staff_challenges drop constraint %I', constraint_name);
  end if;
end;
$$;

alter table public.staff_challenges
  add constraint staff_challenges_purpose_check
  check (purpose in ('signup', 'login', 'recover', 'phone_setup'));
