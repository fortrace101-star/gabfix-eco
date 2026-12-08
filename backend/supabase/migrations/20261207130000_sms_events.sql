-- One row per SMS attempt: cost visibility, abuse detection and the daily cap.
-- Never stores a code, a message, or a full phone number.
create table public.sms_events (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  purpose     text not null check (purpose in
                ('customer_otp', 'customer_phone', 'staff_login', 'staff_signup', 'staff_recover', 'staff_resend')),
  phone_last4 text not null check (phone_last4 ~ '^[0-9]{4}$'),
  outcome     text not null check (outcome in ('sent', 'failed', 'cap_reached')),
  http_status integer
);

create index sms_events_created_idx on public.sms_events (created_at desc);

alter table public.sms_events enable row level security;
revoke all on public.sms_events from public, anon, authenticated;
grant select, insert, delete on public.sms_events to service_role;

comment on table public.sms_events is
  'Ledger of SMS attempts sent through Zavu. No codes, no message text, no full numbers.';