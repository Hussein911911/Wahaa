'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity, Banknote, Check, ChevronLeft, CircleAlert, KeyRound, Pause,
  Play, RefreshCw, ShieldCheck, TriangleAlert, UserPlus, Users, Zap,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { callProjectApi } from '@/lib/actions';
import { daysLeft, fmtDate, fmtDateTime, fmtIQD, monthStartISO } from '@/lib/format';
import { planLabels, subOf, type CentralEvent, type Tenant } from '@/lib/types';
import { Avatar, DaysPill, EmptyState, PageHead, StageBadge, TimelineItem } from '@/components/ui';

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
      setMsg(next ? 'فُعّل الإيقاف التلقائي: بعد كل دورة فوترة سيُوقف داتابيس المشاريع المسدودة المعزولة.' : 'أُوقف الإيقاف التلقائي.');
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

  return (
    <>
      <PageHead
        title="لوحة القيادة"
        desc={<>نظرة شاملة على زبائن واحة واشتراكاتهم — <span className="gold" style={{ fontWeight: 700 }}>{todayArabic}</span></>}
      >
        <Link className="btn btn-primary" href="/new"><UserPlus /> زبون جديد</Link>
      </PageHead>

      {msg ? <p className="notice"><Check /><span>{msg}</span></p> : null}
      {err ? <p className="notice error"><CircleAlert /><span>{err}</span></p> : null}
      {loading ? <p className="muted">جارٍ تحميل بيانات المنصة…</p> : null}

      <div className="kpis">
        <div className="kpi-card">
          <span className="kpi-ic green"><Users /></span>
          <div>
            <div className="kpi-num">{kpis.total}</div>
            <div className="kpi-label">إجمالي الزبائن</div>
            <div className="kpi-sub">{kpis.active} منهم نشطون الآن</div>
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-ic gold"><Banknote /></span>
          <div>
            <div className="kpi-num" style={{ fontSize: 20 }}>{fmtIQD(kpis.monthPayments)}</div>
            <div className="kpi-label">مدفوعات هذا الشهر</div>
            <div className="kpi-sub">دينار عراقي</div>
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-ic red"><TriangleAlert /></span>
          <div>
            <div className="kpi-num">{kpis.warned + kpis.blocked}</div>
            <div className="kpi-label">يحتاجون متابعة</div>
            <div className="kpi-sub">{kpis.warned} تحذير · {kpis.blocked} مسدود</div>
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-ic sky"><ShieldCheck /></span>
          <div>
            <div className="kpi-num">{kpis.active}</div>
            <div className="kpi-label">اشتراكات نشطة</div>
            <div className="kpi-sub">مواقعهم تعمل بشكل طبيعي</div>
          </div>
        </div>
      </div>

      <div className="grid-main-side">
        <div>
          <section className="card">
            <div className="card-head">
              <div>
                <h2><TriangleAlert style={{ color: 'var(--gold)' }} /> تحتاج متابعة</h2>
                <p className="sub">زبائن في مرحلة تحذير أو مسدودون — رتّبتهم من الأقرب للانتهاء</p>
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
                <p className="sub">اضغط اسم الزبون لفتح ملفه الكامل</p>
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
                <p className="sub">دورة الفوترة والإيقاف التلقائي — بلا ما تنسى زبون</p>
              </div>
            </div>

            <div className="auto-row">
              <span className="auto-ic"><RefreshCw /></span>
              <div className="auto-body">
                <b>دورة الفوترة اليومية</b>
                <p>
                  تفحص كل اشتراك حسب تاريخ انتهائه: تنبيه عند باقي ٧ أيام، تنبيه قوي عند باقي ٣،
                  وسدّ تلقائي عند الانتهاء. المجدولة تشتغل وحدها ٣ الفجر — وتكدر تشغّلها يدوياً بأي وقت.
                </p>
                <div className="row flush" style={{ marginTop: 9 }}>
                  <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void runCycle()}>
                    {busy ? <><span className="spin" /> جارٍ التشغيل…</> : <><Play /> تشغيل الدورة الآن</>}
                  </button>
                </div>
              </div>
            </div>

            <div className="auto-row">
              <span className="auto-ic"><Zap /></span>
              <div className="auto-body">
                <b>الإيقاف التلقائي للداتابيس</b>
                <p>بعد كل دورة فوترة، يُوقف تلقائياً داتابيسَ المشاريع المعزولة للزبائن المسدودين.</p>
              </div>
              <label className="switch" title="تبديل الإيقاف التلقائي">
                <input type="checkbox" checked={autoPause} onChange={(e) => void toggleAutoPause(e.target.checked)} />
                <span className="slider" />
              </label>
            </div>

            <div className="auto-row">
              <span className="auto-ic"><KeyRound /></span>
              <div className="auto-body">
                <b>جاهزية مفاتيح الربط</b>
                <p style={{ marginBottom: 7 }}>المفاتيح محفوظة بسيرفر الهب فقط — ما تطلع بالمتصفح أبداً.</p>
                <p className={`status-line ${tokenReady ? 'ok' : 'bad'}`} style={{ marginBottom: 5 }}>
                  <span className="dot" />
                  {tokenReady === null ? 'توكن Supabase (إيقاف الداتابيس): جارٍ الفحص…' : tokenReady ? 'توكن Supabase (إيقاف الداتابيس): جاهز' : 'توكن Supabase (إيقاف الداتابيس): غير مضبوط — زر إيقاف الداتابيس سيرد بتعذّر آمن'}
                </p>
                <p className={`status-line ${cfReady ? 'ok' : 'bad'}`}>
                  <span className="dot" />
                  {cfReady === null ? 'توكن Cloudflare (إيقاف الواجهة): جارٍ الفحص…' : cfReady ? 'توكن Cloudflare (إيقاف الواجهة): جاهز' : 'توكن Cloudflare (إيقاف الواجهة): غير مضبوط — زر إيقاف الواجهة سيرد بتعذّر آمن'}
                </p>
              </div>
            </div>

            <div className="auto-row">
              <span className="auto-ic" style={{ color: 'var(--red)' }}><Pause /></span>
              <div className="auto-body">
                <b>إيقاف فوري للمشاريع المسدودة</b>
                <p>
                  يوقف <b>داتابيس</b> مشاريع الزبائن المسدودين المعزولين دفعة وحدة.
                  أما إيقاف <b>واجهة</b> زبون واحد بدون لمس داتابيزه، فمن زر «إيقاف الواجهة» داخل ملف الزبون نفسه.
                </p>
                <div className="row flush" style={{ marginTop: 9 }}>
                  <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => void pauseNow()}>
                    <Pause /> أوقف مشاريع المسدودين الآن
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h2><Activity /> النشاط الأخير</h2>
                <p className="sub">آخر ما حدث بالمنصة</p>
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
              آخر تحديث للنشاط: {fmtDateTime(new Date().toISOString())}
            </p>
          </section>
        </div>
      </div>
    </>
  );
}
