import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getCloudflareContext } from '@opennextjs/cloudflare';

/*
 * قراءة المتغيرات وقت الطلب حصراً — لا عند تحميل الكود:
 * على Cloudflare تُسلّم المتغيرات/الأسرار للوركر عبر سياق الطلب،
 * وقراءتها من process.env عند التحميل قد تلتقط قيمة فارغة وتبقى فارغة بذاكرة العزل.
 * التوكنات تُقرأ هنا فقط (سيرفر) — لا تصل المتصفح أبداً ولا تُكتب بأي كود.
 */
function envValue(name: string): string {
  const fromProcess = process.env[name] ?? '';
  if (fromProcess) return fromProcess;
  try {
    const ctx = getCloudflareContext();
    const v = (ctx.env as Record<string, unknown> | undefined)?.[name];
    return typeof v === 'string' ? v : '';
  } catch {
    return '';
  }
}

// توكن إدارة مشاريع Supabase (الاسم الرسمي SUPABASE_ACCESS_TOKEN، ويُقبل MANAGEMENT كبديل)
function managementToken(): string {
  return envValue('SUPABASE_ACCESS_TOKEN') || envValue('SUPABASE_MANAGEMENT_TOKEN');
}

// توكن كلودفلير لإيقاف/استعادة نشر الواجهة: صلاحية Account · Pages · Edit
// trim: اللصق من الجوال قد يضيف مسافة/سطراً زائداً فيرفض كلودفلير التوكن كاملاً
function cfEnvToken(): string {
  return envValue('CLOUDFLARE_API_TOKEN').trim();
}
function cfEnvAccountId(): string {
  return envValue('CLOUDFLARE_ACCOUNT_ID').trim();
}

// GET: جاهزية التوكنات فقط (قيم منطقية — لا تُسرَّب القيم نفسها)
export async function GET() {
  const cfReady = Boolean(cfEnvToken() && cfEnvAccountId());
  const mgmtReady = Boolean(managementToken());
  return NextResponse.json({
    ready: mgmtReady,
    hasToken: mgmtReady,
    cloudflareReady: cfReady,
    hasCloudflareToken: cfReady,
  });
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
    headers: { Authorization: `Bearer ${managementToken()}` },
  });
}

type TenantRow = {
  id: string;
  slug: string;
  name: string;
  isolation: string;
  project_ref: string | null;
  project_status: string;
  deploy_type: string | null;
  deploy_project: string | null;
  deploy_url: string | null;
  deploy_status: string | null;
  deploy_last_good_id: string | null;
} | null;

const TENANT_COLS =
  'id, slug, name, isolation, project_ref, project_status, deploy_type, deploy_project, deploy_url, deploy_status, deploy_last_good_id';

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

/* ─── إعدادات كلودفلير: متغيرات الوركر أولاً، ثم جدول الإعدادات (مدير فقط) ─── */
interface CfConfig {
  token: string;
  accountId: string;
  ready: boolean;
  tokenSource: 'env' | 'db' | null;
  accountSource: 'env' | 'db' | null;
}

async function resolveCfConfig(db: ReturnType<typeof hubClientWithUserToken>): Promise<CfConfig> {
  let token = cfEnvToken();
  let accountId = cfEnvAccountId();
  let tokenSource: CfConfig['tokenSource'] = token ? 'env' : null;
  let accountSource: CfConfig['accountSource'] = accountId ? 'env' : null;
  if (!token || !accountId) {
    const { data } = await db
      .from('platform_settings')
      .select('key, value')
      .in('key', ['cloudflare_account_id', 'cloudflare_api_token']);
    for (const row of (data ?? []) as { key: string; value: unknown }[]) {
      const v = typeof row.value === 'string' ? row.value.trim() : '';
      if (!v) continue;
      if (row.key === 'cloudflare_api_token' && !token) {
        token = v;
        tokenSource = 'db';
      }
      if (row.key === 'cloudflare_account_id' && !accountId) {
        accountId = v;
        accountSource = 'db';
      }
    }
  }
  return { token, accountId, ready: Boolean(token && accountId), tokenSource, accountSource };
}

/* مرشحات إعدادات كلودفلير مرتبة للقراءة: البيئة أولاً ثم الداتابيس ثم الخليط.
 * الضروري لعمليات القراءة فقط (مثل جلب المشاريع): إن كان توكن الـ Runtime قديماً
 * أو مرفوضاً وكان بالداتابيس توكن آخر مُختبر عبر cf_save، نجرّب الثاني بدل الفشل. */
interface CfCandidate {
  token: string;
  accountId: string;
  source: 'env' | 'db';
}

async function cfConfigCandidates(db: ReturnType<typeof hubClientWithUserToken>): Promise<CfCandidate[]> {
  const envToken = cfEnvToken();
  const envAccount = cfEnvAccountId();
  let dbToken = '';
  let dbAccount = '';
  const { data } = await db
    .from('platform_settings')
    .select('key, value')
    .in('key', ['cloudflare_account_id', 'cloudflare_api_token']);
  for (const row of (data ?? []) as { key: string; value: unknown }[]) {
    const v = typeof row.value === 'string' ? row.value.trim() : '';
    if (!v) continue;
    if (row.key === 'cloudflare_api_token') dbToken = v;
    if (row.key === 'cloudflare_account_id') dbAccount = v;
  }
  const raw: CfCandidate[] = [
    { token: envToken, accountId: envAccount, source: 'env' },
    { token: dbToken || envToken, accountId: dbAccount || envAccount, source: 'db' },
    { token: envToken || dbToken, accountId: envAccount || dbAccount, source: 'db' },
  ];
  const seen = new Set<string>();
  const out: CfCandidate[] = [];
  for (const c of raw) {
    if (!c.token || !c.accountId) continue;
    const key = `${c.token}\n${c.accountId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

function cfProjectUrl(p: { name?: string; subdomain?: string; domains?: string[] }): string {
  const pagesDomain = p.domains?.find((d) => d.endsWith('.pages.dev'));
  if (pagesDomain) return `https://${pagesDomain}`;
  const sub = (p.subdomain ?? '').replace(/^https?:\/\//, '').replace(/\/$/, '');
  if (sub) return sub.includes('.') ? `https://${sub}` : `https://${sub}.pages.dev`;
  return p.name ? `https://${p.name}.pages.dev` : '';
}

// ─── Cloudflare: إيقاف/استعادة نشر الواجهة (Pages) ──────────────────────────
// يوقف الواجهة المنشورة بصفحة توقف (Worker داخل مشروع Pages نفسه) دون لمس
// داتابيس الزبون، ويعطّل النشر التلقائي من Git حتى لا يعيد الدفع إحياء الموقع،
// ثم يستعيد آخر نشر ناجح عبر Rollback عند التفعيل.

type CfResultInfo = {
  page?: number;
  per_page?: number;
  total_pages?: number;
  count?: number;
  total_count?: number;
};

type CfEnvelope<T> = {
  success: boolean;
  errors?: { message?: string; code?: number }[];
  result?: T;
  result_info?: CfResultInfo;
};

async function cfFetchFull<T>(
  path: string,
  init: RequestInit,
  token: string,
): Promise<{ result: T; resultInfo?: CfResultInfo }> {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });
  const data = (await res.json().catch(() => null)) as CfEnvelope<T> | null;
  if (!res.ok || !data?.success) {
    const msg =
      data?.errors
        ?.map((e) => (e.message ? (e.code ? `${e.message} (${e.code})` : e.message) : null))
        .filter(Boolean)
        .join('؛ ') || `HTTP ${res.status}`;
    throw new Error(`Cloudflare API: ${msg}`);
  }
  return { result: data.result as T, resultInfo: data.result_info };
}

async function cfFetch<T>(path: string, init: RequestInit = {}, token: string): Promise<T> {
  const { result } = await cfFetchFull<T>(path, init, token);
  return result;
}

/* قائمة كل مشاريع Pages بالحساب — بترقيم page فقط وبدون per_page إطلاقاً:
 * نقطة قائمة المشاريع ترفض per_page=100 (خطأ 8000024) وتتعامل مع page= وحدها.
 * نلفّ حتى صفحة فارغة أو آخر صفحة حسب result_info، وبحد أمان ٥٠ صفحة. */
async function listAllCfPagesProjects<T>(accountId: string, token: string): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= 50; page++) {
    const { result, resultInfo } = await cfFetchFull<T[]>(
      `/accounts/${accountId}/pages/projects?page=${page}`,
      {},
      token,
    );
    const rows = Array.isArray(result) ? result : [];
    all.push(...rows);
    const totalPages = resultInfo?.total_pages;
    if (typeof totalPages === 'number') {
      if (page >= totalPages) break;
    } else if (rows.length === 0) {
      break;
    } else if (typeof resultInfo?.page === 'number' && resultInfo.page !== page) {
      break;
    }
  }
  return all;
}

function cfProjectPath(project: string, accountId: string) {
  return `/accounts/${accountId}/pages/projects/${encodeURIComponent(project)}`;
}

type CfDeployment = {
  id: string;
  environment?: string;
  latest_stage?: { status?: string };
};

type CfProject = {
  production_branch?: string;
  source?: { type?: string; config?: Record<string, unknown> } | null;
};

async function setAutoProdDeploy(project: string, enabled: boolean, token: string, accountId: string) {
  const current = await cfFetch<CfProject>(cfProjectPath(project, accountId), {}, token);
  const source = current.source ?? { type: 'github' };
  await cfFetch(cfProjectPath(project, accountId), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: {
        ...source,
        config: { ...(source.config ?? {}), production_deployments_enabled: enabled },
      },
    }),
  }, token);
  return current;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

function suspendedWorkerJs(tenantName: string): string {
  const html =
    '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>تم الإيقاف لأغراض الصيانة</title></head><body style="font-family:Tahoma,Arial,sans-serif;' +
    'background:#0f1713;color:#edf3ee;min-height:100vh;margin:0;display:flex;align-items:center;' +
    'justify-content:center;text-align:center;padding:24px">' +
    `<main><h1>تم الإيقاف لأغراض الصيانة</h1><p>تم إيقاف موقع ${escapeHtml(tenantName)} مؤقتاً لأغراض الصيانة من إدارة المنصة.</p>` +
    '<p>نعتذر عن الإزعاج — نعمل على إعادة الموقع للخدمة قريباً. لاستفساراتكم يرجى مراجعة إدارة الموقع.</p></main></body></html>';
  return `export default { async fetch() { return new Response(${JSON.stringify(html)}, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }); } };`;
}

async function deployStop(db: ReturnType<typeof hubClientWithUserToken>, t: NonNullable<TenantRow>) {
  const cf = await resolveCfConfig(db);
  if (!cf.ready) {
    return NextResponse.json(
      { ok: false, error: 'تعذّر إيقاف الواجهة: ربط كلودفلير غير مكتمل — أكمل رقم الحساب والتوكن من قسم «ربط كلودفلير» بلوحة القيادة. لم يُغيَّر شيء.' },
      { status: 503 },
    );
  }
  if ((t.deploy_type ?? 'pages') !== 'pages') {
    return NextResponse.json(
      { ok: false, error: 'إيقاف الواجهة حالياً مدعوم لمشاريع Cloudflare Pages فقط — هذا الزبون مضبوط كنوع نشر آخر.' },
      { status: 400 },
    );
  }
  const project = (t.deploy_project ?? '').trim();
  if (!project) {
    return NextResponse.json({ ok: false, error: 'لا اسم مشروع Cloudflare مسجل لهذا الزبون (deploy_project). عبّئه من ملف الزبون أولاً.' }, { status: 400 });
  }
  if (t.deploy_status === 'stopped') {
    return NextResponse.json({ ok: true, already: true, slug: t.slug, project });
  }

  let autoDisabledHere = false;
  try {
    const deployments = await cfFetch<CfDeployment[]>(
      `${cfProjectPath(project, cf.accountId)}/deployments?env=production&per_page=5`,
      {},
      cf.token,
    );
    const lastGood =
      deployments.find((d) => d.latest_stage?.status === 'success') ?? deployments[0] ?? null;

    const proj = await setAutoProdDeploy(project, false, cf.token, cf.accountId);
    autoDisabledHere = true;
    const branch = proj.production_branch || 'main';

    const form = new FormData();
    form.append('branch', branch);
    form.append('manifest', '{}');
    form.append('commit_dirty', 'false');
    form.append(
      '_worker.js',
      new Blob([suspendedWorkerJs(t.name)], { type: 'application/javascript' }),
      '_worker.js',
    );
    const created = await cfFetch<CfDeployment>(`${cfProjectPath(project, cf.accountId)}/deployments`, {
      method: 'POST',
      body: form,
    }, cf.token);

    await db
      .from('tenants')
      .update({ deploy_status: 'stopped', deploy_last_good_id: lastGood?.id ?? null })
      .eq('id', t.id);
    await db.from('central_events').insert({
      tenant_id: t.id,
      type: 'deploy_stopped',
      message: `أُوقفت واجهة الزبون ${t.name} (${t.slug}) المنشورة على Cloudflare (مشروع ${project})`,
      details: { slug: t.slug, project, last_good_deployment: lastGood?.id ?? null, placeholder_deployment: created.id },
    });
    return NextResponse.json({ ok: true, slug: t.slug, project, placeholder_deployment: created.id });
  } catch (e) {
    if (autoDisabledHere) {
      await setAutoProdDeploy(project, true, cf.token, cf.accountId).catch(() => undefined);
    }
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'فشل إيقاف الواجهة عبر Cloudflare API.' },
      { status: 502 },
    );
  }
}

async function deployResume(db: ReturnType<typeof hubClientWithUserToken>, t: NonNullable<TenantRow>) {
  const cf = await resolveCfConfig(db);
  if (!cf.ready) {
    return NextResponse.json(
      { ok: false, error: 'تعذّر تفعيل الواجهة: ربط كلودفلير غير مكتمل — أكمل رقم الحساب والتوكن من قسم «ربط كلودفلير» بلوحة القيادة. لم يُغيَّر شيء.' },
      { status: 503 },
    );
  }
  const project = (t.deploy_project ?? '').trim();
  if (!project) {
    return NextResponse.json({ ok: false, error: 'لا اسم مشروع Cloudflare مسجل لهذا الزبون (deploy_project).' }, { status: 400 });
  }
  if (t.deploy_status !== 'stopped') {
    return NextResponse.json({ ok: true, already: true, slug: t.slug, project });
  }
  if (!t.deploy_last_good_id) {
    return NextResponse.json(
      { ok: false, error: 'لا يوجد نشر أخير ناجح محفوظ للاسترجاع — أعد نشر الموقع يدوياً من لوحة Cloudflare ثم فعّل النشر من الهب.' },
      { status: 400 },
    );
  }
  try {
    await cfFetch(`${cfProjectPath(project, cf.accountId)}/deployments/${encodeURIComponent(t.deploy_last_good_id)}/rollback`, {
      method: 'POST',
    }, cf.token);
    let warning: string | undefined;
    try {
      await setAutoProdDeploy(project, true, cf.token, cf.accountId);
    } catch {
      warning = 'استُعيد النشر، لكن تعذّر إعادة تفعيل النشر التلقائي من Git — فعّله من إعدادات مشروع كلودفلير عند الحاجة.';
    }
    await db.from('tenants').update({ deploy_status: 'live' }).eq('id', t.id);
    await db.from('central_events').insert({
      tenant_id: t.id,
      type: 'deploy_restored',
      message: `استُعيدت واجهة الزبون ${t.name} (${t.slug}) المنشورة على Cloudflare (مشروع ${project})`,
      details: { slug: t.slug, project, restored_deployment: t.deploy_last_good_id },
    });
    return NextResponse.json({
      ok: true,
      slug: t.slug,
      project,
      ...(warning ? { warning } : {}),
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'فشل استعادة الواجهة عبر Cloudflare API.' },
      { status: 502 },
    );
  }
}

/* ─── الإيقاف التلقائي المجدول ──────────────────────────────────────────────
 * يُستدعى يومياً من مجدول خارجي (GitHub Actions) بسرّ HUB_CRON_SECRET، أو يدوياً
 * من لوحة القيادة كمدير. يوقف واجهات Pages للزبائن الذين انتهى اشتراكهم منذ أكثر
 * من فترة السماح (auto_pause_grace_days). الداتابيس تُوقف بالمسار نفسه إن توفر
 * توكن الإدارة وكانت معزولة. كل تشغيل يُسجَّل بحدث auto_pause_run. */
function serviceClient(): ReturnType<typeof hubClientWithUserToken> | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const key = envValue('SUPABASE_SERVICE_ROLE_KEY').trim();
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function runAutoPauseDue(
  db: ReturnType<typeof hubClientWithUserToken>,
  via: 'cron' | 'admin',
): Promise<Response> {
  const { data: settings } = await db
    .from('platform_settings')
    .select('key, value')
    .in('key', ['auto_pause', 'auto_pause_grace_days']);
  const smap = new Map<string, unknown>();
  for (const r of (settings ?? []) as { key: string; value: unknown }[]) smap.set(r.key, r.value);
  const enabled = smap.get('auto_pause') === true || smap.get('auto_pause') === 'true';
  if (!enabled) {
    return NextResponse.json({
      ok: true, disabled: true, stopped: [], failed: [], checked: 0, due: 0,
      error: 'الإيقاف التلقائي مطفي — فعّله من بطاقة الأتمتة بلوحة القيادة أولاً.',
    });
  }
  const graceRaw = Number(smap.get('auto_pause_grace_days') ?? 0);
  const graceDays = Number.isFinite(graceRaw) ? Math.min(60, Math.max(0, Math.floor(graceRaw))) : 0;

  let billingWarning: string | undefined;
  try {
    const { error: rpcErr } = await db.rpc('run_billing_cycle');
    if (rpcErr) billingWarning = rpcErr.message;
  } catch (e) {
    billingWarning = e instanceof Error ? e.message : 'تعذّر تشغيل دورة الفوترة';
  }

  // أولاً: استعادة نوافذ الصيانة التي حان وقتها (إن طُبّقت هجرة العمود)
  const restored: string[] = [];
  const restoreFailed: { slug?: string; error?: string }[] = [];
  let restoreWarning: string | undefined;
  {
    const { data: mrows, error: merr } = await db
      .from('tenants')
      .select('id, slug, name, isolation, project_ref, project_status, deploy_type, deploy_project, deploy_url, deploy_status, deploy_last_good_id')
      .eq('deploy_status', 'stopped')
      .not('maintenance_restore_at', 'is', null)
      .lte('maintenance_restore_at', new Date().toISOString());
    if (merr) {
      restoreWarning = 'الاستعادة المجدولة معطلة: طبّق هجرة migrations/20270102_maintenance_window.sql بقاعدة بيانات الهب.';
    } else {
      for (const r of (mrows ?? []) as unknown as NonNullable<TenantRow>[]) {
        const rr = await deployResume(db, r);
        const jj = (await rr.json().catch(() => ({ ok: false }))) as { ok?: boolean; already?: boolean; error?: string };
        if (jj.ok) {
          restored.push(r.slug);
          await db.from('tenants').update({ maintenance_restore_at: null }).eq('id', r.id);
        } else {
          restoreFailed.push({ slug: r.slug, error: jj.error ?? 'فشلت الاستعادة' });
        }
      }
    }
  }

  const cutoff = new Date(Date.now() - graceDays * 86_400_000).toISOString();
  const { data, error } = await db
    .from('tenants')
    .select(
      'id, slug, name, isolation, project_ref, project_status, deploy_type, deploy_project, deploy_url, deploy_status, deploy_last_good_id, subscriptions(current_period_end, status)',
    )
    .eq('deploy_status', 'live')
    .not('deploy_project', 'is', null);
  if (error) {
    return NextResponse.json({ ok: false, error: `تعذّر جلب الزبائن المستحقين للفحص: ${error.message}` }, { status: 500 });
  }

  type DueRow = NonNullable<TenantRow> & {
    subscriptions?: { current_period_end?: string; status?: string } | { current_period_end?: string; status?: string }[] | null;
  };
  const rows = (data ?? []) as unknown as DueRow[];
  const due = rows.filter((r) => {
    if ((r.deploy_type ?? 'pages') !== 'pages') return false;
    const sub = Array.isArray(r.subscriptions) ? r.subscriptions[0] : r.subscriptions;
    const end = sub?.current_period_end ? new Date(sub.current_period_end).getTime() : NaN;
    return Number.isFinite(end) && new Date(end).toISOString() <= cutoff;
  });

  const stopped: string[] = [];
  const failed: { slug?: string; error?: string }[] = [];
  for (const r of due) {
    const tenantRow: NonNullable<TenantRow> = {
      id: r.id, slug: r.slug, name: r.name, isolation: r.isolation,
      project_ref: r.project_ref, project_status: r.project_status,
      deploy_type: r.deploy_type, deploy_project: r.deploy_project,
      deploy_url: r.deploy_url, deploy_status: r.deploy_status,
      deploy_last_good_id: r.deploy_last_good_id,
    };
    const res = await deployStop(db, tenantRow);
    const j = (await res.json().catch(() => ({ ok: false }))) as { ok?: boolean; error?: string };
    if (j.ok) {
      stopped.push(r.slug);
      if (r.isolation === 'siloed' && r.project_ref && managementToken()) {
        try {
          const m = await callManagementApi('pause', r.project_ref);
          if (m.ok) await markPaused(db, tenantRow, 'auto_pause_due');
        } catch {
          /* إيقاف الواجهة تم — فشل إيقاف الداتابيس لا يلغي التقدم */
        }
      }
    } else {
      failed.push({ slug: r.slug, error: j.error ?? 'فشل الإيقاف' });
      if (res.status === 503) break; // الربط غير مكتمل — الباقي بلا جدوى
    }
  }

  // تقرير تيليغرام اليومي (اختياري): يُرسل إن ضُبط TELEGRAM_BOT_TOKEN/CHAT_ID بالأسرار
  let telegramSent = false;
  let telegramWarning: string | undefined;
  const tgToken = envValue('TELEGRAM_BOT_TOKEN').trim();
  const tgChat = envValue('TELEGRAM_CHAT_ID').trim();
  if (tgToken && tgChat) {
    try {
      const [bRes, sRes] = await Promise.all([
        db.from('tenants').select('id', { count: 'exact', head: true }).eq('stage', 'blocked'),
        db.from('tenants').select('id', { count: 'exact', head: true }).eq('deploy_status', 'stopped'),
      ]);
      const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const text = [
        '<b>تقرير واحة اليومي</b>',
        `فحص الإيقاف التلقائي (${via === 'cron' ? 'مجدول ٣ الفجر' : 'يدوي'}) اكتمل`,
        `أُوقفت اليوم: <b>${stopped.length}</b>${stopped.length ? ` (${stopped.map(esc).join('، ')})` : ''}`,
        `استُعيدت من الصيانة: <b>${restored.length}</b>${restored.length ? ` (${restored.map(esc).join('، ')})` : ''}`,
        `فشل: <b>${failed.length + restoreFailed.length}</b>`,
        `مسدودون الآن: <b>${bRes.count ?? 0}</b> · واجهات موقوفة الآن: <b>${sRes.count ?? 0}</b>`,
      ].join('\n');
      const tres = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: tgChat, text, parse_mode: 'HTML', disable_web_page_preview: true }),
      });
      if (!tres.ok) throw new Error('telegram send failed');
      telegramSent = true;
    } catch {
      telegramWarning = 'تعذّر إرسال تقرير تيليغرام — تأكد من TELEGRAM_BOT_TOKEN/CHAT_ID.';
    }
  }

  await db.from('central_events').insert({
    tenant_id: null,
    type: 'auto_pause_run',
    message: `فحص الإيقاف التلقائي (${via === 'cron' ? 'مجدول' : 'يدوي'}): أُوقفت ${stopped.length} واجهة${restored.length ? ` واستُعيدت ${restored.length} من الصيانة` : ''}${failed.length ? ` وفشل ${failed.length}` : ''}${billingWarning ? ' — ملاحظة دورة الفوترة: ' + billingWarning : ''}`,
    details: { via, grace_days: graceDays, checked: rows.length, due: due.length, stopped, failed, restored, restore_failed: restoreFailed, telegram_sent: telegramSent },
  });

  return NextResponse.json({
    ok: true, stopped, failed, checked: rows.length, due: due.length, graceDays, restored,
    telegramSent,
    ...(billingWarning ? { billingWarning } : {}),
    ...(restoreWarning ? { restoreWarning } : {}),
    ...(telegramWarning ? { telegramWarning } : {}),
  });
}

// POST { action: 'pause'|'restore', tenant_id?|slug?|project_ref? }
// POST { action: 'pause_blocked' }  → إيقاف كل الزبائن المسدودين المعزولين دفعة واحدة
// POST { action: 'deploy_stop'|'deploy_resume', tenant_id?|slug? } → إيقاف/استعادة واجهة Cloudflare Pages
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.action !== 'string') {
    return NextResponse.json({ ok: false, error: 'طلب غير صالح: action مطلوب.' }, { status: 400 });
  }

  // المجدول الخارجي (GitHub Actions): سر منفصل بعميل خدمة — بلا جلسة مستخدم
  if (body.action === 'auto_pause_due') {
    const cronSecret = envValue('HUB_CRON_SECRET').trim();
    const hdr = (request.headers.get('x-cron-secret') ?? '').trim();
    const auth = request.headers.get('authorization') ?? '';
    const bearer = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : '';
    if (cronSecret && (hdr === cronSecret || bearer === cronSecret)) {
      const svc = serviceClient();
      if (!svc) {
        return NextResponse.json(
          { ok: false, error: 'تعذّر التشغيل المجدول: SUPABASE_SERVICE_ROLE_KEY غير مضبوط على سيرفر الهب (Runtime secret). لم يُغيَّر شيء.' },
          { status: 503 },
        );
      }
      return runAutoPauseDue(svc, 'cron');
    }
  }

  const gate = await requireAdmin(request);
  if ('error' in gate && gate.error) return gate.error;
  const db = gate.db!;

  if (body.action === 'auto_pause_due') {
    return runAutoPauseDue(db, 'admin');
  }

  if (body.action === 'pause_blocked') {
    if (!managementToken()) {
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

  // حالة ربط كلودفلير (بلا قيم سرية بالرد — رقم الحساب غير سري)
  if (body.action === 'cf_status') {
    const cfg = await resolveCfConfig(db);
    return NextResponse.json({
      ok: true,
      cloudflareReady: cfg.ready,
      hasToken: Boolean(cfg.token),
      hasAccountId: Boolean(cfg.accountId),
      accountId: cfg.accountId,
      tokenSource: cfg.tokenSource,
    });
  }

  // حفظ إعدادات كلودفلير من لوحة التحكم (تُخزن بجدول الإعدادات — مدير فقط)
  if (body.action === 'cf_save') {
    const accountId = typeof body.account_id === 'string' ? body.account_id.trim() : '';
    const tokenInput = typeof body.api_token === 'string' ? body.api_token.trim() : '';
    if (!/^[a-fA-F0-9]{32}$/.test(accountId)) {
      return NextResponse.json({ ok: false, error: 'رقم حساب كلودفلير يجب أن يكون ٣٢ حرفاً — انسخه من رابط لوحة كلودفلير (dash.cloudflare.com/<الرقم>/...).' }, { status: 400 });
    }
    const cfg = await resolveCfConfig(db);
    const token = tokenInput || cfg.token;
    if (!token) {
      return NextResponse.json({ ok: false, error: 'الصق توكن كلودفلير بصلاحية Cloudflare Pages · Edit.' }, { status: 400 });
    }
    // اختبار الاتصال الفعلي قبل الحفظ — التوكن الخاطئ لا يُحفظ
    let projectsCount = 0;
    try {
      const projects = await listAllCfPagesProjects<unknown>(accountId, token);
      projectsCount = projects.length;
    } catch (e) {
      return NextResponse.json({ ok: false, error: `فشل اختبار الاتصال بكلودفلير: ${e instanceof Error ? e.message : 'خطأ غير معروف'} — تأكد من رقم الحساب وصلاحيات التوكن، لم يُحفظ شيء.` }, { status: 400 });
    }
    const rows = [{ key: 'cloudflare_account_id', value: accountId }];
    if (tokenInput) rows.push({ key: 'cloudflare_api_token', value: tokenInput });
    const { error: upErr } = await db.from('platform_settings').upsert(rows, { onConflict: 'key' });
    if (upErr) {
      return NextResponse.json({ ok: false, error: upErr.message }, { status: 500 });
    }
    await db.from('central_events').insert({
      tenant_id: null,
      type: 'cloudflare_linked',
      message: `حُفظ ربط كلودفلير ونجح اختبار الاتصال — ${projectsCount} مشروع Pages بالحساب`,
      details: { account_id: accountId, projects_count: projectsCount, token_updated: Boolean(tokenInput) },
    });
    return NextResponse.json({ ok: true, cloudflareReady: true, hasToken: true, hasAccountId: true, accountId, projectsCount });
  }

  // قائمة مشاريع Pages بحساب كلودفلير — لاختيارها من واجهة الهب بدل الكتابة اليدوية
  // قراءة بحتة: تُجرَّب مرشحات الإعدادات بالترتيب (Runtime ثم الداتابيس) حتى يظهر
  // المشاريع ما دام أيٌّ من المصدرين يحمل توكناً صالحاً على هذا الحساب.
  if (body.action === 'cf_projects') {
    const candidates = await cfConfigCandidates(db);
    if (candidates.length === 0) {
      return NextResponse.json({ ok: false, error: 'ربط كلودفلير غير مكتمل — أكمل رقم الحساب والتوكن من لوحة القيادة أولاً.' }, { status: 503 });
    }
    let lastError: unknown = null;
    for (const cfg of candidates) {
      try {
        const projects = await listAllCfPagesProjects<{
          name?: string;
          subdomain?: string;
          domains?: string[];
          production_branch?: string;
          source?: { config?: { owner?: string; repo_name?: string; production_branch?: string } | null } | null;
          latest_deployment?: { created_on?: string; latest_stage?: { status?: string } | null } | null;
        }>(cfg.accountId, cfg.token);
        const mapped = (projects ?? [])
          .map((p) => {
            const sc = p.source?.config ?? null;
            const repoName = sc?.repo_name ? (sc.owner ? `${sc.owner}/${sc.repo_name}` : sc.repo_name) : '';
            return {
              name: p.name ?? '',
              subdomain: p.subdomain ?? '',
              url: cfProjectUrl(p),
              productionBranch: p.production_branch || sc?.production_branch || '',
              repoName,
              latestStatus: p.latest_deployment?.latest_stage?.status ?? '',
              latestAt: p.latest_deployment?.created_on ?? '',
            };
          })
          .filter((p) => p.name !== '')
          .sort((a, b) => a.name.localeCompare(b.name));
        return NextResponse.json({
          ok: true,
          projects: mapped,
          projectsCount: mapped.length,
          tokenSource: cfg.source,
          accountId: cfg.accountId,
        });
      } catch (e) {
        lastError = e;
      }
    }
    return NextResponse.json(
      {
        ok: false,
        error: `فشل جلب مشاريع كلودفلير: ${lastError instanceof Error ? lastError.message : 'خطأ غير معروف'} — تأكد من التوكن بصلاحية Cloudflare Pages · Edit على هذا الحساب (بقسم Runtime variables and secrets أو ببطاقة الربط بلوحة القيادة).`,
      },
      { status: 502 },
    );
  }

  if (body.action === 'deploy_stop' || body.action === 'deploy_resume') {
    let dq = db.from('tenants').select(TENANT_COLS);
    if (typeof body.tenant_id === 'string') dq = dq.eq('id', body.tenant_id);
    else if (typeof body.slug === 'string') dq = dq.eq('slug', body.slug);
    else return NextResponse.json({ ok: false, error: 'حدّد tenant_id أو slug.' }, { status: 400 });

    const { data: dt, error: dErr } = await dq.maybeSingle<TenantRow>();
    if (dErr) return NextResponse.json({ ok: false, error: dErr.message }, { status: 500 });
    if (!dt) return NextResponse.json({ ok: false, error: 'الزبون غير موجود.' }, { status: 404 });

    return body.action === 'deploy_stop' ? deployStop(db, dt) : deployResume(db, dt);
  }

  if (body.action !== 'pause' && body.action !== 'restore') {
    return NextResponse.json({ ok: false, error: 'action يجب أن يكون pause أو restore أو pause_blocked أو deploy_stop أو deploy_resume.' }, { status: 400 });
  }

  let query = db.from('tenants').select(TENANT_COLS);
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
  if (!managementToken()) {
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
