import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

// التوكن يُقرأ هنا فقط (سيرفر) — لا يصل المتصفح أبداً ولا يُكتب بأي كود.
// الاسم الرسمي: SUPABASE_ACCESS_TOKEN (توكن حساب مالك منظمات الزبائن).
// قبول SUPABASE_MANAGEMENT_TOKEN كاسم بديل لنفس القيمة.
const MANAGEMENT_TOKEN =
  process.env.SUPABASE_ACCESS_TOKEN || process.env.SUPABASE_MANAGEMENT_TOKEN || '';

// GET: جاهزية التوكن فقط (قيمة منطقية — لا تُسرَّب القيمة نفسها)
export async function GET() {
  return NextResponse.json({ ready: Boolean(MANAGEMENT_TOKEN), hasToken: Boolean(MANAGEMENT_TOKEN) });
}

function hubClientWithUserToken(userToken: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
  return createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${userToken}` } },
    auth: { persistSession: false },
  });
}

async function requireAdmin(request: Request) {
  const auth = request.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : '';
  if (!token) return { error: NextResponse.json({ ok: false, error: 'غير مصرح: سجّل دخولك أولاً.' }, { status: 401 }) };

  const db = hubClientWithUserToken(token);
  const { data: userData, error: uErr } = await db.auth.getUser();
  if (uErr || !userData.user) {
    return { error: NextResponse.json({ ok: false, error: 'جلسة غير صالحة.' }, { status: 401 }) };
  }
  const { data: admin } = await db
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', userData.user.id)
    .maybeSingle();
  if (!admin) {
    return { error: NextResponse.json({ ok: false, error: 'غير مدير: هذه العملية لمدير منصة واحة فقط.' }, { status: 403 }) };
  }
  return { db, user: userData.user };
}

async function callManagementApi(action: 'pause' | 'restore', projectRef: string): Promise<Response> {
  return fetch(`https://api.supabase.com/v1/projects/${encodeURIComponent(projectRef)}/${action}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${MANAGEMENT_TOKEN}` },
  });
}

type TenantRow = {
  id: string;
  slug: string;
  name: string;
  isolation: string;
  project_ref: string | null;
  project_status: string;
} | null;

async function markPaused(db: ReturnType<typeof hubClientWithUserToken>, t: NonNullable<TenantRow>, via: string) {
  await db.from('tenants').update({ project_status: 'paused' }).eq('id', t.id);
  await db.from('central_events').insert({
    tenant_id: t.id,
    type: 'project_paused',
    message: `أُوقف مشروع الزبون ${t.name} (${t.slug}) فيزيائياً عبر Management API`,
    details: { slug: t.slug, project_ref: t.project_ref, via },
  });
}

async function markRestored(db: ReturnType<typeof hubClientWithUserToken>, t: NonNullable<TenantRow>, via: string) {
  await db.from('tenants').update({ project_status: 'running' }).eq('id', t.id);
  await db.from('central_events').insert({
    tenant_id: t.id,
    type: 'project_restored',
    message: `استُعيد مشروع الزبون ${t.name} (${t.slug}) عبر Management API`,
    details: { slug: t.slug, project_ref: t.project_ref, via },
  });
}

// POST { action: 'pause'|'restore', tenant_id?|slug?|project_ref? }
// POST { action: 'pause_blocked' }  → إيقاف كل الزبائن المسدودين المعزولين دفعة واحدة
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.action !== 'string') {
    return NextResponse.json({ ok: false, error: 'طلب غير صالح: action مطلوب.' }, { status: 400 });
  }

  const gate = await requireAdmin(request);
  if ('error' in gate && gate.error) return gate.error;
  const db = gate.db!;

  if (body.action === 'pause_blocked') {
    if (!MANAGEMENT_TOKEN) {
      return NextResponse.json(
        { ok: false, error: 'تعذّر الإيقاف: توكن إدارة المشاريع غير مضبوط على السيرفر (SUPABASE_ACCESS_TOKEN). لم يُغيَّر شيء.' },
        { status: 503 },
      );
    }
    const { data, error } = await db
      .from('tenants')
      .select('id, slug, name, isolation, project_ref, project_status')
      .eq('stage', 'blocked')
      .eq('isolation', 'siloed')
      .eq('project_status', 'running')
      .not('project_ref', 'is', null);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

    const paused: string[] = [];
    const failed: { slug?: string; error?: string }[] = [];
    for (const t of (data ?? []) as NonNullable<TenantRow>[]) {
      try {
        const res = await callManagementApi('pause', t.project_ref!);
        if (!res.ok) {
          failed.push({ slug: t.slug, error: `Management API ${res.status}` });
          continue;
        }
        await markPaused(db, t, 'pause_blocked');
        paused.push(t.slug);
      } catch (e) {
        failed.push({ slug: t.slug, error: e instanceof Error ? e.message : 'network error' });
      }
    }
    return NextResponse.json({ ok: true, paused, failed, count: paused.length });
  }

  if (body.action !== 'pause' && body.action !== 'restore') {
    return NextResponse.json({ ok: false, error: 'action يجب أن يكون pause أو restore أو pause_blocked.' }, { status: 400 });
  }

  let query = db.from('tenants').select('id, slug, name, isolation, project_ref, project_status');
  if (typeof body.tenant_id === 'string') query = query.eq('id', body.tenant_id);
  else if (typeof body.slug === 'string') query = query.eq('slug', body.slug);
  else if (typeof body.project_ref === 'string') query = query.eq('project_ref', body.project_ref);
  else return NextResponse.json({ ok: false, error: 'حدّد tenant_id أو slug أو project_ref.' }, { status: 400 });

  const { data: tenantRow, error: tErr } = await query.maybeSingle<TenantRow>();
  if (tErr) return NextResponse.json({ ok: false, error: tErr.message }, { status: 500 });
  if (!tenantRow) return NextResponse.json({ ok: false, error: 'الزبون غير موجود.' }, { status: 404 });
  if (tenantRow.isolation !== 'siloed') {
    return NextResponse.json({ ok: false, error: 'الإيقاف الفيزيائي لمشروع معزول (siloed) فقط — هذا الزبون مشترك العزل.' }, { status: 400 });
  }
  if (!tenantRow.project_ref) {
    return NextResponse.json({ ok: false, error: 'لا project_ref مسجل لهذا الزبون.' }, { status: 400 });
  }
  if (!MANAGEMENT_TOKEN) {
    return NextResponse.json(
      { ok: false, error: 'تعذّر الإيقاف: توكن إدارة المشاريع غير مضبوط على السيرفر (SUPABASE_ACCESS_TOKEN). لم يُغيَّر شيء.' },
      { status: 503 },
    );
  }

  const res = await callManagementApi(body.action, tenantRow.project_ref);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    return NextResponse.json(
      { ok: false, error: `فشل Management API (${res.status})${text ? `: ${text.slice(0, 200)}` : ''}` },
      { status: 502 },
    );
  }

  if (body.action === 'pause') await markPaused(db, tenantRow, 'api_project');
  else await markRestored(db, tenantRow, 'api_project');

  return NextResponse.json({ ok: true, slug: tenantRow.slug, project_ref: tenantRow.project_ref, action: body.action });
}
