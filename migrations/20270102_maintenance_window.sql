-- Scheduled maintenance window: when set on a tenant whose frontend is stopped,
-- the daily auto-pause job restores the last good deployment at/after this time
-- and clears the column. Apply once in Supabase SQL Editor (Hub project).
alter table public.tenants
  add column if not exists maintenance_restore_at timestamptz;

comment on column public.tenants.maintenance_restore_at is
  'Optional scheduled auto-restore time for a stopped Cloudflare Pages frontend (maintenance window).';
