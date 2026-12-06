-- Booking.md Section 6.3: Form defaults
-- Adds default_scores column to booking_form_definitions for form scoring

alter table public.service_form_definitions
  add column if not exists default_scores jsonb;

comment on column public.service_form_definitions.default_scores is 'Default scores for form fields when no service-specific scores are defined';

-- Also add a version column to track form definition versions
alter table public.service_form_definitions
  add column if not exists version integer default 1;

comment on column public.service_form_definitions.version is 'Form definition version for tracking changes';

grant update on table public.service_form_definitions to service_role;
