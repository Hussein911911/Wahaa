'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  Activity, Banknote, CalendarClock, Check, ChevronLeft, ChevronRight, CircleAlert, Cloud, CloudOff,
  Database, Eye, ExternalLink, FileText, Globe, Lock, Mail, MessageCircle, Pause, PencilLine, Phone,
  Play, Printer, Server, Unlock,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { callProjectApi, openProof, setTenantBlocked, type CfProjectOption } from '@/lib/actions';
import { addMonths, daysLeft, fmtCompactIQD, fmtDate, fmtIQD, revenueByMonth } from '@/lib/format';
import {
  methodLabels, planLabels, siteTypeLabels, subStatusLabels,
  type CentralEvent, type PaymentTx, type Subscription, type Tenant,
} from '@/lib/types';
import {
  AnimatedNumber, Avatar, BarChart, ConfirmModal, DeployBadge, EmptyState, HBarChart, InfoNote,
  PeriodProgress, ProjectBadge, StageBadge, TimelineItem,
} from '@/components/ui';

type Tab = 'overview' | 'payments' | 'statement' | 'infra' | 'edit' | 'events';

function Kv({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="kv2">
      {rows.map(([k, v], i) => (
        <div key={i} style={{ display: 'contents' }}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const dash = (v: string | null | undefined) => (v && v.trim() !== '' ? v : <span className="faint">—</span>);

export default function TenantDetailPage() {
  const params = useParams<{ slug: string }>();
  const slug = String(params.slug);
  const router = useRouter();

  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [sub, setSub] = useState<Subscription | null>(null);
  const [payments, setPayments] = useState<PaymentTx[]>([]);
  const [events, setEvents] = useState<CentralEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>('overview');
  const [cDeploy, setCDeploy] = useState(false);
  const [cProject, setCProject] = useState(false);
  const [cBlock, setCBlock] = useState(false);
  const [cfProjects, setCfProjects] = useState<CfProjectOption[]>([]);
  const [cfProjSearch, setCfProjSearch] = useState('');
  const [restoreAt, setRestoreAt] = useState('');
  const [restoreBusy, setRestoreBusy] = useState(false);

  // تعديل الحقول
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [editPlan, setEditPlan] = useState('standard');
  const [editPeriodEnd, setEditPeriodEnd] = useState('');
  const [editSubStatus, setEditSubStatus] = useState('active');

  // دفعة جديدة
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payNotes, setPayNotes] = useState('');
  const [payMonths, setPayMonths] = useState(1);
  const [proofFile, setProofFile] = useState<File | null>(null);

  // رقم واتساب دولي: 07xxxxxxxxx ← 9647xxxxxxxxx (أرقام فقط)
  const waDigits = (raw: string | null | undefined): string => {
    const d = (raw ?? '').replace(/\D/g, '');
    if (!d) return '';
    return d.startsWith('964') ? d : d.startsWith('0') ? `964${d.slice(1)}` : d;
  };

  async function remindCustomer() {
    if (!tenant) return;
    const end = sub ? fmtDate(sub.current_period_end) : '—';
    const text = `مرحباً ${tenant.name}،\nتذكير من منصة واحة: اشتراك موقعك ينتهي بتاريخ ${end}.\nلتجنّب إيقاف الموقع، يرجى تجديد الاشتراك قبل هذا التاريخ.\nشكراً لثقتك بنا.`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* النسخ اختياري — الرابط يحمل النص كاملاً */
    }
    const wa = waDigits(tenant.owner_phone);
    if (wa) {
      window.open(`https://wa.me/${wa}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
      setMsg('نُسخت رسالة التذكير وفُتح واتساب الزبون. أكمل الإرسال من هناك.');
    } else {
      setMsg('نُسخت رسالة التذكير. أضف رقم هاتف الزبون لفتح واتساب مباشرة (تبويب تعديل البيانات).');
    }
  }

  async function saveRestoreWindow() {
    if (!tenant || !restoreAt) return;
    setRestoreBusy(true);
    setErr(null);
    setMsg(null);
    const iso = new Date(restoreAt).toISOString();
    const { error } = await supabase().from('tenants').update({ maintenance_restore_at: iso }).eq('id', tenant.id);
    setRestoreBusy(false);
    if (error) {
      setErr('تعذّر الحفظ — طبّق هجرة 20270102_maintenance_window أولاً (بـ Supabase SQL Editor).');
      return;
    }
    setTenant((t) => (t ? { ...t, maintenance_restore_at: iso } : t));
    setMsg(`حُفظت الاستعادة المجدولة: ${fmtDate(iso)}. سيُعاد تشغيل الموقع تلقائياً عند الفحص اليومي بعد هذا الوقت (إن كان متوقفاً للصيانة).`);
  }

  async function clearRestoreWindow() {
    if (!tenant) return;
    setRestoreBusy(true);
    setErr(null);
    setMsg(null);
    const { error } = await supabase().from('tenants').update({ maintenance_restore_at: null }).eq('id', tenant.id);
    setRestoreBusy(false);
    if (error) {
      setErr('تعذّر المسح — قد لا تكون الهجرة مطبقة بعد.');
      return;
    }
    setTenant((t) => (t ? { ...t, maintenance_restore_at: null } : t));
    setRestoreAt('');
    setMsg('أُلغيت الاستعادة المجدولة لهذا الزبون.');
  }

  const load = useCallback(async () => {
    const db = supabase();
    const { data: t, error: tErr } = await db
      .from('tenants')
      .select('*')
      .eq('slug', slug)
      .maybeSingle();
    if (tErr) setErr(tErr.message);
    if (!t) {
      setLoading(false);
      return;
    }
    const tenantRow = t as Tenant;
    setTenant(tenantRow);
    setEdit({
      name: tenantRow.name ?? '',
      slug: tenantRow.slug ?? '',
      site_type: tenantRow.site_type ?? '',
      domain: tenantRow.domain ?? '',
      owner_email: tenantRow.owner_email ?? '',
      owner_phone: tenantRow.owner_phone ?? '',
      notes: tenantRow.notes ?? '',
      isolation: tenantRow.isolation ?? 'siloed',
      storage_bucket: tenantRow.storage_bucket ?? '',
      project_ref: tenantRow.project_ref ?? '',
      project_url: tenantRow.project_url ?? '',
      repo_url: tenantRow.repo_url ?? '',
      provider: tenantRow.provider ?? '',
      api_endpoint: tenantRow.api_endpoint ?? '',
      cdn_url: tenantRow.cdn_url ?? '',
      deploy_type: tenantRow.deploy_type ?? 'pages',
      deploy_project: tenantRow.deploy_project ?? '',
      deploy_url: tenantRow.deploy_url ?? '',
    });

    const [sRes, pRes, eRes] = await Promise.all([
      db.from('subscriptions').select('*').eq('tenant_id', tenantRow.id).maybeSingle(),
      db.from('payment_transactions').select('*').eq('tenant_id', tenantRow.id).order('created_at', { ascending: false }),
      db.from('central_events').select('*').eq('tenant_id', tenantRow.id).order('created_at', { ascending: false }).limit(50),
    ]);
    const subRow = (sRes.data ?? null) as Subscription | null;
    setSub(subRow);
    if (subRow) {
      setEditPlan(subRow.plan);
      setEditSubStatus(subRow.status);
      setEditPeriodEnd(subRow.current_period_end.slice(0, 10));
    }
    setPayments((pRes.data ?? []) as PaymentTx[]);
    setEvents((eRes.data ?? []) as CentralEvent[]);
    setLoading(false);
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  // جلب مشاريع Cloudflare الحقيقية لمنتقي اسم المشروع (إن كان الربط مكتملاً)
  useEffect(() => {
    callProjectApi({ action: 'cf_projects' })
      .then((res) => {
        if (res.ok && Array.isArray(res.projects)) setCfProjects(res.projects);
      })
      .catch(() => undefined);
  }, []);

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 0' }}>
        <span className="spin lg dark" style={{ display: 'inline-block' }} />
        <p className="muted" style={{ marginTop: 14 }}>جارٍ تحميل ملف الزبون…</p>
      </div>
    );
  }
  if (!tenant) {
    return (
      <>
        <h1>الزبون غير موجود</h1>
        <p className="muted">لا يوجد زبون بالرابط <span dir="ltr">{slug}</span>.</p>
        <Link className="btn" href="/tenants"><ChevronRight size={16} /> كل الزبائن</Link>
        {err ? <p className="notice error"><CircleAlert /><span>{err}</span></p> : null}
      </>
    );
  }

  const nullIfEmpty = (v: string | undefined) => (v && v.trim() !== '' ? v.trim() : null);

  async function saveAll() {
    setBusy(true);
    setErr(null);
    setMsg(null);
    const db = supabase();
    const { error: tErr } = await db
      .from('tenants')
      .update({
        name: edit.name,
        slug: edit.slug.trim(),
        site_type: edit.site_type,
        domain: nullIfEmpty(edit.domain),
        owner_email: nullIfEmpty(edit.owner_email),
        owner_phone: nullIfEmpty(edit.owner_phone),
        notes: nullIfEmpty(edit.notes),
        isolation: edit.isolation,
        storage_bucket: nullIfEmpty(edit.storage_bucket),
        project_ref: nullIfEmpty(edit.project_ref),
        project_url: nullIfEmpty(edit.project_url),
        repo_url: nullIfEmpty(edit.repo_url),
        provider: nullIfEmpty(edit.provider),
        api_endpoint: nullIfEmpty(edit.api_endpoint),
        cdn_url: nullIfEmpty(edit.cdn_url),
        deploy_type: edit.deploy_type || 'pages',
        deploy_project: nullIfEmpty(edit.deploy_project),
        deploy_url: nullIfEmpty(edit.deploy_url),
      })
      .eq('id', tenant!.id);
    if (tErr) {
      setBusy(false);
      setErr(tErr.message);
      return;
    }
    if (sub) {
      const payload: Record<string, unknown> = { plan: editPlan, status: editSubStatus };
      if (editPeriodEnd) payload.current_period_end = new Date(editPeriodEnd).toISOString();
      const { error: sErr } = await db.from('subscriptions').update(payload).eq('tenant_id', tenant!.id);
      if (sErr) {
        setBusy(false);
        setErr(sErr.message);
        return;
      }
      // مزامنة المرحلة مع حالة اشتراك محرّرة يدوياً
      const newStage = editSubStatus === 'blocked' ? 'blocked' : tenant!.stage === 'blocked' ? 'active' : tenant!.stage;
      if (newStage !== tenant!.stage) {
        await db.from('tenants').update({ stage: newStage }).eq('id', tenant!.id);
      }
    }
    await db.from('central_events').insert({
      tenant_id: tenant!.id,
      type: 'tenant_updated',
      message: `حُدّث ملف الزبون ${tenant!.name} (${tenant!.slug})`,
      details: {
        slug: edit.slug,
        plan: editPlan,
        sub_status: editSubStatus,
        period_end: editPeriodEnd || null,
        deploy_project: edit.deploy_project ?? null,
        deploy_status: tenant!.deploy_status ?? null,
      },
    });
    setBusy(false);
    setMsg('حُفظت التعديلات بنجاح.');
    if (edit.slug.trim() !== slug) router.push(`/tenants/${edit.slug.trim()}`);
    else await load();
  }

  async function toggleBlock() {
    setBusy(true);
    setErr(null);
    try {
      await setTenantBlocked(tenant!, tenant!.stage !== 'blocked');
      setMsg(tenant!.stage === 'blocked' ? 'تم إعادة تفعيل الاشتراك.' : 'تم إيقاف الاشتراك.');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'فشل');
    } finally {
      setBusy(false);
    }
  }

  async function toggleProject() {
    setBusy(true);
    setErr(null);
    setMsg(null);
    const action = tenant!.project_status === 'paused' ? 'restore' : 'pause';
    const res = await callProjectApi({ action, tenant_id: tenant!.id });
    setBusy(false);
    if (res.ok) {
      setMsg(action === 'pause' ? 'تم إيقاف قاعدة البيانات المشروع وسُجل الحدث project_paused.' : 'استُعيدت قاعدة البيانات المشروع وسُجل الحدث project_restored.');
      await load();
    } else {
      setErr(res.error ?? 'تعذّر تنفيذ العملية على المشروع.');
    }
  }

  async function toggleDeploy() {
    setBusy(true);
    setErr(null);
    setMsg(null);
    const action = tenant!.deploy_status === 'stopped' ? 'deploy_resume' : 'deploy_stop';
    const res = await callProjectApi({ action, tenant_id: tenant!.id });
    setBusy(false);
    if (res.ok) {
      setMsg(
        action === 'deploy_stop'
          ? 'أُوقف الموقع المنشور على Cloudflare وسُجّل حدث deploy_stopped.'
          : 'أُعيد تشغيل الموقع وسُجّل حدث deploy_restored.',
      );
      await load();
    } else {
      setErr(res.error ?? 'تعذّر تنفيذ العملية على الموقع المنشور.');
    }
  }

  async function recordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!tenant || !sub) {
      setErr('لا اشتراك لهذا الزبون — أنشئ/حرّر الاشتراك أولاً.');
      return;
    }
    const amount = Number(payAmount);
    if (!amount || amount <= 0) {
      setErr('أدخل مبلغاً صحيحاً بالدينار.');
      return;
    }
    setBusy(true);
    setErr(null);
    setMsg(null);
    const db = supabase();

    let proofPath: string | null = null;
    let proofName: string | null = null;
    if (proofFile) {
      proofName = proofFile.name;
      const safe = proofFile.name.replace(/[^\w.\-]+/g, '_');
      proofPath = `${tenant.slug}/${Date.now()}-${safe}`;
      const { error: upErr } = await db.storage.from('payment-proofs').upload(proofPath, proofFile, {
        contentType: proofFile.type || undefined,
        upsert: false,
      });
      if (upErr) {
        setBusy(false);
        setErr(`فشل رفع الإيصال: ${upErr.message}`);
        return;
      }
    }

    const { data: userData } = await db.auth.getUser();
    const { error: pErr } = await db.from('payment_transactions').insert({
      tenant_id: tenant.id,
      amount,
      currency: 'IQD',
      method: payMethod,
      paid_at: new Date(payDate).toISOString(),
      proof_path: proofPath,
      proof_name: proofName,
      notes: nullIfEmpty(payNotes),
      recorded_by: userData.user?.id ?? null,
    });
    if (pErr) {
      setBusy(false);
      setErr(pErr.message);
      return;
    }

    // تجديد بضغطة: من الأحدث (نهاية الفترة الحالية أو الآن) + مدة الدفعة
    const base = new Date(sub.current_period_end) > new Date() ? new Date(sub.current_period_end) : new Date();
    const newEnd = addMonths(base, payMonths);
    const { error: rErr } = await db
      .from('subscriptions')
      .update({ status: 'active', current_period_end: newEnd.toISOString() })
      .eq('tenant_id', tenant.id);
    if (rErr) {
      setBusy(false);
      setErr(rErr.message);
      return;
    }
    await db.from('tenants').update({ stage: 'active' }).eq('id', tenant.id);

    await db.from('central_events').insert([
      {
        tenant_id: tenant.id,
        type: 'payment_recorded',
        message: `سُجلت دفعة ${fmtIQD(amount)} للزبون ${tenant.name} (${tenant.slug})${proofPath ? ' مع إيصال' : ''}`,
        details: { amount, method: payMethod, proof_path: proofPath },
      },
      {
        tenant_id: tenant.id,
        type: 'renewed',
        message: `جُدّد اشتراك ${tenant.name} (${tenant.slug}) حتى ${fmtDate(newEnd.toISOString())}`,
        details: { amount, months: payMonths, new_period_end: newEnd.toISOString() },
      },
    ]);

    setBusy(false);
    setPayAmount('');
    setProofFile(null);
    setPayNotes('');
    setMsg('سُجلت الدفعة وجُدّد الاشتراك.');
    await load();
  }

  const left = daysLeft(sub?.current_period_end);
  const deployOff = tenant.deploy_status === 'stopped';
  const projOff = tenant.project_status === 'paused';
  const isBlocked = tenant.stage === 'blocked';
  const totalPaid = payments.reduce((s, p) => s + Number(p.amount), 0);
  const tenantMonthly = revenueByMonth(payments, 6);
  const tenantMethodBars = (Object.entries(methodLabels) as [string, string][]).map(([k, l]) => ({
    label: l,
    value: payments.filter((p) => p.method === k).reduce((s, p) => s + Number(p.amount), 0),
    hint: `${payments.filter((p) => p.method === k).length} دفعة`,
  }));

  const field = (label: string, key: string, hint?: string | null, extra?: Record<string, unknown>) => (
    <label className="field" key={key}>
      <span className="lbl">{label}</span>
      <input value={edit[key] ?? ''} onChange={(e) => setEdit({ ...edit, [key]: e.target.value })} {...extra} />
      {hint ? <span className="hint">{hint}</span> : null}
    </label>
  );

  const TABS: { id: Tab; label: string; Icon: typeof Server }[] = [
    { id: 'overview', label: 'نظرة عامة', Icon: Globe },
    { id: 'payments', label: 'الدفعات والتجديد', Icon: Banknote },
    { id: 'statement', label: 'كشف حساب', Icon: FileText },
    { id: 'infra', label: 'البنية والنشر', Icon: Server },
    { id: 'edit', label: 'تعديل البيانات', Icon: PencilLine },
    { id: 'events', label: 'الأحداث', Icon: Activity },
  ];

  return (
    <>
      <Link href="/tenants" className="back-link"><ChevronRight /> كل الزبائن</Link>

      {/* ── رأس ملف الزبون ── */}
      <section className="card" style={{ padding: 22 }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <Avatar name={tenant.name} size="lg" />
          <div style={{ minWidth: 0, flex: 1 }}>
            <h1 style={{ fontSize: 24, marginBottom: 2 }}>
              {tenant.name} <span className="faint small" dir="ltr">({tenant.slug})</span>
            </h1>
            <p className="muted small" style={{ marginBottom: 9 }}>
              {siteTypeLabels[tenant.site_type] ?? tenant.site_type}
              {tenant.domain ? <> · <span dir="ltr">{tenant.domain}</span></> : null}
              {' '}· أُضيف {fmtDate(tenant.created_at)}
            </p>
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
              <StageBadge stage={tenant.stage} />
              <DeployBadge status={tenant.deploy_status} />
              <ProjectBadge status={tenant.project_status} />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 15 }}>
          {tenant.owner_phone ? (
            <a className="chip-contact" href={`tel:${tenant.owner_phone}`}><Phone /> <span dir="ltr">{tenant.owner_phone}</span></a>
          ) : null}
          {tenant.owner_phone ? (
            <a className="chip-contact" href={`https://wa.me/${waDigits(tenant.owner_phone)}`} target="_blank" rel="noreferrer"><MessageCircle /> واتساب</a>
          ) : null}
          {tenant.owner_email ? (
            <a className="chip-contact" href={`mailto:${tenant.owner_email}`}><Mail /> <span dir="ltr">{tenant.owner_email}</span></a>
          ) : null}
          {tenant.domain ? (
            <a className="chip-contact" href={`https://${tenant.domain}`} target="_blank" rel="noreferrer"><Globe /> <span dir="ltr">{tenant.domain}</span></a>
          ) : null}
          {tenant.deploy_url ? (
            <a className="chip-contact" href={tenant.deploy_url} target="_blank" rel="noreferrer"><ExternalLink /> فتح الموقع المنشور</a>
          ) : null}
        </div>

        <div className="gold-line" style={{ marginTop: 18 }} />
        {sub ? (
          <PeriodProgress start={sub.current_period_start} end={sub.current_period_end} />
        ) : (
          <p className="muted small" style={{ margin: 0 }}>لا اشتراك مسجل لهذا الزبون بعد.</p>
        )}

        <div className="mini-stats">
          <div className="mini-stat">
            <div className="ms-num" style={{ color: 'var(--green)' }}>
              <AnimatedNumber value={totalPaid} format={(n) => fmtIQD(Math.round(n))} />
            </div>
            <div className="ms-lbl">مجموع ما دفعه هذا الزبون (د.ع)</div>
          </div>
          <div className="mini-stat">
            <div className="ms-num">
              <AnimatedNumber value={payments.length} />
            </div>
            <div className="ms-lbl">عدد الدفعات المسجلة له</div>
          </div>
          <div className="mini-stat">
            <div className="ms-num">
              {left === null ? '—' : left < 0 ? `منتهي منذ ${Math.abs(left)} يوم` : left === 0 ? 'ينتهي اليوم' : left === 1 ? 'يوم واحد' : left === 2 ? 'يومان' : `${left} يوم`}
            </div>
            <div className="ms-lbl">الأيام الباقية على اشتراكه</div>
          </div>
          <div className="mini-stat">
            <div className="ms-num gold">{sub ? planLabels[sub.plan] : '—'}</div>
            <div className="ms-lbl">فئة اشتراكه الحالية</div>
          </div>
        </div>

        <div className="row" style={{ marginTop: 18 }}>
          <button className="btn btn-primary" onClick={() => setTab('payments')}>
            <Banknote /> تسجيل دفعة جديدة
          </button>
          <button className="btn" onClick={() => void remindCustomer()} title="نسخ رسالة تذكير بالتجديد وفتحها بواتساب الزبون">
            <MessageCircle /> تذكير واتساب
          </button>
          <button className="btn" onClick={() => setTab('statement')}>
            <FileText /> كشف حساب
          </button>
          <button className={`btn ${deployOff ? 'btn-primary' : 'btn-danger'}`} disabled={busy} onClick={() => setCDeploy(true)}>
            {deployOff ? <><Cloud /> إعادة تشغيل الموقع</> : <><CloudOff /> إيقاف الموقع</>}
          </button>
          <button className={`btn ${isBlocked ? '' : 'btn-danger'}`} disabled={busy} onClick={() => setCBlock(true)}>
            {isBlocked ? <><Unlock /> إعادة تفعيل الاشتراك</> : <><Lock /> إيقاف الاشتراك</>}
          </button>
        </div>
        <p className="small faint" style={{ marginTop: 8, marginBottom: 0 }}>
          الفرق بين الزرّين: «إيقاف الموقع» يوقف الموقع فعلياً عن الزوار من كلودفلير،
          أما «إيقاف الاشتراك» فهو تعليم إداري بالهب فقط (يغيّر مرحلة الاشتراك) ولا يوقف الموقع وحده.
        </p>
        {left !== null && left <= 7 && !isBlocked ? (
          <p className="small" style={{ color: 'var(--warn)', marginTop: 10, marginBottom: 0 }}>
            تنبيه: اشتراك هذا الزبون ينتهي قريباً ({left === 0 ? 'اليوم' : left < 0 ? `منذ ${Math.abs(left)} يوم` : `بعد ${left} يوم`}) — سجّل دفعة لتجديده قبل الانتهاء.
          </p>
        ) : null}
      </section>

      {msg ? <p className="notice"><Check /><span>{msg}</span></p> : null}
      {err ? <p className="notice error"><CircleAlert /><span>{err}</span></p> : null}

      {/* ── التبويبات ── */}
      <div className="tabs-bar" role="tablist">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`tab-btn${tab === id ? ' active' : ''}`} onClick={() => setTab(id)}>
            <Icon /> {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid-main-side">
          <div>
            <section className="card">
              <div className="card-head">
                <div>
                  <h2>بيانات الزبون</h2>
                  <p className="sub">بيانات التواصل والهوية المسجلة بالمنصة</p>
                </div>
                <button className="btn btn-sm" onClick={() => setTab('edit')}><PencilLine size={15} /> تعديل</button>
              </div>
              <Kv rows={[
                ['الاسم', tenant.name],
                ['الرابط (slug)', <span dir="ltr">{tenant.slug}</span>],
                ['نوع الموقع', siteTypeLabels[tenant.site_type] ?? tenant.site_type],
                ['الدومين', dash(tenant.domain)],
                ['إيميل المالك', tenant.owner_email ? <span dir="ltr">{tenant.owner_email}</span> : dash(null)],
                ['هاتف الزبون', tenant.owner_phone ? <span dir="ltr">{tenant.owner_phone}</span> : dash(null)],
                ['نوع العزل', tenant.isolation === 'siloed' ? 'معزول — مشروع Supabase خاص بالزبون' : 'مشترك'],
                ['ملاحظات', dash(tenant.notes)],
              ]} />
            </section>

            <section className="card">
              <div className="card-head">
                <div>
                  <h2>الاشتراك الحالي</h2>
                  <p className="sub">الفئة والفترة الحالية وحالته بالمنصة</p>
                </div>
                <button className="btn btn-sm" onClick={() => setTab('payments')}><Banknote size={15} /> الدفعات</button>
              </div>
              {sub ? (
                <Kv rows={[
                  ['الفئة', <><span className="badge b-gold">{planLabels[sub.plan]}</span> <span className="faint small" dir="ltr">({sub.plan})</span></>],
                  ['حالة الاشتراك', subStatusLabels[sub.status] ?? sub.status],
                  ['مرحلة الفوترة', <StageBadge stage={tenant.stage} />],
                  ['بداية الفترة', fmtDate(sub.current_period_start)],
                  ['نهاية الفترة', fmtDate(sub.current_period_end)],
                  ['مجموع مدفوعاته', fmtIQD(totalPaid)],
                ]} />
              ) : (
                <p className="muted">لا اشتراك مسجل لهذا الزبون.</p>
              )}
            </section>
          </div>

          <div>
            <section className="card">
              <div className="card-head">
                <div>
                  <h2><Server /> البنية والنشر — باختصار</h2>
                  <p className="sub">التفاصيل وأزرار التحكم بتبويب «البنية والنشر»</p>
                </div>
              </div>
              <Kv rows={[
                ['مستودع الكود', tenant.repo_url ? <span dir="ltr">{tenant.repo_url}</span> : dash(null)],
                ['مشروع Supabase', tenant.project_ref ? <span dir="ltr">{tenant.project_ref}</span> : dash(null)],
                ['نشر Cloudflare', tenant.deploy_project ? <><span dir="ltr">{tenant.deploy_project}</span> <span className="faint small">({tenant.deploy_type})</span></> : dash(null)],
                ['حالة الموقع', <DeployBadge status={tenant.deploy_status} />],
                ['حالة قاعدة البيانات', <ProjectBadge status={tenant.project_status} />],
              ]} />
              <div className="row">
                <button className="btn btn-sm" onClick={() => setTab('infra')}>فتح تبويب البنية والنشر <ChevronRight size={15} style={{ transform: 'rotate(180deg)' }} /></button>
              </div>
            </section>

            <section className="card">
              <div className="card-head">
                <div>
                  <h2><Activity /> آخر أحداث الزبون</h2>
                </div>
                <button className="btn btn-sm btn-ghost" onClick={() => setTab('events')}>الكل</button>
              </div>
              {events.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>لا أحداث بعد.</p>
              ) : (
                <div className="timeline">
                  {events.slice(0, 5).map((ev) => <TimelineItem key={ev.id} ev={ev} showTenant={false} />)}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {tab === 'payments' && (
        <>
          <section className="card">
            <div className="card-head">
              <div>
                <h2><Banknote /> تسجيل دفعة جديدة</h2>
                <p className="sub">عند تسجيل الدفعة يُجدَّد الاشتراك تلقائياً (من نهاية الفترة الحالية أو من اليوم — أيهما أحدث) ويُفعَّل الزبون.</p>
              </div>
            </div>
            <form onSubmit={recordPayment}>
              <div className="form-grid">
                <label className="field">
                  <span className="lbl">المبلغ بالدينار *</span>
                  <input type="number" min="0" step="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="50000" />
                  <span className="hint">المبلغ الفعلي اللي استلمته من الزبون بالدينار العراقي.</span>
                </label>
                <label className="field">
                  <span className="lbl">طريقة الدفع</span>
                  <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                    {(Object.entries(methodLabels) as [string, string][]).map(([v, l]) => (
                      <option key={v} value={v}>{l}</option>
                    ))}
                  </select>
                  <span className="hint">الطريقة اللي وصلتك بيها الفلوس فعلياً.</span>
                </label>
                <label className="field">
                  <span className="lbl">تاريخ الدفع</span>
                  <input type="date" dir="ltr" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
                  <span className="hint">تاريخ استلام الدفعة من الزبون.</span>
                </label>
                <label className="field">
                  <span className="lbl">مدة التجديد</span>
                  <select value={payMonths} onChange={(e) => setPayMonths(Number(e.target.value))}>
                    {[1, 3, 6, 12].map((m) => (
                      <option key={m} value={m}>{m} {m === 1 ? 'شهر' : 'أشهر'}</option>
                    ))}
                  </select>
                  <span className="hint">تُضاف لنهاية الفترة الحالية (أو من اليوم إن انتهت) — تسجيل الدفعة يجدّد الاشتراك تلقائياً.</span>
                </label>
                <label className="field">
                  <span className="lbl">إيصال الدفع (اختياري)</span>
                  <input type="file" accept="image/*,application/pdf" onChange={(e) => setProofFile(e.target.files?.[0] ?? null)} />
                  <span className="hint">صورة أو PDF — يُحفظ بباكت خاص للإدارة فقط، ويُفتح برابط آمن مؤقت.</span>
                </label>
                <label className="field">
                  <span className="lbl">ملاحظات</span>
                  <input value={payNotes} onChange={(e) => setPayNotes(e.target.value)} placeholder="مثال: حوالة مصرف الرافدين" />
                </label>
              </div>
              <div className="row">
                <button className="btn btn-primary btn-lg" disabled={busy} type="submit">
                  {busy ? <><span className="spin" /> جارٍ الحفظ…</> : <><Banknote /> تسجيل الدفعة وتجديد الاشتراك</>}
                </button>
              </div>
            </form>
          </section>

          <div className="charts-grid">
            <section className="card rise">
              <div className="card-head">
                <div>
                  <h2><Banknote style={{ color: 'var(--gold)' }} /> دفعات {tenant.name} — آخر ٦ أشهر</h2>
                  <p className="sub">كل عمود = مجموع ما دفعه هذا الزبون بهذاك الشهر.</p>
                </div>
              </div>
              <BarChart
                data={tenantMonthly.map((m) => ({
                  label: m.label,
                  value: m.value,
                  title: `${m.title}: ${fmtIQD(m.value)} (${m.count} دفعة)`,
                }))}
                formatValue={(v) => fmtCompactIQD(v)}
                emptyText="لا دفعات لهذا الزبون بآخر ٦ أشهر بعد."
              />
            </section>

            <section className="card rise" style={{ animationDelay: '90ms' }}>
              <div className="card-head">
                <div>
                  <h2>دفعاته حسب طريقة الدفع</h2>
                  <p className="sub">شنو أكثر طريقة دفع بيها هذا الزبون؟</p>
                </div>
              </div>
              <HBarChart data={tenantMethodBars} formatValue={(v) => fmtIQD(v)} />
              <p className="chart-foot">المجموع الكلي لدفعاته يُحسب تلقائياً من المعاملات أدناه.</p>
            </section>
          </div>

          <section className="card">
            <div className="card-head">
              <div>
                <h2>معاملات الزبون</h2>
                <p className="sub">مجموع ما دفعه: <b style={{ color: 'var(--green)' }}>{fmtIQD(totalPaid)}</b> · {payments.length} عملية</p>
              </div>
            </div>
            {payments.length === 0 ? (
              <EmptyState icon={Banknote} title="لا دفعات بعد" hint="سجّل أول دفعة من النموذج أعلاه." />
            ) : (
              <div style={{ display: 'grid', gap: 10 }}>
                {payments.map((p) => (
                  <div className="tx-row" key={p.id}>
                    <div>
                      <div className="tx-amount">{fmtIQD(Number(p.amount))}</div>
                      <div className="small faint">{fmtDate(p.paid_at)}</div>
                    </div>
                    <span className="badge">{methodLabels[p.method] ?? p.method}</span>
                    {p.notes ? <span className="small muted">{p.notes}</span> : null}
                    <span style={{ flex: 1 }} />
                    {p.proof_path ? (
                      <button className="btn btn-sm" onClick={() => void openProof(p.proof_path!).catch((e) => setErr(String(e)))}>
                        <Eye size={15} /> عرض الإيصال
                      </button>
                    ) : (
                      <span className="small faint">بدون إيصال</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {tab === 'statement' && (
        <section className="card statement-sheet">
          <div className="card-head">
            <div>
              <h2><FileText /> كشف حساب — {tenant.name}</h2>
              <p className="sub">منصة واحة · الرابط: <span dir="ltr">{tenant.slug}</span> · أُنشئ بتاريخ {fmtDate(new Date().toISOString())}</p>
            </div>
            <button className="btn btn-sm no-print" onClick={() => window.print()}>
              <Printer size={15} /> طباعة / PDF
            </button>
          </div>
          {sub ? (
            <Kv rows={[
              ['فئة الاشتراك الحالية', planLabels[sub.plan] ?? sub.plan],
              ['حالة الاشتراك', subStatusLabels[sub.status] ?? sub.status],
              ['بداية الفترة الحالية', fmtDate(sub.current_period_start)],
              ['نهاية الفترة الحالية', fmtDate(sub.current_period_end)],
            ]} />
          ) : (
            <p className="muted small">لا اشتراك مسجل بعد.</p>
          )}
          <div className="gold-line" />
          <h3>سجل الدفعات ({payments.length})</h3>
          {payments.length === 0 ? (
            <p className="muted small">لا دفعات مسجلة لهذا الزبون.</p>
          ) : (
            <table className="statement-table">
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>الطريقة</th>
                  <th>ملاحظات</th>
                  <th className="amount">المبلغ (د.ع)</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td>{fmtDate(p.paid_at)}</td>
                    <td>{methodLabels[p.method as keyof typeof methodLabels] ?? p.method}</td>
                    <td>{p.notes ?? '—'}</td>
                    <td className="amount">{fmtIQD(Number(p.amount))}</td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={3}><b>المجموع المدفوع</b></td>
                  <td className="amount"><b>{fmtIQD(totalPaid)}</b></td>
                </tr>
              </tbody>
            </table>
          )}
          <p className="faint small" style={{ marginTop: 14 }}>كشف صادر من لوحة إدارة منصة واحة — للاستفسار تواصل معنا مباشرة.</p>
        </section>
      )}

      {tab === 'infra' && (
        <>
          <section className="card">
            <div className="card-head">
              <div>
                <h2><Server /> شلون تتدفق الأمور؟ (صورة وحدة توضح كلشي)</h2>
                <p className="sub">بهذا التبويب تتحكم بكل طبقة من طبقات موقع الزبون — شوف مكان كل زر قبل ما تدوسه.</p>
              </div>
            </div>
            <div className="flow-row">
              <div className="flow-box">
                <Globe style={{ color: 'var(--sky)' }} />
                <b>الزائر يفتح رابط الموقع</b>
                <span>هذا ما يراه الناس — الموقع المنشور على كلودفلير</span>
              </div>
              <div className="flow-arrow"><ChevronLeft /></div>
              <div className="flow-box stop-here">
                <CloudOff />
                <b>الموقع على Cloudflare — من هنا يتم الإيقاف ✅</b>
                <span>زر «إيقاف الموقع» بالأسفل يستبدل الموقع بصفحة «تم الإيقاف لأغراض الصيانة»</span>
              </div>
              <div className="flow-arrow"><ChevronLeft /></div>
              <div className="flow-box safe">
                <Database />
                <b>قاعدة البيانات Supabase — تبقى سليمة</b>
                <span>بيانات الزبون وملفاته ما تُمس أبداً بالإيقاف من كلودفلير</span>
              </div>
            </div>
            <InfoNote tone="green" title="ليش نخلي قاعدة البيانات شغالة والإيقاف من كلودفلير؟">
              لأن الإيقاف سببه عدم دفع الاشتراك — مو عقاب ندمّر بيه شغل الزبون.
              الزائر يشوف صفحة التوقف من كلودفلير، وبيانات الزبون محفوظة وكاملة،
              وعند الدفع نعيد تشغيل الموقع فيرجع بنفس اللحظة. أما إيقاف قاعدة البيانات الفيزيائي
              (زر «إيقاف قاعدة البيانات» بالأسفل) فهو خيار ثانوي أشدّ، للمشاريع المعزولة فقط.
            </InfoNote>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h2><Cloud /> نشر الموقع على Cloudflare</h2>
                <p className="sub">هنا تتحكم بما يراه زوّار الموقع فعلياً — بدون لمس قاعدة بيانات الزبون</p>
              </div>
              <DeployBadge status={tenant.deploy_status} />
            </div>
            <Kv rows={[
              ['نوع النشر', tenant.deploy_type === 'worker' ? 'Cloudflare Worker' : 'Cloudflare Pages'],
              ['اسم مشروع Cloudflare', tenant.deploy_project ? <span dir="ltr">{tenant.deploy_project}</span> : dash(null)],
              ['رابط الموقع المنشور', tenant.deploy_url ? (
                <a href={tenant.deploy_url} target="_blank" rel="noreferrer"><span dir="ltr">{tenant.deploy_url}</span> <ExternalLink size={13} style={{ verticalAlign: -2 }} /></a>
              ) : dash(null)],
              ['آخر نشر ناجح محفوظ', tenant.deploy_last_good_id ? <span dir="ltr" className="small">{tenant.deploy_last_good_id}</span> : <span className="faint small">يُحفظ تلقائياً عند أول إيقاف</span>],
            ]} />
            <div className="gold-line" />
            <ul className="explain-list">
              <li><Check /> <span><b style={{ color: 'var(--text)' }}>عند الإيقاف:</b> تظهر للزوار صفحة «تم الإيقاف لأغراض الصيانة» بدل موقع الزبون، ويُعطَّل النشر التلقائي من Git حتى لا يرجع الموقع وحده.</span></li>
              <li><Check /> <span><b style={{ color: 'var(--text)' }}>عند التفعيل:</b> يرجع فوراً آخر نشر ناجح للموقع كما كان.</span></li>
              <li><Check /> <span><b style={{ color: 'var(--text)' }}>البيانات:</b> قاعدة بيانات الزبون وملفاته لا تُمس أبداً بهذه العملية.</span></li>
            </ul>
            <div className="row">
              <button className={`btn btn-lg ${deployOff ? 'btn-primary' : 'btn-danger'}`} disabled={busy} onClick={() => setCDeploy(true)}>
                {deployOff ? <><Cloud /> إعادة تشغيل الموقع</> : <><CloudOff /> إيقاف الموقع عن الزوار</>}
              </button>
            </div>
            <p className="small faint" style={{ marginTop: 10 }}>
              يعمل حالياً لمشاريع Cloudflare Pages — اسم المشروع تُعبّيه من تبويب «تعديل البيانات».
              بدون اسم مشروع أو بدون توكن كلودفلير بالسيرفر، يرد الزر برسالة واضحة ولا يتغيّر شيء.
            </p>
            <div className="gold-line" />
            <h3><CalendarClock size={16} style={{ verticalAlign: -3 }} /> استعادة مجدولة (صيانة مؤقتة)</h3>
            <p className="small muted" style={{ marginTop: -4 }}>
              أوقف الموقع الآن وحدّد وقتاً يُعاد تشغيله فيه تلقائياً — عند الفحص اليومي (03:00 فجراً بتوقيت بغداد) سيُعاد تشغيل الموقع
              ويُسجَّل كحدث، ثم يُمسح الوقت المجدول.
            </p>
            {tenant.maintenance_restore_at ? (
              <p className="small" style={{ color: 'var(--warn)', marginTop: 8 }}>
                مجدول حالياً: الاستعادة بتاريخ {fmtDate(tenant.maintenance_restore_at)}
              </p>
            ) : null}
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label className="field">
                <span className="lbl">وقت الاستعادة</span>
                <input type="datetime-local" value={restoreAt} onChange={(e) => setRestoreAt(e.target.value)} />
              </label>
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn btn-sm btn-primary" disabled={restoreBusy || !restoreAt} onClick={() => void saveRestoreWindow()}>
                <CalendarClock size={15} /> حفظ الاستعادة المجدولة
              </button>
              {tenant.maintenance_restore_at ? (
                <button className="btn btn-sm" disabled={restoreBusy} onClick={() => void clearRestoreWindow()}>
                  إلغاء الجدولة
                </button>
              ) : null}
            </div>
          </section>

          <section className="card danger-zone">
            <div className="card-head">
              <div>
                <h2 style={{ color: 'var(--red)' }}><Database /> قاعدة بيانات الزبون (Supabase)</h2>
                <p className="sub">إيقاف فيزيائي كامل للمشروع — استخدمه فقط مع الزبائن المعزولين الممتنعين عن الدفع</p>
              </div>
              <ProjectBadge status={tenant.project_status} />
            </div>
            <Kv rows={[
              ['نوع العزل', tenant.isolation === 'siloed' ? 'معزول — مشروع خاص بالزبون' : 'مشترك'],
              ['Project Ref', tenant.project_ref ? <span dir="ltr">{tenant.project_ref}</span> : dash(null)],
              ['Project URL', tenant.project_url ? <span dir="ltr">{tenant.project_url}</span> : dash(null)],
              ['Storage Bucket', tenant.storage_bucket ? <span dir="ltr">{tenant.storage_bucket}</span> : dash(null)],
              ['المزوّد', dash(tenant.provider)],
              ['مستودع الكود (Repo)', tenant.repo_url ? <span dir="ltr">{tenant.repo_url}</span> : dash(null)],
              ['API Endpoint', tenant.api_endpoint ? <span dir="ltr">{tenant.api_endpoint}</span> : dash(null)],
              ['CDN', tenant.cdn_url ? <span dir="ltr">{tenant.cdn_url}</span> : dash(null)],
            ]} />
            <div className="gold-line" />
            <ul className="explain-list">
              <li><Check /> <span><b style={{ color: 'var(--text)' }}>الإيقاف الفيزيائي (pause)</b> يوقف مشروع Supabase كاملاً: الموقع يتعطل من الداخل وتتوقف قاعدة البيانات — لمشروع معزول فقط.</span></li>
              <li><Check /> <span><b style={{ color: 'var(--text)' }}>الاستعادة (restore)</b> تُرجع المشروع للعمل كما كان، والبيانات محفوظة.</span></li>
            </ul>
            <div className="row">
              <button className={`btn ${projOff ? 'btn-primary' : 'btn-danger'}`} disabled={busy} onClick={() => setCProject(true)}>
                {projOff ? <><Play /> استعادة قاعدة البيانات (restore)</> : <><Pause /> إيقاف قاعدة البيانات فعلياً (pause)</>}
              </button>
            </div>
            <p className="small faint" style={{ marginTop: 10 }}>
              يحتاج توكن Supabase بصلاحية إدارة المشاريع محفوظاً بسيرفر الهب. بدون التوكن يرد الزر بتعذّر آمن دون أي تغيير.
            </p>
          </section>
        </>
      )}

      {tab === 'edit' && (
        <section className="card">
          <div className="card-head">
            <div>
              <h2><PencilLine /> تعديل البيانات</h2>
              <p className="sub">كل حقول الزبون بمكان واحد — الحقول الفارغة تُحفظ فارغة</p>
            </div>
          </div>

          <h3 style={{ color: 'var(--gold)' }}>الهوية والتواصل</h3>
          <p className="small faint" style={{ marginTop: -4, marginBottom: 12 }}>البيانات الأساسية اللي تعرّف بيها الزبون وتتواصل وياه.</p>
          <div className="form-grid">
            {field('اسم الزبون', 'name', 'الاسم التجاري اللي يظهر بكل صفحات ملفه بالهب.')}
            {field('الرابط (Slug)', 'slug', 'رابط صفحة الزبون داخل الهب — وُلّد تلقائياً من الاسم عند الإنشاء. تغييره ينقل الصفحة.', { dir: 'ltr' })}
            <label className="field">
              <span className="lbl">نوع الموقع</span>
              <select value={edit.site_type} onChange={(e) => setEdit({ ...edit, site_type: e.target.value })}>
                <option value="restaurant">مطعم / كافيه</option>
                <option value="store">متجر</option>
                <option value="website">موقع</option>
                <option value="other">أخرى</option>
              </select>
              <span className="hint">يساعد على تصنيف الزبائن بالجارتات بلوحة القيادة.</span>
            </label>
            {field('الدومين', 'domain', 'اختياري — رابط موقع الزبون (بدون https). اتركه فارغاً إن لم يوجد دومين بعد.', { dir: 'ltr' })}
            {field('إيميل المالك', 'owner_email', 'إيميل مالك الموقع — يُربط بحسابه كمالك لهذا الزبون.', { dir: 'ltr', type: 'email' })}
            {field('هاتف الزبون', 'owner_phone', 'رقم التواصل مع الزبون (تذكير بالدفع، ملاحظات، إلخ).', { dir: 'ltr' })}
          </div>

          <h3 style={{ color: 'var(--gold)', marginTop: 22 }}>الاشتراك</h3>
          <p className="small faint" style={{ marginTop: -4, marginBottom: 12 }}>فئة اشتراكه وتاريخ انتهائه — منها تُحسب الأيام الباقية ومرحلة الاشتراك (فعّال / يستحق التجديد / موقوف).</p>
          <div className="form-grid">
            <label className="field">
              <span className="lbl">فئة الاشتراك</span>
              <select value={editPlan} onChange={(e) => setEditPlan(e.target.value)}>
                <option value="basic">أساسية</option>
                <option value="standard">معيارية</option>
                <option value="premium">مميزة</option>
              </select>
              <span className="hint">تظهر بقائمة الزبائن وجارت الفئات بلوحة القيادة.</span>
            </label>
            <label className="field">
              <span className="lbl">حالة الاشتراك</span>
              <select value={editSubStatus} onChange={(e) => setEditSubStatus(e.target.value)}>
                <option value="active">فعّال</option>
                <option value="blocked">موقوف لعدم التجديد</option>
                <option value="paused">متوقف مؤقتاً</option>
              </select>
              <span className="hint">«موقوف لعدم التجديد» هنا يُزامِن مرحلة الاشتراك تلقائياً إلى «موقوف».</span>
            </label>
            <label className="field">
              <span className="lbl">نهاية الفترة الحالية</span>
              <input type="date" dir="ltr" value={editPeriodEnd} onChange={(e) => setEditPeriodEnd(e.target.value)} />
              <span className="hint">إلى هذا التاريخ اشتراكه ساري. تسجيل دفعة جديدة يمدّده تلقائياً.</span>
            </label>
          </div>

          <h3 style={{ color: 'var(--gold)', marginTop: 22 }}>البنية — مشروع Supabase (للتوثيق)</h3>
          <p className="small faint" style={{ marginTop: -4, marginBottom: 12 }}>حقول اختيارية توثيقية — انسخها من لوحة مشروع الزبون حتى تبقى كل معلومات بنيته مرتبة بملفه. الأساسي منها Project Ref (يحتاجه زر إيقاف قاعدة البيانات).</p>
          <div className="form-grid">
            <label className="field">
              <span className="lbl">نوع العزل</span>
              <select value={edit.isolation} onChange={(e) => setEdit({ ...edit, isolation: e.target.value })}>
                <option value="siloed">معزول (siloed) — مشروع خاص بالزبون</option>
                <option value="shared">مشترك (shared)</option>
              </select>
              <span className="hint">الإيقاف الفيزيائي للقاعدة البيانات يعمل للمعزول فقط.</span>
            </label>
            {field('Project Ref', 'project_ref', 'معرف مشروع الزبون من لوحة Supabase مالته (20 حرفاً).', { dir: 'ltr' })}
            {field('Project URL', 'project_url', 'رابط مشروع الزبون على supabase.co.', { dir: 'ltr' })}
            {field('Storage Bucket', 'storage_bucket', 'اسم باكت ملفات الزبون إن وجد.', { dir: 'ltr' })}
            {field('مستودع الكود (Repo)', 'repo_url', 'رابط كود موقع الزبون على GitHub.', { dir: 'ltr' })}
            {field('المزوّد', 'provider', 'غالباً supabase.', { dir: 'ltr' })}
            {field('API Endpoint', 'api_endpoint', 'نقطة نهاية API الخاصة بمشروع الزبون.', { dir: 'ltr' })}
            {field('CDN', 'cdn_url', 'رابط شبكة التوصيل الخاصة بموقع الزبون إن وجدت.', { dir: 'ltr' })}
          </div>

          <h3 style={{ color: 'var(--gold)', marginTop: 22 }}>النشر على Cloudflare (لزر إيقاف الموقع)</h3>
          <p className="small faint" style={{ marginTop: -4, marginBottom: 12 }}>هذني الحقلين الأهم لزر «إيقاف الموقع»: انسخهما بالضبط من لوحة Cloudflare مال موقع الزبون.</p>
          <div className="form-grid">
            <label className="field">
              <span className="lbl">نوع نشر Cloudflare</span>
              <select value={edit.deploy_type ?? 'pages'} onChange={(e) => setEdit({ ...edit, deploy_type: e.target.value })}>
                <option value="pages">Cloudflare Pages</option>
                <option value="worker">Cloudflare Worker (إيقاف الموقع غير مدعوم بعد)</option>
              </select>
              <span className="hint">مواقع الزبائن (مطاعم/متاجر/صيدليات) تُنشر على Pages عادة.</span>
            </label>
            {cfProjects.length > 0 ? (
              <label className="field">
                <span className="lbl">اسم مشروع Cloudflare</span>
                <input
                  dir="ltr" type="search" value={cfProjSearch}
                  onChange={(e) => setCfProjSearch(e.target.value)}
                  placeholder="ابحث بالمشاريع بالاسم…"
                  aria-label="بحث مشاريع كلودفلير"
                  style={{ marginBottom: 8 }}
                />
                <select
                  value={edit.deploy_project ?? ''}
                  onChange={(e) => {
                    const name = e.target.value;
                    const proj = cfProjects.find((p) => p.name === name);
                    setEdit((prev) => ({
                      ...prev,
                      deploy_project: name,
                      deploy_url: proj?.url ? proj.url : prev.deploy_url,
                    }));
                  }}
                >
                  <option value="">— اختر مشروع Pages من حسابك —</option>
                  {[...new Set([edit.deploy_project ?? '', ...cfProjects.filter((p) => { const q = cfProjSearch.trim().toLowerCase(); return !q || p.name.toLowerCase().includes(q); }).map((p) => p.name)])]
                    .filter(Boolean)
                    .map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                </select>
                <span className="hint">هاي مشاريع Pages الحقيقية بحسابك — الاختيار من القائمة ينعبّي الاسم والرابط تلقائياً حتى ما يصير غلط إملائي.</span>
              </label>
            ) : (
              field('اسم مشروع Cloudflare', 'deploy_project', 'الاسم بالضبط كما هو بلوحة Cloudflare — هذا ما يبحث عنه زر الإيقاف. (أكمل «ربط كلودفلير» بلوحة القيادة حتى تظهر القائمة هنا.)', { dir: 'ltr' })
            )}
            {field('رابط الموقع المنشور', 'deploy_url', 'الرابط الحي اللي يفتحه الزوار (pages.dev أو دومين الزبون).', { dir: 'ltr' })}
          </div>

          <h3 style={{ color: 'var(--gold)', marginTop: 22 }}>ملاحظات إدارية</h3>
          <div className="form-grid">
            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span className="lbl">ملاحظات داخلية</span>
              <textarea value={edit.notes ?? ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} placeholder="لا تظهر للزبون أبداً…" />
            </label>
          </div>

          <div className="row">
            <button className="btn btn-primary btn-lg" disabled={busy} onClick={() => void saveAll()}>
              {busy ? <><span className="spin" /> جارٍ الحفظ…</> : <><Check /> حفظ كل التعديلات</>}
            </button>
          </div>
        </section>
      )}

      {tab === 'events' && (
        <section className="card">
          <div className="card-head">
            <div>
              <h2><Activity /> أحداث الزبون</h2>
              <p className="sub">كل ما حدث بهذا الملف — إنشاء، دفعات، تجديدات، إيقافات</p>
            </div>
          </div>
          {events.length === 0 ? (
            <EmptyState icon={Activity} title="لا أحداث بعد" hint="ستظهر هنا كل العمليات على هذا الزبون بالترتيب الزمني." />
          ) : (
            <div className="timeline">
              {events.map((ev) => <TimelineItem key={ev.id} ev={ev} showTenant={false} />)}
            </div>
          )}
        </section>
      )}

      {/* ── مودالات التأكيد ── */}
      <ConfirmModal
        open={cDeploy}
        danger={!deployOff}
        icon={deployOff ? Cloud : CloudOff}
        title={deployOff ? 'إعادة تشغيل الموقع؟' : 'إيقاف الموقع عن الزوار؟'}
        body={deployOff ? (
          <>
            سيُستعاد آخر نشر ناجح لموقع <b style={{ color: 'var(--text)' }}>{tenant.name}</b> ويظهر للزوار من جديد،
            ويُعاد تفعيل النشر التلقائي من Git.
          </>
        ) : (
          <>
            ستظهر لزوار موقع <b style={{ color: 'var(--text)' }}>{tenant.name}</b> صفحة «تم الإيقاف لأغراض الصيانة» بدل الموقع،
            وسيُعطَّل النشر التلقائي من Git مؤقتاً.
            <br />
            قاعدة بيانات الزبون وبياناته تبقى سليمة بالكامل، والاستعادة فورية عند التفعيل.
          </>
        )}
        confirmLabel={deployOff ? 'نعم، أعد تشغيل الموقع' : 'نعم، أوقف الموقع'}
        busy={busy}
        onConfirm={() => { setCDeploy(false); void toggleDeploy(); }}
        onCancel={() => setCDeploy(false)}
      />

      <ConfirmModal
        open={cProject}
        danger={!projOff}
        icon={projOff ? Play : Pause}
        title={projOff ? 'استعادة قاعدة البيانات المشروع؟' : 'إيقاف قاعدة البيانات المشروع فعلياً؟'}
        body={projOff ? (
          <>
            سيُعاد تشغيل مشروع Supabase الخاص بـ <b style={{ color: 'var(--text)' }}>{tenant.name}</b> وترجع قاعدة بياناته للعمل.
          </>
        ) : (
          <>
            سيتوقف مشروع Supabase الخاص بـ <b style={{ color: 'var(--text)' }}>{tenant.name}</b> بالكامل (قاعدة البيانات والخدمات).
            <br />
            البيانات محفوظة ولن تُحذف، لكن الموقع سيتوقف من الداخل حتى الاستعادة. هذه العملية للزبائن المعزولين الممتنعين عن الدفع فقط.
          </>
        )}
        confirmLabel={projOff ? 'نعم، استعد المشروع' : 'نعم، أوقف قاعدة البيانات'}
        busy={busy}
        onConfirm={() => { setCProject(false); void toggleProject(); }}
        onCancel={() => setCProject(false)}
      />

      <ConfirmModal
        open={cBlock}
        danger={!isBlocked}
        icon={isBlocked ? Unlock : Lock}
        title={isBlocked ? 'إعادة تفعيل الاشتراك؟' : 'إيقاف الاشتراك؟'}
        body={isBlocked ? (
          <>
            سيُفعَّل اشتراك <b style={{ color: 'var(--text)' }}>{tenant.name}</b> ويرجع إلى «فعّال» ويُسجَّل حدث بذلك.
          </>
        ) : (
          <>
            سيُعلَّم اشتراك <b style={{ color: 'var(--text)' }}>{tenant.name}</b> كموقوف ويُسجَّل حدث بذلك.
            <br />
            ملاحظة مهمة: الإيقاف هنا إداري بالهب فقط — لإيقاف الموقع فعلياً عن الزوار استخدم زر «إيقاف الموقع» أعلاه.
          </>
        )}
        confirmLabel={isBlocked ? 'نعم، فعّل الاشتراك' : 'نعم، أوقف الاشتراك'}
        busy={busy}
        onConfirm={() => { setCBlock(false); void toggleBlock(); }}
        onCancel={() => setCBlock(false)}
      />
    </>
  );
}
