-- J1 follow-up — Ticket attachments: the Help centre lets a customer attach up to
-- three screenshots to a ticket, but they only ever reached the phone's document
-- directory. This adds
--
--   1. `support_ticket_messages.attachment_paths` — storage paths for the files sent
--      with a message (the first message carries the ticket's screenshots),
--   2. the private `support-attachments` bucket (the API signs uploads and short-lived
--      reads with the service role, so the bucket stays unreachable without a link).
--
-- Paths are `<profile_id>/<uuid>.<ext>`, which is what the ticket routes check before
-- accepting a path.

alter table public.support_ticket_messages
  add column attachment_paths text[] not null default '{}';

create index support_ticket_messages_attachment_paths_idx
  on public.support_ticket_messages using gin (attachment_paths)
  where cardinality(attachment_paths) > 0;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'support-attachments', 'support-attachments', false, 5242880,
  array['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;
