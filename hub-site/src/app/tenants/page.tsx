'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { setTenantBlocked } from '@/lib/actions';
import { daysLeft, fmtDate } from '@/lib/format';
import { planLabels, siteTypeLabels, stageLabels, subOf, type Stage, type Tenant } from '@/lib/types';

export default function TenantsPage() {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState<string>('all');
  const [plan, setPlan] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tenants.filter((t) => {
      if (stage !== 'all' && t.stage !== stage) return false;
      const sub = subOf(t);
      if (plan !== 'all' && sub?.plan !== plan) return false;
      if (!q) return true;
      const hay = [t.name, t.slug, t.domain ?? '', t.owner_phone ?? '', t.owner_email ?? '']
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [tenants, search, stage, plan]);

  async function toggleBlocked(t: Tenant) {
    setBusyId(t.id);
    setErr(null);
    try {
      await setTenantBlocked(t, t.stage !== 'blocked');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'فشل التحديث');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div className="row between">
        <div>
          <h1>الزبائن</h1>
          <p className="muted">بحث وفلترة وإدارة مراحل كل مواقع الزبائن</p>
        </div>
        <Link className="btn primary" href="/new">+ زبون جديد</Link>
      </div>

      {err ? <p className="notice error">{err}</p> : null}

      <div className="filters">
        <input
          type="search"
          placeholder="بحث: اسم / slug / دومين / هاتف…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="فلترة بالمرحلة">
          <option value="all">كل المراحل</option>
          {(Object.keys(stageLabels) as Stage[]).map((s) => (
            <option key={s} value={s}>{stageLabels[s]}</option>
          ))}
        </select>
        <select value={plan} onChange={(e) => setPlan(e.target.value)} aria-label="فلترة بالفئة">
          <option value="all">كل الفئات</option>
          {(Object.entries(planLabels) as [string, string][]).map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
      </div>

      <section className="card">
        {loading ? <p className="muted">جارٍ التحميل…</p> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الزبون</th><th>النوع</th><th>الهاتف</th><th>المرحلة</th>
                  <th>الفئة</th><th>أيام متبقية</th><th>حالة المشروع</th><th>إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t) => {
                  const sub = subOf(t);
                  const left = daysLeft(sub?.current_period_end);
                  return (
                    <tr key={t.id}>
                      <td>
                        <Link href={`/tenants/${t.slug}`}>{t.name}</Link>{' '}
                        <span className="muted small" dir="ltr">({t.slug})</span>
                        {t.domain ? <div className="muted small" dir="ltr">{t.domain}</div> : null}
                      </td>
                      <td>{siteTypeLabels[t.site_type] ?? t.site_type}</td>
                      <td dir="ltr">{t.owner_phone ?? '—'}</td>
                      <td><span className={`badge ${t.stage}`}>{stageLabels[t.stage]}</span></td>
                      <td>{sub ? planLabels[sub.plan] : '—'}</td>
                      <td>
                        {sub ? (
                          <>{fmtDate(sub.current_period_end)} <span className="muted">({left !== null && left > 0 ? `${left} يوم` : left === 0 ? 'اليوم' : 'منتهٍ'})</span></>
                        ) : '—'}
                      </td>
                      <td>
                        <span className={`badge ${t.project_status === 'paused' ? 'paused' : ''}`}>
                          {t.project_status === 'paused' ? 'موقوف فيزيائياً' : 'يعمل'}
                        </span>
                      </td>
                      <td>
                        <button
                          className={`btn small ${t.stage === 'blocked' ? '' : 'danger'}`}
                          disabled={busyId === t.id}
                          onClick={() => void toggleBlocked(t)}
                        >
                          {t.stage === 'blocked' ? 'تفعيل' : 'سدّ'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 ? (
                  <tr><td colSpan={8} className="muted">لا نتائج مطابقة.</td></tr>
                ) : null}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
