-- منصة واحة (Hub) — الهيكل المركزي
-- يُطبَّق على مشروع Hub فقط (Waha hub) عبر create_migration.
-- 7 جداول + 3 دوال + 8 سياسات RLS + bucket خاص للإيصالات.
-- ملاحظة: platform-kit/ لم تكن مرفوعة بمساحة العمل عند التنفيذ،
-- فكُتب هذا الـ bootstrap من مواصفات الجلسة (نفس الأسماء المطلوبة).

-- ─── platform_admins ─────────────────────────────────────────────────────────
create table public.platform_admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);

-- ─── tenants ─────────────────────────────────────────────────────────────────
create table public.tenants (
  id             uuid primary key default gen_random_uuid(),
  slug           text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name           text not null,
  site_type      text not null default 'website'
                   check (site_type in ('restaurant', 'store', 'website', 'other')),
  domain         text,
  owner_email    text,
  owner_phone    text,
  notes          text,
  isolation      text not null default 'siloed' check (isolation in ('siloed', 'shared')),
  -- مرحلة الفوترة: active ← warn_7d ← warn_3d ← blocked (سدّ)
  stage          text not null default 'active'
                   check (stage in ('active', 'warn_7d', 'warn_3d', 'blocked')),
  -- حالة مشروع Supabase الفيزيائي (عبر Management API فقط)
  project_status text not null default 'running'
                   check (project_status in ('running', 'paused')),
  storage_bucket text,
  project_ref    text,
  project_url    text,
  repo_url       text,
  provider       text,
  api_endpoint   text,
  cdn_url        text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- ─── subscriptions ───────────────────────────────────────────────────────────
create table public.subscriptions (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null unique references public.tenants (id) on delete cascade,
  plan                text not null default 'standard'
                        check (plan in ('basic', 'standard', 'premium')),
  status              text not null default 'active'
                        check (status in ('active', 'blocked', 'paused')),
  current_period_start timestamptz not null default now(),
  current_period_end   timestamptz not null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ─── tenant_members ──────────────────────────────────────────────────────────
create table public.tenant_members (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants (id) on delete cascade,
  user_id    uuid references auth.users (id) on delete set null,
  email      text,
  role       text not null default 'owner',
  created_at timestamptz not null default now(),
  unique (tenant_id, email)
);

-- ─── central_events ──────────────────────────────────────────────────────────
create table public.central_events (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid references public.tenants (id) on delete set null,
  type       text not null,
  message    text not null,
  details    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index central_events_tenant_created_idx
  on public.central_events (tenant_id, created_at desc);
create index central_events_created_idx
  on public.central_events (created_at desc);

-- ─── payment_transactions ────────────────────────────────────────────────────
create table public.payment_transactions (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants (id) on delete cascade,
  amount       numeric(12, 2) not null check (amount > 0),
  currency     text not null default 'IQD',
  method       text not null default 'cash'
                 check (method in ('cash', 'bank_transfer', 'card', 'other')),
  paid_at      timestamptz not null default now(),
  proof_path   text,
  proof_name   text,
  notes        text,
  recorded_by  uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index payment_transactions_tenant_idx
  on public.payment_transactions (tenant_id, created_at desc);
create index payment_transactions_created_idx
  on public.payment_transactions (created_at desc);

-- ─── platform_settings ───────────────────────────────────────────────────────
create table public.platform_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

insert into public.platform_settings (key, value)
values ('auto_pause', 'false'::jsonb)
on conflict (key) do nothing;

-- ─── دوال ────────────────────────────────────────────────────────────────────
create function public.is_platform_admin()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.platform_admins where user_id = auth.uid()
  )
$$;

create function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger tenants_set_updated_at
  before update on public.tenants
  for each row execute function public.set_updated_at();

create trigger subscriptions_set_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();

create trigger platform_settings_set_updated_at
  before update on public.platform_settings
  for each row execute function public.set_updated_at();

-- دورة الفوترة: تحذير 7 أيام ← تحذير 3 أيام ← سدّ عند الانتهاء.
-- لا تُسجَّل أحداث مكررة: الحدث يُكتب فقط عند تغيّر المرحلة.
create function public.run_billing_cycle()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_processed int := 0;
  v_warn_7d   int := 0;
  v_warn_3d   int := 0;
  v_blocked   int := 0;
begin
  if auth.uid() is not null and not public.is_platform_admin() then
    raise exception 'forbidden: platform admin only';
  end if;

  for r in
    select s.id as subscription_id, s.current_period_end,
           t.id as tenant_id, t.slug, t.name, t.stage
    from public.subscriptions s
    join public.tenants t on t.id = s.tenant_id
    where t.stage <> 'blocked'
  loop
    v_processed := v_processed + 1;

    if r.current_period_end <= now() then
      update public.tenants set stage = 'blocked' where id = r.tenant_id;
      update public.subscriptions set status = 'blocked' where id = r.subscription_id;
      insert into public.central_events (tenant_id, type, message, details)
      values (
        r.tenant_id, 'blocked',
        'تم سدّ الزبون ' || r.name || ' (' || r.slug || ') لانتهاء الاشتراك',
        jsonb_build_object('slug', r.slug, 'current_period_end', r.current_period_end)
      );
      v_blocked := v_blocked + 1;

    elsif r.current_period_end <= now() + interval '3 days' then
      if r.stage <> 'warn_3d' then
        update public.tenants set stage = 'warn_3d' where id = r.tenant_id;
        insert into public.central_events (tenant_id, type, message, details)
        values (
          r.tenant_id, 'warn_3d',
          'تحذير 3 أيام: اشتراك ' || r.name || ' (' || r.slug || ') ينتهي بعد 3 أيام أو أقل',
          jsonb_build_object('slug', r.slug, 'current_period_end', r.current_period_end)
        );
        v_warn_3d := v_warn_3d + 1;
      end if;

    elsif r.current_period_end <= now() + interval '7 days' then
      if r.stage = 'active' then
        update public.tenants set stage = 'warn_7d' where id = r.tenant_id;
        insert into public.central_events (tenant_id, type, message, details)
        values (
          r.tenant_id, 'warn_7d',
          'تحذير أول: اشتراك ' || r.name || ' (' || r.slug || ') ينتهي خلال 7 أيام',
          jsonb_build_object('slug', r.slug, 'current_period_end', r.current_period_end)
        );
        v_warn_7d := v_warn_7d + 1;
      end if;

    elsif r.stage in ('warn_7d', 'warn_3d') then
      update public.tenants set stage = 'active' where id = r.tenant_id;
    end if;
  end loop;

  return jsonb_build_object(
    'processed', v_processed,
    'warn_7d', v_warn_7d,
    'warn_3d', v_warn_3d,
    'blocked', v_blocked
  );
end;
$$;

-- ─── RLS: الإدارة فقط ───────────────────────────────────────────────────────
alter table public.platform_admins      enable row level security;
alter table public.tenants              enable row level security;
alter table public.subscriptions        enable row level security;
alter table public.tenant_members       enable row level security;
alter table public.central_events       enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.platform_settings    enable row level security;

create policy "platform admins see own row or all admins"
  on public.platform_admins
  for all
  using (user_id = auth.uid() or public.is_platform_admin())
  with check (public.is_platform_admin());

create policy "platform admins full access tenants"
  on public.tenants for all
  using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy "platform admins full access subscriptions"
  on public.subscriptions for all
  using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy "platform admins full access tenant_members"
  on public.tenant_members for all
  using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy "platform admins full access central_events"
  on public.central_events for all
  using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy "platform admins full access payment_transactions"
  on public.payment_transactions for all
  using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy "platform admins full access platform_settings"
  on public.platform_settings for all
  using (public.is_platform_admin()) with check (public.is_platform_admin());

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
revoke all on all tables in schema public from anon;
grant execute on function public.is_platform_admin() to authenticated, service_role;
grant execute on function public.run_billing_cycle() to authenticated, service_role;

-- ─── bucket الإيصالات: خاص، 10MB، صور + PDF ─────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment-proofs',
  'payment-proofs',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'application/pdf']
)
on conflict (id) do nothing;

create policy "platform admins manage payment proofs"
  on storage.objects for all
  using (bucket_id = 'payment-proofs' and public.is_platform_admin())
  with check (bucket_id = 'payment-proofs' and public.is_platform_admin());
