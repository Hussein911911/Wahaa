'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarClock, ChevronLeft, CircleAlert, Lock, OctagonX, Phone, Search, SearchX, ShieldCheck, TriangleAlert, Unlock, UserPlus, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { setTenantBlocked } from '@/lib/actions';
import { fmtDate } from '@/lib/format';
import { planLabels, siteTypeLabels, stageLabels, subOf, type Stage, type Tenant } from '@/lib/types';
import { Avatar, ConfirmModal, DaysPill, EmptyState, KpiCard, PageHead, PeriodBar, siteTypeIcon, StageBadge } from '@/components/ui';

const STAGES: Stage[] = ['active', 'warn_7d', 'warn_3d', 'blocked'];

export default function TenantsPage() {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState<string>('all');
  const [plan, setPlan] = useState<string>('all');
  const [siteTypeFilter, setSiteTypeFilter] = useState<string>('all');
  const [deployFilter, setDeployFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, setPending] = useState<Tenant | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase()
      .from('tenants')
      .select('*, subscriptions(*)')
      .order('created_at', { ascending: false });
    if (error) setErr(error.message);
    setTenants((data ?? []) as unknown as Tenant[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const stageCounts = useMemo(() => {
    const c: Record<string, number> = { all: tenants.length };
    for (const s of STAGES) c[s] = tenants.filter((t) => t.stage === s).length;
    return c;
  }, [tenants]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tenants.filter((t) => {
      if (stage !== 'all' && t.stage !== stage) return false;
      const sub = subOf(t);
      if (plan !== 'all' && sub?.plan !== plan) return false;
      if (siteTypeFilter !== 'all' && t.site_type !== siteTypeFilter) return false;
      if (deployFilter !== 'all' && (t.deploy_status ?? 'live') !== deployFilter) return false;
      if (!q) return true;
      const hay = [t.name, t.slug, t.domain ?? '', t.owner_phone ?? '', t.owner_email ?? '']
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [tenants, search, stage, plan, siteTypeFilter, deployFilter]);

  async function confirmToggleBlocked() {
    if (!pending) return;
    const t = pending;
    setBusyId(t.id);
    setErr(null);
    try {
      await setTenantBlocked(t, t.stage !== 'blocked');
      setPending(null);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'فشل التحديث');
      setPending(null);
    } finally {
      setBusyId(null);
    }
  }

  const pendingIsBlock = pending ? pending.stage !== 'blocked' : true;

  return (
    <>
      <PageHead title="الزبائن" desc="كل مواقع الزبائن بمكان واحد — بحث، فلترة حسب المرحلة والفئة، وفتح ملف كل زبون.">
        <Link className="btn btn-primary" href="/new"><UserPlus /> زبون جديد</Link>
      </PageHead>

      {err ? <p className="notice error"><CircleAlert /><span>{err}</span></p> : null}

      <div className="kpis">
        <KpiCard icon={Users} tone="green" value={tenants.length} label="إجمالي الزبائن" sub="بهاي القائمة كلها" />
        <KpiCard icon={ShieldCheck} tone="sky" value={stageCounts.active ?? 0} label="اشتراكات فعّالة" sub="سارية ومواقعهم تعمل" />
        <KpiCard icon={TriangleAlert} tone="gold" value={(stageCounts.warn_7d ?? 0) + (stageCounts.warn_3d ?? 0)} label="يستحقون التجديد" sub="ينتهي اشتراكهم خلال ٧ أيام أو أقل" />
        <KpiCard icon={OctagonX} tone="red" value={stageCounts.blocked ?? 0} label="موقوفون" sub="انتهى اشتراكهم ولم يجدّدوا" />
      </div>

      <p className="small faint" style={{ marginBottom: 14 }}>
        معنى المراحل: <b style={{ color: 'var(--green)' }}>فعّال</b> = اشتراكه ساري · <b style={{ color: 'var(--warn)' }}>ينتهي خلال ٧ أيام</b> = يستحق التجديد قريباً ·
        {' '}<b style={{ color: 'var(--orange)' }}>ينتهي خلال ٣ أيام</b> = التجديد عاجل · <b style={{ color: 'var(--red)' }}>موقوف لعدم التجديد</b> = انتهى ولم يُجدّد.
        الشريط الملون ببطاقة كل زبون = شگدّ مشى من فترة اشتراكه الحالية.
      </p>

      <div className="filters-bar">
        <div className="search-box">
          <Search />
          <input
            type="search"
            placeholder="ابحث بالاسم أو الرابط أو الهاتف أو الإيميل…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="بحث الزبائن"
          />
        </div>
        <select value={plan} onChange={(e) => setPlan(e.target.value)} aria-label="فلترة بالفئة">
          <option value="all">كل الفئات</option>
          {(Object.entries(planLabels) as [string, string][]).map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
        <select value={siteTypeFilter} onChange={(e) => setSiteTypeFilter(e.target.value)} aria-label="فلترة بنوع الموقع">
          <option value="all">كل أنواع المواقع</option>
          {(Object.entries(siteTypeLabels) as [string, string][]).map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
        <select value={deployFilter} onChange={(e) => setDeployFilter(e.target.value)} aria-label="فلترة بحالة الموقع">
          <option value="all">كل الواجهات</option>
          <option value="live">الموقع يعمل</option>
          <option value="stopped">الموقع متوقف</option>
        </select>
      </div>

      <div className="chips" style={{ marginBottom: 18 }} role="tablist" aria-label="فلترة بالمرحلة">
        <button type="button" className={`chip${stage === 'all' ? ' active' : ''}`} onClick={() => setStage('all')}>
          الكل <span className="cnt">{stageCounts.all}</span>
        </button>
        {STAGES.map((s) => (
          <button key={s} type="button" className={`chip${stage === s ? ' active' : ''}`} onClick={() => setStage(s)}>
            {stageLabels[s]} <span className="cnt">{stageCounts[s] ?? 0}</span>
          </button>
        ))}
      </div>

      {!loading && tenants.length > 0 ? (
        <p className="small faint" style={{ marginBottom: 14 }}>
          يعرض <b style={{ color: 'var(--text)' }}>{filtered.length}</b> من {tenants.length} زبون حسب البحث والفلاتر الحالية.
        </p>
      ) : null}

      {loading ? (
        <p className="muted">جارٍ تحميل الزبائن…</p>
      ) : tenants.length === 0 ? (
        <section className="card">
          <EmptyState icon={Users} title="لا يوجد زبائن بعد" hint="أضف أول زبون من زر «زبون جديد» — يستغرق أقل من دقيقة، وبعدها يظهر هنا مع كل أزرار إدارته.">
            <Link className="btn btn-primary" href="/new"><UserPlus /> إضافة أول زبون</Link>
          </EmptyState>
        </section>
      ) : filtered.length === 0 ? (
        <section className="card">
          <EmptyState icon={SearchX} title="لا نتائج مطابقة" hint="جرّب تغيير كلمة البحث أو إلغاء الفلاتر.">
            <button
              className="btn"
              onClick={() => { setSearch(''); setStage('all'); setPlan('all'); setSiteTypeFilter('all'); setDeployFilter('all'); }}
            >
              إلغاء كل الفلاتر
            </button>
          </EmptyState>
        </section>
      ) : (
        <div className="tenants-grid">
          {filtered.map((t) => {
            const sub = subOf(t);
            const TypeIcon = siteTypeIcon(t.site_type);
            const deployOff = t.deploy_status === 'stopped';
            const projOff = t.project_status === 'paused';
            return (
              <article className="tenant-card" key={t.id}>
                <div className="tc-head">
                  <Avatar name={t.name} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <Link href={`/tenants/${t.slug}`} className="name">{t.name}</Link>
                    <div className="tc-sub" dir="ltr" style={{ textAlign: 'start' }}>
                      {t.slug}{t.domain ? ` · ${t.domain}` : ''}
                    </div>
                  </div>
                  <StageBadge stage={t.stage} />
                </div>

                <div className="tc-meta">
                  <span className="mi"><TypeIcon /> {siteTypeLabels[t.site_type] ?? t.site_type}</span>
                  <span className="mi"><CalendarClock /> {sub ? `الفئة: ${planLabels[sub.plan]}` : 'بدون اشتراك'}</span>
                  <span className="mi"><Phone /> <span dir="ltr">{t.owner_phone ?? '—'}</span></span>
                  <span className="mi"><CalendarClock /> {sub ? `ينتهي ${fmtDate(sub.current_period_end)}` : '—'}</span>
                </div>

                {sub ? (
                  <div>
                    <div className="row between flush" style={{ marginBottom: 6 }}>
                      <span className="small faint">تقدّم فترة الاشتراك</span>
                      <DaysPill iso={sub.current_period_end} emptyText="بدون اشتراك" />
                    </div>
                    <PeriodBar start={sub.current_period_start} end={sub.current_period_end} />
                  </div>
                ) : null}

                <div className="tc-status">
                  <span className="st-dot">
                    <i style={deployOff ? { background: 'var(--red2)' } : undefined} />
                    الموقع: {deployOff ? 'متوقف' : 'يعمل'}
                  </span>
                  <span className="st-dot">
                    <i style={projOff ? { background: 'var(--red2)' } : undefined} />
                    قاعدة البيانات: {projOff ? 'متوقفة' : 'تعمل'}
                  </span>
                  {!sub ? <DaysPill iso={null} emptyText="بدون اشتراك" /> : null}
                </div>

                <div className="tc-actions">
                  <Link className="btn btn-primary btn-sm" href={`/tenants/${t.slug}`}>
                    فتح الملف <ChevronLeft size={15} />
                  </Link>
                  <button
                    className={`btn btn-sm ${t.stage === 'blocked' ? '' : 'btn-danger'}`}
                    disabled={busyId === t.id}
                    onClick={() => setPending(t)}
                    title={t.stage === 'blocked' ? 'إرجاع اشتراكه إلى «فعّال»' : 'تعليق اشتراكه بالهب (إداري فقط — لإيقاف الموقع فعلياً استخدم زر إيقاف الموقع بملفه)'}
                  >
                    {busyId === t.id ? <span className="spin" /> : t.stage === 'blocked' ? <Unlock size={15} /> : <Lock size={15} />}
                    {t.stage === 'blocked' ? 'تفعيل فوري' : 'إيقاف فوري'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={pending !== null}
        danger={pendingIsBlock}
        icon={pendingIsBlock ? Lock : Unlock}
        title={pendingIsBlock ? 'إيقاف اشتراك هذا الزبون؟' : 'إعادة تفعيل اشتراكه؟'}
        body={
          pendingIsBlock ? (
            <>
              سيُعلَّم اشتراك <b style={{ color: 'var(--text)' }}>{pending?.name}</b> كموقوف ويُسجَّل حدث بذلك.
              <br />
              ملاحظة: الإيقاف من الهب إداري فقط — لإيقاف الموقع فعلياً عن الزوار استخدم زر «إيقاف الموقع» داخل ملف الزبون.
            </>
          ) : (
            <>
              سيُفعَّل اشتراك <b style={{ color: 'var(--text)' }}>{pending?.name}</b> ويرجع إلى «فعّال» ويُسجَّل حدث بذلك.
            </>
          )
        }
        confirmLabel={pendingIsBlock ? 'نعم، أوقف الاشتراك' : 'نعم، فعّل الاشتراك'}
        busy={busyId !== null}
        onConfirm={() => void confirmToggleBlocked()}
        onCancel={() => setPending(null)}
      />
    </>
  );
}
