-- تحكم نشر الواجهة على Cloudflare لكل زبون (إيقاف/استعادة النشر بدون لمس الداتابيس)
-- 5 أعمدة على tenants فقط — يطبّق على مشروع Hub حصراً عبر create_migration.

alter table public.tenants
  add column if not exists deploy_type text not null default 'pages'
    check (deploy_type in ('pages', 'worker'));

alter table public.tenants
  add column if not exists deploy_project text;

alter table public.tenants
  add column if not exists deploy_url text;

alter table public.tenants
  add column if not exists deploy_status text not null default 'live'
    check (deploy_status in ('live', 'stopped'));

alter table public.tenants
  add column if not exists deploy_last_good_id text;
