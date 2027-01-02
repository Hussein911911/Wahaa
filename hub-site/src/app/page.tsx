'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity, Banknote, Check, ChevronLeft, CircleAlert, Download, KeyRound, Pause,
  Play, RefreshCw, Search, ShieldCheck, Store, TriangleAlert, UserPlus, Users, Wallet, Zap,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { callProjectApi } from '@/lib/actions';
import { daysLeft, fmtCompactIQD, fmtDate, fmtDateTime, fmtIQD, revenueByMonth } from '@/lib/format';
import { methodLabels, planLabels, siteTypeLabels, stageLabels, subOf, type CentralEvent, type Tenant } from '@/lib/types';
import {
  Avatar, BarChart, DaysPill, DonutChart, EmptyState, HBarChart, InfoNote,
  KpiCard, PageHead, StageBadge, TimelineItem,
} from '@/components/ui';

interface Kpis {
  total: number;
  active: number;
  warned: number;
  blocked: number;
  monthPayments: number;
}

const SITE_COLORS: Record<string, string> = {
  restaurant: '#34d399',
  store: '#fbbf24',
  website: '#60a5fa',
  other: '#a78bfa',
};
const PLAN_COLORS: Record<string, string> = {
  basic: '#60a5fa',
  standard: '#34d399',
  premium: '#d9b26a',
};

export default function DashboardPage() {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [events, setEvents] = useState<CentralEvent[]>([]);
  const [monthly, setMonthly] = useState<{ label: string; title: string; value: number; count: number }[]>([]);
  const [kpis, setKpis] = useState<Kpis>({ total: 0, active: 0, warned: 0, blocked: 0, monthPayments: 0 });
  const [dashSearch, setDashSearch] = useState('');
  const [autoPause, setAutoPause] = useState(false);
  const [autoGrace, setAutoGrace] = useState('0');
  const [autoBusy, setAutoBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [cfReady, setCfReady] = useState<boolean | null>(null);
  const [cfAccountId, setCfAccountId] = useState('');
  const [cfTokenInput, setCfTokenInput] = useState('');
  const [cfTokenSaved, setCfTokenSaved] = useState(false);
  const [cfBusy, setCfBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const db = supabase();
    const now = new Date();
    const since6 = new Date(now.getFullYear(), now.getMonth() - 5, 1).toISOString();
    const [tRes, eRes, pRes, sRes, tokRes, cfRes] = await Promise.all([
      db.from('tenants').select('*, subscriptions(*)').order('created_at', { ascending: false }),
      db.from('central_events').select('*, tenants(name, slug)').order('created_at', { ascending: false }).limit(10),
      db.from('payment_transactions').select('amount, paid_at').gte('paid_at', since6),
      db.from('platform_settings').select('key, value').in('key', ['auto_pause', 'auto_pause_grace_days']),
      fetch('/api/project').then((r) => r.json()).catch(() => null),
      callProjectApi({ action: 'cf_status' }).catch(() => null),
    ]);
    const list = (tRes.data ?? []) as unknown as Tenant[];
    setTenants(list);
    setEvents((eRes.data ?? []) as unknown as CentralEvent[]);
    const series = revenueByMonth((pRes.data ?? []) as { amount: number; paid_at: string }[], 6);
    setMonthly(series);
    setKpis({
      total: list.length,
      active: list.filter((t) => t.stage === 'active').length,
      warned: list.filter((t) => t.stage === 'warn_7d' || t.stage === 'warn_3d').length,
      blocked: list.filter((t) => t.stage === 'blocked').length,
      monthPayments: series[series.length - 1]?.value ?? 0,
    });
    const smap = new Map<string, unknown>();
    for (const r of (sRes.data ?? []) as { key: string; value: unknown }[]) smap.set(r.key, r.value);
    const v = smap.get('auto_pause');
    setAutoPause(v === true || v === 'true');
    const g = Number(smap.get('auto_pause_grace_days') ?? 0);
    setAutoGrace(String(Number.isFinite(g) ? Math.min(60, Math.max(0, g)) : 0));
    setCfReady(Boolean(cfRes?.cloudflareReady ?? tokRes?.cloudflareReady));
    if (cfRes?.accountId) setCfAccountId(cfRes.accountId);
    setCfTokenSaved(Boolean(cfRes?.hasToken));
    setLastUpdated(new Date());
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    // بيانات حية: تحديث صامت كل دقيقة بدون إعادة تحميل الصفحة
    const t = setInterval(() => void load(true), 60_000);
    return () => clearInterval(t);
  }, [load]);

  async function toggleAutoPause(next: boolean) {
    setAutoPause(next);
    setMsg(null);
    setErr(null);
    const { error } = await supabase().from('platform_settings').upsert({ key: 'auto_pause', value: next }, { onConflict: 'key' });
    if (error) {
      setAutoPause(!next);
      setErr(error.message);
    } else {
      setMsg(next ? 'فُعّل الإيقاف التلقائي: بعد كل فحص التجديد اليومي سيُوقف قاعدة بيانات المشاريع الموقوفة المعزولة.' : 'أُوقف الإيقاف التلقائي.');
    }
  }

  async function pauseBlockedNow(): Promise<string> {
    const res = await callProjectApi({ action: 'pause_blocked' });
    if (res.ok) return `تم إيقاف ${res.count ?? res.paused?.length ?? 0} مشروع.`;
    return res.error ?? 'تعذّر إيقاف المشاريع.';
  }

  async function saveGrace() {
    const days = Math.min(60, Math.max(0, Math.floor(Number(autoGrace) || 0)));
    setAutoBusy(true);
    setMsg(null);
    setErr(null);
    const { error } = await supabase()
      .from('platform_settings')
      .upsert({ key: 'auto_pause_grace_days', value: days }, { onConflict: 'key' });
    setAutoBusy(false);
    if (error) setErr(error.message);
    else {
      setAutoGrace(String(days));
      setMsg(`حُفظت فترة السماح: ${days} يوم بعد انتهاء الاشتراك قبل الإيقاف التلقائي.`);
    }
  }

  async function runAutoPauseNow() {
    setAutoBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await callProjectApi({ action: 'auto_pause_due' });
      if (!res.ok) {
        setErr(res.error ?? 'تعذّر تشغيل فحص الإيقاف التلقائي.');
      } else if (res.disabled) {
        setErr(res.error ?? 'الإيقاف التلقائي مطفي — فعّله بالمفتاح أعلاه أولاً.');
      } else {
        const stopped = res.stopped ?? [];
        const failed = res.failed ?? [];
        setMsg(
          `فحص الإيقاف التلقائي اكتمل: أُوقف ${stopped.length} موقع${stopped.length ? ` (${stopped.join('، ')})` : ''}` +
            `${failed.length ? ` — فشل ${failed.length}: ${failed.map((f) => f.slug ?? '?').join('، ')}` : ''}` +
            `${res.billingWarning ? ` — ملاحظة: ${res.billingWarning}` : ''}`,
        );
        await load(true);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذّر تشغيل فحص الإيقاف التلقائي.');
    } finally {
      setAutoBusy(false);
    }
  }

  async function runCycle() {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const { data, error } = await supabase().rpc('run_billing_cycle');
      if (error) throw error;
      const s = (data ?? {}) as Record<string, number>;
      await supabase().from('central_events').insert({
        tenant_id: null,
        type: 'billing_cycle',
        message: `شُغّل فحص التجديد اليومي يدوياً — عُولج ${s.processed ?? 0}، أُوقف ${s.blocked ?? 0}`,
        details: { processed: s.processed ?? 0, warn_7d: s.warn_7d ?? 0, warn_3d: s.warn_3d ?? 0, blocked: s.blocked ?? 0 },
      });
      let text = `اكتمل فحص التجديد اليومي — عُولج: ${s.processed ?? 0}، ينتهي خلال ٧ أيام: ${s.warn_7d ?? 0}، ينتهي خلال ٣ أيام: ${s.warn_3d ?? 0}، أُوقف: ${s.blocked ?? 0}.`;
      if (autoPause) {
        text += ` الإيقاف التلقائي مفعّل: ${await pauseBlockedNow()}`;
      }
      setMsg(text);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'فشل فحص التجديد اليومي');
    } finally {
      setBusy(false);
    }
  }

  async function pauseNow() {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const text = await pauseBlockedNow();
      if (text.startsWith('تم')) setMsg(text);
      else setErr(text);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function exportAll() {
    setExporting(true);
    setMsg(null);
    setErr(null);
    try {
      const { data: pays, error: pErr } = await supabase()
        .from('payment_transactions')
        .select('amount, method, paid_at, notes, tenants(name, slug)')
        .order('paid_at', { ascending: false });
      if (pErr) throw pErr;
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines: string[] = [];
      const section = (title: string, headers: string[], rows: unknown[][]) => {
        lines.push(esc(title));
        lines.push(headers.map(esc).join(','));
        for (const r of rows) lines.push(r.map(esc).join(','));
        lines.push('');
      };
      section(
        'الزبائن',
        ['الاسم', 'الرابط', 'نوع الموقع', 'الهاتف', 'الإيميل', 'مرحلة الاشتراك', 'حالة الموقع', 'مشروع كلودفلير', 'رابط الموقع'],
        tenants.map((t) => [
          t.name, t.slug, siteTypeLabels[t.site_type] ?? t.site_type, t.owner_phone ?? '', t.owner_email ?? '',
          stageLabels[t.stage] ?? t.stage, t.deploy_status ?? 'live', t.deploy_project ?? '', t.deploy_url ?? '',
        ]),
      );
      section(
        'الاشتراكات',
        ['الاسم', 'الرابط', 'الفئة', 'الحالة', 'بداية الفترة', 'نهاية الفترة', 'الأيام المتبقية'],
        tenants.flatMap((t) => {
          const s = subOf(t);
          return s ? [[t.name, t.slug, planLabels[s.plan] ?? s.plan, s.status, fmtDate(s.current_period_start), fmtDate(s.current_period_end), daysLeft(s.current_period_end) ?? '']] : [];
        }),
      );
      section(
        'الدفعات',
        ['التاريخ', 'الزبون', 'الرابط', 'المبلغ (د.ع)', 'الطريقة', 'ملاحظات'],
        ((pays ?? []) as unknown as { amount: number; method: string; paid_at: string; notes: string | null; tenants?: { name: string; slug: string } | null }[]).map((p) => [
          fmtDate(p.paid_at), p.tenants?.name ?? '', p.tenants?.slug ?? '', Number(p.amount), methodLabels[p.method as keyof typeof methodLabels] ?? p.method, p.notes ?? '',
        ]),
      );
      const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wahaa-export-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setMsg('نُزّل ملف التصدير الشامل بنجاح (زبائن + اشتراكات + دفعات).');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذّر التصدير الشامل.');
    } finally {
      setExporting(false);
    }
  }

  async function saveCfSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!/^[a-fA-F0-9]{32}$/.test(cfAccountId.trim())) {
      setErr('رقم حساب كلودفلير يجب أن يكون ٣٢ حرفاً — انسخه من رابط لوحة كلودفلير (dash.cloudflare.com/<الرقم>/...).');
      return;
    }
    setCfBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await callProjectApi({
        action: 'cf_save',
        account_id: cfAccountId.trim(),
        ...(cfTokenInput.trim() ? { api_token: cfTokenInput.trim() } : {}),
      });
      if (res.ok) {
        setCfTokenInput('');
        const n = res.projectsCount ?? 0;
        setMsg(`حُفظ ربط كلودفلير ونجح اختبار الاتصال — بحسابك ${n} مشروع Pages${n >= 100 ? ' أو أكثر' : ''}، وزر «إيقاف الموقع» صار جاهزاً للعمل.`);
        await load(true);
      } else {
        setErr(res.error ?? 'تعذّر حفظ ربط كلودفلير.');
      }
    } catch (err2) {
      setErr(err2 instanceof Error ? err2.message : 'تعذّر حفظ ربط كلودفلير.');
    } finally {
      setCfBusy(false);
    }
  }

  const todayArabic = new Intl.DateTimeFormat('ar-IQ-u-nu-latn', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date());

  const needsAttention = [...tenants]
    .filter((t) => t.stage !== 'active')
    .sort((a, b) => {
      const da = daysLeft(subOf(a)?.current_period_end);
      const db2 = daysLeft(subOf(b)?.current_period_end);
      if (da === null && db2 === null) return 0;
      if (da === null) return 1;
      if (db2 === null) return -1;
      return da - db2;
    });

  const total6 = monthly.reduce((s, m) => s + m.value, 0);
  const bestMonth = monthly.reduce<{ label: string; value: number } | null>((best, m) =>
    !best || m.value > best.value ? { label: m.title, value: m.value } : best, null);

  const stageDonut = useMemo(() => [
    { label: 'فعّال', value: tenants.filter((t) => t.stage === 'active').length, color: '#34d399', hint: 'اشتراكه ساري والموقع يعمل' },
    { label: 'ينتهي خلال ٧ أيام', value: tenants.filter((t) => t.stage === 'warn_7d').length, color: '#fbbf24', hint: 'باقي ٧ أيام أو أقل على الانتهاء' },
    { label: 'ينتهي خلال ٣ أيام', value: tenants.filter((t) => t.stage === 'warn_3d').length, color: '#fb923c', hint: 'باقي ٣ أيام أو أقل — عاجل' },
    { label: 'موقوف لعدم التجديد', value: tenants.filter((t) => t.stage === 'blocked').length, color: '#f87171', hint: 'انتهى اشتراكه ولم يُجدّد' },
  ], [tenants]);

  const siteBars = useMemo(() => ['restaurant', 'store', 'website', 'other'].map((k) => ({
    label: siteTypeLabels[k] ?? k,
    value: tenants.filter((t) => t.site_type === k).length,
    color: SITE_COLORS[k],
  })), [tenants]);

  const planBars = useMemo(() => (Object.entries(planLabels) as [string, string][]).map(([k, l]) => ({
    label: l,
    value: tenants.filter((t) => subOf(t)?.plan === k).length,
    color: PLAN_COLORS[k],
    hint: k,
  })), [tenants]);

  const dashQuery = dashSearch.trim().toLowerCase();
  const dashResults = !dashQuery
    ? []
    : tenants
        .filter((t) => [t.name, t.slug, t.domain ?? '', t.owner_phone ?? '', t.owner_email ?? ''].join(' ').toLowerCase().includes(dashQuery))
        .slice(0, 8);

  return (
    <>
      <PageHead
        title="لوحة القيادة"
        desc={<>صورة المنصة كاملة بنظرة وحدة: زبائنك، فلوسك، ومنو يحتاج متابعة — <span className="gold" style={{ fontWeight: 700 }}>{todayArabic}</span></>}
      >
        <button className="btn" disabled={loading} onClick={() => void load(true)} title="جلب آخر البيانات من قاعدة البيانات الآن">
          <RefreshCw size={16} className={loading ? 'rotating' : undefined} /> تحديث البيانات
        </button>
        <button className="btn" disabled={exporting} onClick={() => void exportAll()} title="تنزيل كل الزبائن والاشتراكات والدفعات كملف CSV واحد">
          <Download size={16} /> {exporting ? 'جارٍ التصدير…' : 'تصدير شامل'}
        </button>
        <Link className="btn btn-primary" href="/new"><UserPlus /> زبون جديد</Link>
      </PageHead>

      <p className="small faint" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: -8, marginBottom: 14 }}>
        <span className="live-dot" /> بيانات حية — تتحدث تلقائياً كل دقيقة
        {lastUpdated ? <>· آخر تحديث {fmtDateTime(lastUpdated.toISOString())}</> : null}
      </p>

      <section className="card dash-summary">
        <div className="dash-summary-head">ملخص اليوم</div>
        <p className="dash-summary-text">
          لديك <b>{kpis.active}</b> باشتراك فعّال من أصل <b>{kpis.total}</b> زبون،
          و<b style={{ color: kpis.warned ? 'var(--warn)' : undefined }}>{kpis.warned}</b> اشتراك يستحق التجديد خلال أيام،
          و<b style={{ color: kpis.blocked ? '#f87171' : undefined }}>{kpis.blocked}</b> موقوف لعدم التجديد،
          و<b>{tenants.filter((t) => t.deploy_status === 'stopped').length}</b> موقع متوقف للصيانة.
          مدفوعات هذا الشهر: <b className="gold">{fmtIQD(kpis.monthPayments)}</b> د.ع.
        </p>
        <div className="dash-summary-links">
          <Link className="btn btn-sm" href="/tenants">كل الزبائن</Link>
          <Link className="btn btn-sm" href="/events">سجل الأحداث</Link>
          <Link className="btn btn-sm" href="/payments">الدفعات</Link>
        </div>
      </section>

      {msg ? <p className="notice"><Check /><span>{msg}</span></p> : null}
      {err ? <p className="notice error"><CircleAlert /><span>{err}</span></p> : null}

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="search-box">
          <Search />
          <input
            type="search"
            placeholder="بحث سريع: اكتب اسم زبون أو رابط أو هاتف أو إيميل — ثم اضغط النتيجة لفتح ملفه…"
            value={dashSearch}
            onChange={(e) => setDashSearch(e.target.value)}
            aria-label="بحث سريع عن زبون"
          />
        </div>
        {dashQuery ? (
          dashResults.length > 0 ? (
            <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
              {dashResults.map((t) => (
                <Link
                  key={t.id}
                  href={`/tenants/${t.slug}`}
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 10, background: 'var(--surface2)', color: 'var(--text)', textDecoration: 'none' }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                    <Avatar name={t.name} size="sm" />
                    <span style={{ fontWeight: 800 }}>{t.name}</span>
                    <span className="small faint" dir="ltr">{t.slug}</span>
                  </span>
                  <StageBadge stage={t.stage} />
                </Link>
              ))}
            </div>
          ) : (
            <p className="small faint" style={{ margin: '10px 0 0' }}>لا زبائن مطابقين لبحثك.</p>
          )
        ) : null}
      </section>

      {loading ? <p className="muted">جارٍ تحميل بيانات المنصة…</p> : null}

      {/* ── الجارتات ── */}
      <div className="charts-grid">
        <section className="card rise">
          <div className="card-head">
            <div>
              <h2><Banknote style={{ color: 'var(--gold)' }} /> حركة الدفعات — آخر ٦ أشهر</h2>
              <p className="sub">كل عمود = مجموع مبالغ دفعات هذاك الشهر. العمود الأخير هو الشهر الحالي.</p>
            </div>
          </div>
          <BarChart
            data={monthly.map((m) => ({
              label: m.label,
              value: m.value,
              title: `${m.title}: ${fmtIQD(m.value)} (${m.count} دفعة)`,
            }))}
            formatValue={(v) => fmtCompactIQD(v)}
            emptyText="لا دفعات مسجلة بآخر ٦ أشهر — ستظهر هنا أعمدة الأشهر فور تسجيل أول دفعة من ملف أي زبون."
          />
          <p className="chart-foot">
            مجموع آخر ٦ أشهر: <b style={{ color: 'var(--green)' }}>{fmtIQD(total6)}</b>
            {bestMonth && bestMonth.value > 0 ? <> · أعلى شهر: {bestMonth.label} ({fmtIQD(bestMonth.value)})</> : null}
          </p>
        </section>

        <section className="card rise" style={{ animationDelay: '90ms' }}>
          <div className="card-head">
            <div>
              <h2><Users /> الزبائن حسب مرحلة الاشتراك</h2>
              <p className="sub">المرحلة تتحدد تلقائياً بفحص التجديد اليومي حسب الأيام الباقية على انتهاء الاشتراك.</p>
            </div>
          </div>
          <DonutChart
            data={stageDonut}
            centerTop={String(tenants.length)}
            centerBottom="زبون بالمجموع"
          />
          <p className="chart-foot">ركّز على الأحمر والبرتقالي أولاً — هذوله بالصفحة أدناه بقسم «تحتاج متابعة».</p>
        </section>

        <section className="card rise" style={{ animationDelay: '140ms' }}>
          <div className="card-head">
            <div>
              <h2><Store /> الزبائن حسب نوع الموقع</h2>
              <p className="sub">شنو نوع شغل كل زبون؟ مطعم، متجر، موقع عام…</p>
            </div>
          </div>
          <HBarChart data={siteBars} />
          <p className="chart-foot">النسبة بجانب كل عدد توضح حصة كل نوع من إجمالي زبائنك.</p>
        </section>

        <section className="card rise" style={{ animationDelay: '190ms' }}>
          <div className="card-head">
            <div>
              <h2><Wallet /> الزبائن حسب فئة الاشتراك</h2>
              <p className="sub">الفئة اللي اخترتها لكل زبون عند إضافته (أساسية / معيارية / مميزة).</p>
            </div>
          </div>
          <HBarChart data={planBars} />
          <p className="chart-foot">تغيّر الفئة لأي زبون من تبويب «تعديل البيانات» بملفه.</p>
        </section>
      </div>

      <div className="kpis">
        <KpiCard icon={Users} tone="green" value={kpis.total} label="إجمالي الزبائن" sub={`${kpis.active} منهم باشتراك فعّال الآن`} />
        <KpiCard icon={Banknote} tone="gold" value={kpis.monthPayments} format={(n) => fmtIQD(Math.round(n))} label="مدفوعات هذا الشهر" sub="دينار عراقي" />
        <KpiCard icon={TriangleAlert} tone="red" value={kpis.warned + kpis.blocked} label="يحتاجون متابعة" hint={`${kpis.warned} يستحق التجديد · ${kpis.blocked} موقوف`} />
        <KpiCard icon={ShieldCheck} tone="sky" value={kpis.active} label="اشتراكات فعّالة" sub="سارية ومواقعهم تعمل بشكل طبيعي" />
      </div>

      <div className="grid-main-side">
        <div>
          <section className="card">
            <div className="card-head">
              <div>
                <h2><TriangleAlert style={{ color: 'var(--gold)' }} /> تحتاج متابعة</h2>
                <p className="sub">زبائن يستحقون التجديد أو موقوفون — مرتّبين من الأقرب إلى الانتهاء. اضغط اسم الزبون لتسجيل دفعته.</p>
              </div>
              {needsAttention.length > 0 ? <span className="badge b-blocked">{needsAttention.length}</span> : null}
            </div>
            {needsAttention.length === 0 ? (
              <EmptyState
                icon={ShieldCheck}
                title="كل الزبائن بحالة جيدة"
                hint="لا تنبيهات ولا اشتراكات منتهية الآن."
              />
            ) : (
              needsAttention.map((t) => {
                const sub = subOf(t);
                return (
                  <div className="attn-row" key={t.id}>
                    <Avatar name={t.name} size="sm" />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <Link href={`/tenants/${t.slug}`} style={{ fontWeight: 800, color: 'var(--text)' }}>{t.name}</Link>
                      <div className="small faint">
                        <span dir="ltr">{t.slug}</span>
                        {sub ? <> · ينتهي {fmtDate(sub.current_period_end)}</> : null}
                      </div>
                    </div>
                    <StageBadge stage={t.stage} />
                    <DaysPill iso={sub?.current_period_end} />
                  </div>
                );
              })
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h2><Users /> كل الزبائن</h2>
                <p className="sub">اضغط اسم الزبون لفتح ملفه الكامل (بياناته، دفعاته، وبنية موقعه).</p>
              </div>
              <Link href="/tenants" className="small" style={{ fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                إدارة الزبائن <ChevronLeft size={15} />
              </Link>
            </div>
            {tenants.length === 0 ? (
              <EmptyState icon={Users} title="لا زبائن بعد" hint="أضف أول زبون من زر «زبون جديد» — يستغرق أقل من دقيقة.">
                <Link className="btn btn-primary" href="/new"><UserPlus /> إضافة أول زبون</Link>
              </EmptyState>
            ) : (
              tenants.map((t) => {
                const sub = subOf(t);
                return (
                  <div className="mini-row" key={t.id}>
                    <Avatar name={t.name} size="sm" />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <Link href={`/tenants/${t.slug}`} style={{ fontWeight: 800, color: 'var(--text)' }}>{t.name}</Link>
                      <span className="small faint" dir="ltr"> ({t.slug})</span>
                      <div className="small faint">
                        {sub ? planLabels[sub.plan] : 'بدون اشتراك'}
                        {t.domain ? <> · <span dir="ltr">{t.domain}</span></> : null}
                      </div>
                    </div>
                    <StageBadge stage={t.stage} />
                    <DaysPill iso={sub?.current_period_end} />
                  </div>
                );
              })
            )}
          </section>
        </div>

        <div>
          <section className="card" id="automation">
            <div className="card-head">
              <div>
                <h2><Zap /> أتمتة المنصة</h2>
                <p className="sub">فحص التجديد اليومي والإيقاف التلقائي — بلا ما تنسى زبون</p>
              </div>
            </div>

            <div className="auto-row">
              <span className="auto-ic"><RefreshCw /></span>
              <div className="auto-body">
                <b>فحص التجديد اليومي</b>
                <p>
                  تفحص كل اشتراك حسب تاريخ انتهائه: تنبيه عند باقي ٧ أيام، تنبيه قوي عند باقي ٣،
                  وإيقاف تلقائي للاشتراك عند الانتهاء. المجدولة تشتغل وحدها يومياً ٣ الفجر بتوقيت بغداد — ويمكنك تشغيلها يدوياً في أي وقت.
                </p>
                <div className="row flush" style={{ marginTop: 9 }}>
                  <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void runCycle()}>
                    {busy ? <><span className="spin" /> جارٍ التشغيل…</> : <><Play /> تشغيل الفحص الآن</>}
                  </button>
                </div>
              </div>
            </div>

            <div className="auto-row">
              <span className="auto-ic"><Zap /></span>
              <div className="auto-body">
                <b>الإيقاف التلقائي عند انتهاء الاشتراك</b>
                <p>
                  إذا انتهى اشتراك زبون وما جدّد، يتوقف موقعه المنشور على كلودفلير تلقائياً بعد فترة السماح،
                  وتُوقف معاه قاعدة بيانات المشاريع المعزولة. الفحص يشتغل يومياً ٣ الفجر بتوقيت بغداد.
                </p>
                <div className="row flush" style={{ marginTop: 9, alignItems: 'center' }}>
                  <label className="small muted" htmlFor="auto-grace">فترة السماح (أيام بعد الانتهاء)</label>
                  <input
                    id="auto-grace" type="number" min={0} max={60} step={1} value={autoGrace}
                    onChange={(e) => setAutoGrace(e.target.value)}
                    style={{ width: 84 }} dir="ltr"
                  />
                  <button className="btn btn-sm" disabled={autoBusy} onClick={() => void saveGrace()}>حفظ</button>
                  <button className="btn btn-sm" disabled={autoBusy} onClick={() => void runAutoPauseNow()}>
                    {autoBusy ? <><span className="spin" /> جارٍ الفحص…</> : <><Zap size={15} /> فحص الإيقاف الآن</>}
                  </button>
                </div>
              </div>
              <label className="switch" title="تبديل الإيقاف التلقائي">
                <input type="checkbox" checked={autoPause} onChange={(e) => void toggleAutoPause(e.target.checked)} />
                <span className="slider" />
              </label>
            </div>

            <div className="auto-row">
              <span className="auto-ic"><KeyRound /></span>
              <div className="auto-body">
                <b>ربط كلودفلير (لإيقاف الموقع)</b>
                <p style={{ marginBottom: 8 }}>
                  عبّي هذني الحقلين مرة وحدة من هنا — بعدها كل زر إيقاف الموقع بالهب يشتغل مباشرة،
                  وتختار مشروع الزبون من قائمة حقيقية بدل الكتابة اليدوية.
                </p>
                <p className={`status-line ${cfReady ? 'ok' : 'bad'}`} style={{ marginBottom: 10 }}>
                  <span className="dot" />
                  {cfReady === null ? 'ربط كلودفلير: جارٍ الفحص…' : cfReady ? 'ربط كلودفلير: جاهز — إيقاف الموقع يعمل' : 'ربط كلودفلير: غير مكتمل — أكمل الحقلين بالأسفل'}
                </p>
                <form onSubmit={saveCfSettings} style={{ display: 'grid', gap: 10 }}>
                  <label className="field">
                    <span className="lbl">رقم حساب كلودفلير (Account ID)</span>
                    <input
                      dir="ltr"
                      value={cfAccountId}
                      onChange={(e) => setCfAccountId(e.target.value)}
                      placeholder="65f3c9602e9dfee7e3b7c8165e6aa36a"
                      autoComplete="off"
                    />
                    <span className="hint">انسخه من رابط لوحة كلودفلير: dash.cloudflare.com/&lt;الرقم&gt;/ ← ٣٢ حرفاً.</span>
                  </label>
                  <label className="field">
                    <span className="lbl">توكن كلودفلير (Cloudflare Pages · Edit)</span>
                    <input
                      dir="ltr"
                      type="password"
                      value={cfTokenInput}
                      onChange={(e) => setCfTokenInput(e.target.value)}
                      placeholder={cfTokenSaved ? 'محفوظ — اكتب توكن جديداً للاستبدال فقط' : 'الصق التوكن هنا'}
                      autoComplete="off"
                    />
                    <span className="hint">يُحفظ بسيرفر الهب بجدول الإعدادات (مدير فقط) وما يطلع بالمتصفح أبداً. اتركه فارغاً للإبقاء على المحفوظ الحالي.</span>
                  </label>
                  <div className="row flush">
                    <button className="btn btn-primary btn-sm" disabled={cfBusy} type="submit">
                      {cfBusy ? <><span className="spin" /> جارٍ الحفظ والاختبار…</> : <><KeyRound size={15} /> حفظ واختبار الربط</>}
                    </button>
                  </div>
                </form>
              </div>
            </div>

            <InfoNote title="كيف يعمل إيقاف الزبون الممتنع عن الدفع؟" tone="gold">
              الإيقاف الأساسي من <b>كلودفلير</b>: يوقف الموقع فعلياً عن الزوار (تظهر صفحة «تم الإيقاف لأغراض الصيانة»)
              وتبقى قاعدة بيانات الزبون سليمة بالكامل — حتى لما يدفع، يرجع الموقع بنفس اللحظة.
              إيقاف قاعدة البيانات الفيزيائي من سوبابيس خيار إضافي ثانوي للمشاريع المعزولة فقط.
            </InfoNote>

            <div className="auto-row">
              <span className="auto-ic" style={{ color: 'var(--red)' }}><Pause /></span>
              <div className="auto-body">
                <b>إيقاف فوري لقواعد بيانات المشاريع الموقوفة</b>
                <p>
                  يوقف <b>قاعدة بيانات</b> مشاريع الزبائن الموقوفين المعزولين دفعة وحدة.
                  أما إيقاف <b>موقع</b> زبون واحد دون مساس بقاعدة بياناته، فمن زر «إيقاف الموقع» داخل ملف الزبون نفسه.
                </p>
                <div className="row flush" style={{ marginTop: 9 }}>
                  <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => void pauseNow()}>
                    <Pause /> أوقف قواعد بيانات الموقوفين الآن
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h2><Activity /> النشاط الأخير</h2>
                <p className="sub">آخر ما حدث بالمنصة — إنشاءات، دفعات، إيقافات</p>
              </div>
              <Link href="/events" className="small" style={{ fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                كل الأحداث <ChevronLeft size={15} />
              </Link>
            </div>
            {events.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>لا أحداث بعد — ستظهر هنا الإنشاءات والدفعات والإيقافات.</p>
            ) : (
              <div className="timeline">
                {events.map((ev) => <TimelineItem key={ev.id} ev={ev} />)}
              </div>
            )}
            <p className="small faint" style={{ marginTop: 12, marginBottom: 0 }}>
              آخر جلب للبيانات: {lastUpdated ? fmtDateTime(lastUpdated.toISOString()) : '—'}
            </p>
          </section>
        </div>
      </div>
    </>
  );
}
