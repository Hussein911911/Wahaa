'use client';

import { useEffect, useMemo, useState } from 'react';
import { Activity, Bell, CircleAlert, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { LAST_SEEN_KEY } from '@/components/Shell';
import { eventMeta, EmptyState, PageHead, TimelineItem } from '@/components/ui';
import type { CentralEvent } from '@/lib/types';

export default function EventsPage() {
  const [events, setEvents] = useState<CentralEvent[]>([]);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    // فتح صفحة الأحداث يصفّر الإشعارات (جرس الشريط العلوي)
    localStorage.setItem(LAST_SEEN_KEY, new Date().toISOString());

    (async () => {
      const { data, error } = await supabase()
        .from('central_events')
        .select('*, tenants(name, slug)')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) setErr(error.message);
      setEvents((data ?? []) as unknown as CentralEvent[]);
      setLoading(false);
    })();
  }, []);

  const types = useMemo(() => Array.from(new Set(events.map((e) => e.type))), [events]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (type !== 'all' && ev.type !== type) return false;
      if (!q) return true;
      return `${ev.message} ${ev.tenants?.name ?? ''} ${ev.tenants?.slug ?? ''}`.toLowerCase().includes(q);
    });
  }, [events, search, type]);

  return (
    <>
      <PageHead
        title="سجل الأحداث"
        desc="كل ما حدث بالمنصة بالترتيب الزمني — من الإنشاءات والدفعات إلى الإيقافات."
      />
      {err ? <p className="notice error"><CircleAlert /><span>{err}</span></p> : null}

      <p className="small faint" style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 16 }}>
        <Bell size={14} style={{ color: 'var(--gold)' }} />
        فتح هذه الصفحة يُصفّر عداد الإشعارات بالجرس — الأحداث الجديدة بعدها ستظهر بالعدّاد مجدداً.
      </p>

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
