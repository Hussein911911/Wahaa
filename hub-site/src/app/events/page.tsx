'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, Bell, CircleAlert, CalendarClock, Download, Shapes, RefreshCw, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { LAST_SEEN_KEY } from '@/components/Shell';
import { countByLastDays, fmtDateTime } from '@/lib/format';
import { eventMeta, BarChart, EmptyState, InfoNote, KpiCard, PageHead, TimelineItem } from '@/components/ui';
import type { CentralEvent } from '@/lib/types';

export default function EventsPage() {
  const [events, setEvents] = useState<CentralEvent[]>([]);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [tenantFilter, setTenantFilter] = useState('all');
  const [period, setPeriod] = useState('all');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const { data, error } = await supabase()
      .from('central_events')
      .select('*, tenants(name, slug)')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) setErr(error.message);
    setEvents((data ?? []) as unknown as CentralEvent[]);
    setLastUpdated(new Date());
    setLoading(false);
  }, []);

  useEffect(() => {
    // فتح صفحة الأحداث يصفّر الإشعارات (جرس الشريط العلوي)
    localStorage.setItem(LAST_SEEN_KEY, new Date().toISOString());
    void load();
    const t = setInterval(() => void load(true), 60_000);
    return () => clearInterval(t);
  }, [load]);

  const types = useMemo(() => Array.from(new Set(events.map((e) => e.type))), [events]);
  const tenantOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of events) if (e.tenants) m.set(e.tenants.slug, e.tenants.name);
    return Array.from(m.entries()).map(([slug, name]) => ({ slug, name }));
  }, [events]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (type !== 'all' && ev.type !== type) return false;
      if (tenantFilter !== 'all' && ev.tenants?.slug !== tenantFilter) return false;
      if (period !== 'all') {
        const t = new Date(ev.created_at).getTime();
        const now = new Date();
        let from = 0;
        if (period === 'today') from = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        else if (period === '7d') from = Date.now() - 7 * 86_400_000;
        else if (period === '30d') from = Date.now() - 30 * 86_400_000;
        if (!(t >= from)) return false;
      }
      if (!q) return true;
      return `${ev.message} ${ev.tenants?.name ?? ''} ${ev.tenants?.slug ?? ''}`.toLowerCase().includes(q);
    });
  }, [events, search, type, tenantFilter, period]);

  function exportCsv() {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [
      ['التاريخ', 'النوع', 'الزبون', 'الرسالة', 'التفاصيل'].map(esc).join(','),
      ...filtered.map((ev) =>
        [
          fmtDateTime(ev.created_at),
          eventMeta(ev.type).label,
          ev.tenants ? `${ev.tenants.name} (${ev.tenants.slug})` : 'النظام',
          ev.message,
          JSON.stringify(ev.details ?? {}),
        ].map((c) => esc(String(c))).join(','),
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wahaa-events-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const last7 = useMemo(() => countByLastDays(events, 7), [events]);
  const todayKey = useMemo(() => {
    const n = new Date();
    return `${n.getFullYear()}-${n.getMonth()}-${n.getDate()}`;
  }, []);
  const todayCount = last7.find((b) => b.key === todayKey)?.value ?? 0;

  return (
    <>
      <PageHead
        title="سجل الأحداث"
        desc="سجل زمني لكل ما يحدث بالمنصة — من إنشاء زبون ودفع وتجديد، إلى إيقاف اشتراك وإيقاف موقع وفحص إيقاف تلقائي. كل عملية تُسجَّل هنا تلقائياً مع تفاصيلها الكاملة حتى لا تضيع أي متابعة."
      >
        <button className="btn" disabled={loading} onClick={() => void load(true)} title="جلب آخر الأحداث الآن">
          <RefreshCw size={16} className={loading ? 'rotating' : undefined} /> تحديث
        </button>
        <button className="btn" disabled={filtered.length === 0} onClick={exportCsv} title="تنزيل القائمة المعروضة حالياً كملف CSV">
          <Download size={16} /> تصدير CSV
        </button>
      </PageHead>

      <p className="small faint" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: -8, marginBottom: 14 }}>
        <span className="live-dot" /> بيانات حية — تتحدث تلقائياً كل دقيقة
        {lastUpdated ? <>· آخر تحديث {fmtDateTime(lastUpdated.toISOString())}</> : null}
      </p>

      {err ? <p className="notice error"><CircleAlert /><span>{err}</span></p> : null}

      <div className="kpis">
        <KpiCard icon={Activity} tone="green" value={events.length} label="إجمالي الأحداث المسجلة" sub="بآخر ٢٠٠ حدث معروض هنا" />
        <KpiCard icon={CalendarClock} tone="gold" value={todayCount} label="أحداث اليوم" sub="كل ما سجلته المنصة اليوم" />
        <KpiCard icon={Shapes} tone="sky" value={types.length} label="أنواع مختلفة" sub="إنشاءات، دفعات، تجديدات، إيقافات…" />
      </div>

      <section className="card rise">
        <div className="card-head">
          <div>
            <h2><Activity /> حركة الأحداث — آخر ٧ أيام</h2>
            <p className="sub">كل عمود = عدد الأحداث المسجلة في ذلك اليوم. يساعدك على معرفة أيام النشاط بالمنصة.</p>
          </div>
        </div>
        <BarChart
          data={last7.map((b) => ({ label: b.label, value: b.value, title: `${b.title}: ${b.value} حدث` }))}
          formatValue={(v) => String(Math.round(v))}
          emptyText="لا أحداث بآخر ٧ أيام — ستظهر هنا فور حدوث أول عملية."
        />
      </section>

      <InfoNote tone="gold">
        <Bell size={14} style={{ color: 'var(--gold)', verticalAlign: -2, marginInlineEnd: 5 }} />
        فتح هذه الصفحة يُصفّر عداد الإشعارات بالجرس — الأحداث الجديدة بعدها ستظهر بالعدّاد مجدداً.
      </InfoNote>

      <div className="filters-bar">
        <div className="search-box">
          <Search />
          <input
            type="search"
            placeholder="ابحث بنص الحدث أو اسم الزبون…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="بحث الأحداث"
          />
        </div>
        <select
          value={tenantFilter}
          onChange={(e) => setTenantFilter(e.target.value)}
          aria-label="فلترة حسب الزبون"
          style={{ maxWidth: 240 }}
        >
          <option value="all">كل الزبائن وأحداث النظام</option>
          {tenantOptions.map((t) => (
            <option key={t.slug} value={t.slug}>{t.name}</option>
          ))}
        </select>
        <select
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          aria-label="فلترة بالفترة الزمنية"
        >
          <option value="all">كل الفترة</option>
          <option value="today">اليوم</option>
          <option value="7d">آخر ٧ أيام</option>
          <option value="30d">آخر ٣٠ يوم</option>
        </select>
      </div>

      <div className="chips" style={{ marginBottom: 18 }} role="tablist" aria-label="فلترة بنوع الحدث">
        <button type="button" className={`chip${type === 'all' ? ' active' : ''}`} onClick={() => setType('all')}>
          كل الأنواع <span className="cnt">{events.length}</span>
        </button>
        {types.map((t) => (
          <button key={t} type="button" className={`chip${type === t ? ' active' : ''}`} onClick={() => setType(t)}>
            {eventMeta(t).label} <span className="cnt">{events.filter((e) => e.type === t).length}</span>
          </button>
        ))}
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>القائمة الزمنية</h2>
            <p className="sub">الأحدث بالأعلى — اضغط اسم الزبون للانتقال لملفه مباشرة.</p>
          </div>
        </div>
        {loading ? (
          <p className="muted">جارٍ تحميل الأحداث…</p>
        ) : filtered.length === 0 ? (
          <EmptyState icon={Activity} title="لا أحداث مطابقة" hint="جرّب تغيير البحث أو نوع الحدث." />
        ) : (
          <div className="timeline">
            {filtered.map((ev) => <TimelineItem key={ev.id} ev={ev} />)}
          </div>
        )}
      </section>
    </>
  );
}
