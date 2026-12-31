-- Reserved only on review. No triggers. An image is available only after an explicit send.
create table if not exists public.booking_pass_dispatches (
  serial_no integer generated always as identity (start with 1000 maxvalue 6759999) primary key,
  service text not null check (service in ('hair','legal')),
  appointment_id uuid not null,
  lead_id uuid not null,
  revision text not null,
  snapshot_hash text not null check (length(snapshot_hash) = 64),
  media_hash text unique check (length(media_hash) = 64),
  image_hash text check (length(image_hash) = 64),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  sent_by uuid,
  message_sid text unique,
  unique(service, appointment_id, revision)
);
alter table public.booking_pass_dispatches enable row level security;
revoke all on public.booking_pass_dispatches from public, anon, authenticated, service_role;
grant select, insert, update(snapshot_hash,media_hash,image_hash,expires_at,sent_by,message_sid) on public.booking_pass_dispatches to service_role;
revoke all on sequence public.booking_pass_dispatches_serial_no_seq from public, anon, authenticated;
grant usage on sequence public.booking_pass_dispatches_serial_no_seq to service_role;
