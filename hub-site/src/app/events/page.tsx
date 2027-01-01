'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { LAST_SEEN_KEY } from '@/components/Shell';
import { fmtDateTime } from '@/lib/format';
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
      <h1>سجل الأحداث</h1>
      <p className="muted">فتح هذه الصفحة يصفّر عداد إشعارات الجرس 🔔</p>
      {err ? <p className="notice error">{err}</p> : null}

      <div className="filters" style={{ gridTemplateColumns: '2fr 1fr' }}>
        <input type="search" placeholder="بحث في نص الحدث أو الزبون…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="فلترة بنوع الحدث">
          <option value="all">كل الأنواع</option>
          {types.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      </div>

      <section className="card">
        {loading ? <p className="muted">جارٍ التحميل…</p> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>الوقت</th><th>النوع</th><th>الحدث</th><th>الزبون</th></tr></thead>
              <tbody>
                {filtered.map((ev) => (
                  <tr key={ev.id}>
                    <td>{fmtDateTime(ev.created_at)}</td>
                    <td><span className="badge" dir="ltr">{ev.type}</span></td>
                    <td>{ev.message}</td>
                    <td>
                      {ev.tenants ? <Link href={`/tenants/${ev.tenants.slug}`}>{ev.tenants.name}</Link> : '—'}
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 ? <tr><td colSpan={4} className="muted">لا أحداث مطابقة.</td></tr> : null}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
