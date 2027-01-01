'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { callProjectApi } from '@/lib/actions';
import { fmtDateTime, fmtIQD, monthStartISO } from '@/lib/format';
import { stageLabels, subOf, type CentralEvent, type Tenant } from '@/lib/types';

interface Kpis {
  total: number;
  active: number;
  warned: number;
  blocked: number;
  monthPayments: number;
}

export default function DashboardPage() {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [events, setEvents] = useState<CentralEvent[]>([]);
  const [kpis, setKpis] = useState<Kpis>({ total: 0, active: 0, warned: 0, blocked: 0, monthPayments: 0 });
  const [autoPause, setAutoPause] = useState(false);
  const [tokenReady, setTokenReady] = useState<boolean | null>(null);
  const [cfReady, setCfReady] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const db = supabase();
    const [tRes, eRes, pRes, sRes, tokRes] = await Promise.all([
      db.from('tenants').select('*, subscriptions(*)').order('created_at', { ascending: false }),
      db.from('central_events').select('*, tenants(name, slug)').order('created_at', { ascending: false }).limit(10),
      db.from('payment_transactions').select('amount').gte('paid_at', monthStartISO()),
      db.from('platform_settings').select('value').eq('key', 'auto_pause').maybeSingle(),
      fetch('/api/project').then((r) => r.json()).catch(() => null),
    ]);
    const list = (tRes.data ?? []) as unknown as Tenant[];
    setTenants(list);
    setEvents((eRes.data ?? []) as unknown as CentralEvent[]);
    const monthTotal = ((pRes.data ?? []) as { amount: number }[]).reduce((sum, p) => sum + Number(p.amount), 0);
    setKpis({
      total: list.length,
      active: list.filter((t) => t.stage === 'active').length,
      warned: list.filter((t) => t.stage === 'warn_7d' || t.stage === 'warn_3d').length,
      blocked: list.filter((t) => t.stage === 'blocked').length,
      monthPayments: monthTotal,
    });
    const v = sRes.data?.value;
    setAutoPause(v === true || v === 'true');
    setTokenReady(Boolean(tokRes?.ready));
    setCfReady(Boolean(tokRes?.cloudflareReady));
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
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
      setMsg(next ? 'فُعّل الإيقاف التلقائي: بعد كل دورة فوترة سيُوقف المشاريع المسدودة المعزولة.' : 'أُوقف الإيقاف التلقائي.');
    }
  }

  async function pauseBlockedNow(): Promise<string> {
    const res = await callProjectApi({ action: 'pause_blocked' });
    if (res.ok) return `تم إيقاف ${res.count ?? res.paused?.length ?? 0} مشروع.`;
    return res.error ?? 'تعذّر إيقاف المشاريع.';
  }

  async function runCycle() {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const { data, error } = await supabase().rpc('run_billing_cycle');
      if (error) throw error;
      const s = (data ?? {}) as Record<string, number>;
      let text = `اكتملت دورة الفوترة — مُعالجون: ${s.processed ?? 0}، تحذير أول: ${s.warn_7d ?? 0}، تحذير 3 أيام: ${s.warn_3d ?? 0}، سدّ: ${s.blocked ?? 0}.`;
      if (autoPause) {
        text += ` الإيقاف التلقائي مفعّل: ${await pauseBlockedNow()}`;
      }
      setMsg(text);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'فشلت دورة الفوترة');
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

  return (
    <>
      <h1>لوحة القيادة</h1>
      <p className="muted">منصة واحة — الكونسول المركزي لكل مواقع الزبائن</p>

      {msg ? <p className="notice">{msg}</p> : null}
      {err ? <p className="notice error">{err}</p> : null}
      {loading ? <p className="muted">جارٍ التحميل…</p> : null}

      <div className="kpis">
        <div className="kpi"><div className="label">إجمالي الزبائن</div><div className="value">{kpis.total}</div></div>
        <div className="kpi"><div className="label">نشطون</div><div className="value">{kpis.active}</div></div>
        <div className="kpi"><div className="label">في مرحلة تحذير</div><div className="value">{kpis.warned}</div></div>
        <div className="kpi"><div className="label">مسدودون</div><div className="value">{kpis.blocked}</div></div>
        <div className="kpi"><div className="label">مدفوعات الشهر (دينار)</div><div className="value money">{fmtIQD(kpis.monthPayments)}</div></div>
      </div>

      <div className="grid2">
        <section className="card">
          <h2>أتمتة المنصة</h2>
          <div className="row between">
            <span>الإيقاف التلقائي للمشاريع المسدودة بعد دورة الفوترة</span>
            <label className="switch" title="تبديل الإيقاف التلقائي">
              <input type="checkbox" checked={autoPause} onChange={(e) => void toggleAutoPause(e.target.checked)} />
              <span className="slider" />
            </label>
          </div>
          <p className="muted small">
            مؤشر جاهزية توكن Supabase (إيقاف الداتابيس):{' '}
            {tokenReady === null ? 'جارٍ الفحص…' : tokenReady ? <b style={{ color: 'var(--accent)' }}>● جاهز</b> : <b style={{ color: 'var(--warn)' }}>● غير مضبوط — سيظهر تعذّراً بأمان</b>}
            <br />
            مؤشر جاهزية توكن Cloudflare (إيقاف الواجهة):{' '}
            {cfReady === null ? 'جارٍ الفحص…' : cfReady ? <b style={{ color: 'var(--accent)' }}>● جاهز</b> : <b style={{ color: 'var(--warn)' }}>● غير مضبوط — زر إيقاف الواجهة سيظهر تعذّراً بأمان</b>}
          </p>
          <div className="row">
            <button className="btn primary" disabled={busy} onClick={() => void runCycle()}>
              تشغيل دورة الفوترة
            </button>
            <button className="btn danger" disabled={busy} onClick={() => void pauseNow()}>
              أوقف الموقوفين الآن
            </button>
          </div>
          <p className="muted small">الدورة اليومية المجدولة (cron 3 صباحاً) تشغّل نفس الدالة؛ وإن كان الإيقاف التلقائي مفعّلاً يُستدعى الإيقاف بعده من اللوحة/دالة auto-pause.</p>
        </section>

        <section className="card">
          <div className="row between">
            <h2>النشاط الأخير</h2>
            <Link href="/events">كل الأحداث ←</Link>
          </div>
          {events.length === 0 ? (
            <p className="muted">لا أحداث بعد.</p>
          ) : (
            <ul className="events-list">
              {events.map((ev) => (
                <li key={ev.id}>
                  <div>{ev.message}</div>
                  <div className="muted small">
                    <span dir="ltr">{ev.type}</span> · {fmtDateTime(ev.created_at)}
                    {ev.tenants ? <> · <Link href={`/tenants/${ev.tenants.slug}`}>{ev.tenants.name}</Link></> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card">
        <div className="row between">
          <h2>الزبائن</h2>
          <Link href="/tenants">إدارة كل الزبائن ←</Link>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>الزبون</th><th>الهاتف</th><th>المرحلة</th><th>الفئة</th><th>ينتهي</th></tr>
            </thead>
            <tbody>
              {tenants.map((t) => {
                const sub = subOf(t);
                return (
                  <tr key={t.id}>
                    <td><Link href={`/tenants/${t.slug}`}>{t.name}</Link> <span className="muted small" dir="ltr">({t.slug})</span></td>
                    <td dir="ltr">{t.owner_phone ?? '—'}</td>
                    <td><span className={`badge ${t.stage}`}>{stageLabels[t.stage] ?? t.stage}</span></td>
                    <td>{sub?.plan ?? '—'}</td>
                    <td>{sub ? fmtDateTime(sub.current_period_end) : '—'}</td>
                  </tr>
                );
              })}
              {tenants.length === 0 ? (
                <tr><td colSpan={5} className="muted">لا زبائن بعد — <Link href="/new">أضف أول زبون</Link></td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
