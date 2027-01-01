'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { callProjectApi, openProof, setTenantBlocked } from '@/lib/actions';
import { addMonths, daysLeft, fmtDate, fmtDateTime, fmtIQD } from '@/lib/format';
import {
  methodLabels, planLabels, siteTypeLabels, stageLabels,
  type CentralEvent, type PaymentTx, type Subscription, type Tenant,
} from '@/lib/types';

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

  if (loading) return <p className="muted">جارٍ التحميل…</p>;
  if (!tenant) {
    return (
      <>
        <h1>الزبون غير موجود</h1>
        <p className="muted">لا زبون بالـ slug <span dir="ltr">{slug}</span>.</p>
        <Link href="/tenants">→ كل الزبائن</Link>
        {err ? <p className="notice error">{err}</p> : null}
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
      details: { slug: edit.slug },
    });
    setBusy(false);
    setMsg('حُفظت التعديلات.');
    if (edit.slug.trim() !== slug) router.push(`/tenants/${edit.slug.trim()}`);
    else await load();
  }

  async function toggleBlock() {
    setBusy(true);
    setErr(null);
    try {
      await setTenantBlocked(tenant!, tenant!.stage !== 'blocked');
      setMsg(tenant!.stage === 'blocked' ? 'تم تفعيل الزبون.' : 'تم سدّ الزبون.');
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
      setMsg(action === 'pause' ? 'تم إيقاف المشروع وسُجل الحدث project_paused.' : 'استُعيد المشروع وسُجل الحدث project_restored.');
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
          ? 'أُوقفت واجهة الموقع المنشورة على Cloudflare وسُجل الحدث deploy_stopped.'
          : 'استُعيد نشر الواجهة وسُجل الحدث deploy_restored.',
      );
      await load();
    } else {
      setErr(res.error ?? 'تعذّر تنفيذ العملية على نشر الواجهة.');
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
  const field = (label: string, key: string, extra?: Record<string, unknown>) => (
    <label key={key}>
      {label}
      <input value={edit[key] ?? ''} onChange={(e) => setEdit({ ...edit, [key]: e.target.value })} {...extra} />
    </label>
  );

  return (
    <>
      <p><Link href="/tenants">→ كل الزبائن</Link></p>
      <h1>
        {tenant.name} <span className="muted small" dir="ltr">({tenant.slug})</span>{' '}
        <span className={`badge ${tenant.stage}`}>{stageLabels[tenant.stage]}</span>{' '}
        <span className={`badge ${tenant.project_status === 'paused' ? 'paused' : ''}`}>
          {tenant.project_status === 'paused' ? 'مشروع موقوف' : 'مشروع يعمل'}
        </span>
      </h1>
      <p className="muted">
        الهاتف: <span dir="ltr">{tenant.owner_phone ?? '—'}</span> · البريد: <span dir="ltr">{tenant.owner_email ?? '—'}</span>
      </p>

      {msg ? <p className="notice">{msg}</p> : null}
      {err ? <p className="notice error">{err}</p> : null}

      <div className="grid2">
        <section className="card">
          <h2>الاشتراك</h2>
          {sub ? (
            <dl className="kv">
              <dt>الفئة</dt><dd>{planLabels[sub.plan]} ({sub.plan})</dd>
              <dt>الحالة</dt><dd>{sub.status}</dd>
              <dt>بداية الفترة</dt><dd>{fmtDate(sub.current_period_start)}</dd>
              <dt>نهاية الفترة</dt><dd>{fmtDate(sub.current_period_end)} {left !== null ? <span className="muted">({left > 0 ? `بعد ${left} يوم` : left === 0 ? 'اليوم' : 'منتهٍ'})</span> : null}</dd>
            </dl>
          ) : (
            <p className="muted">لا اشتراك مسجل.</p>
          )}
          <div className="row">
            <button className={`btn ${tenant.stage === 'blocked' ? '' : 'danger'}`} disabled={busy} onClick={() => void toggleBlock()}>
              {tenant.stage === 'blocked' ? 'تفعيل الزبون' : 'سدّ الزبون'}
            </button>
          </div>
        </section>

        <section className="card">
          <h2>البنية والمشروع</h2>
          <dl className="kv">
            <dt>العزل</dt><dd dir="ltr">{tenant.isolation}</dd>
            <dt>Project Ref</dt><dd dir="ltr">{tenant.project_ref ?? '—'}</dd>
            <dt>Project URL</dt><dd dir="ltr">{tenant.project_url ?? '—'}</dd>
            <dt>Bucket</dt><dd dir="ltr">{tenant.storage_bucket ?? '—'}</dd>
            <dt>المزود</dt><dd dir="ltr">{tenant.provider ?? '—'}</dd>
            <dt>نشر Cloudflare</dt>
            <dd dir="ltr">
              {tenant.deploy_project ?? '—'} ({tenant.deploy_type ?? 'pages'})
              {tenant.deploy_url ? <> · {tenant.deploy_url}</> : null}
            </dd>
            <dt>حالة الواجهة</dt>
            <dd>
              <span className={`badge ${tenant.deploy_status === 'stopped' ? 'blocked' : 'active'}`}>
                {tenant.deploy_status === 'stopped' ? 'الواجهة موقوفة' : 'الواجهة تعمل'}
              </span>
            </dd>
          </dl>
          <div className="row">
            <button className="btn danger" disabled={busy} onClick={() => void toggleDeploy()}>
              {tenant.deploy_status === 'stopped' ? 'تفعيل الواجهة (استعادة النشر)' : 'إيقاف الواجهة (Cloudflare)'}
            </button>
            <button className="btn" disabled={busy} onClick={() => void toggleProject()}>
              {tenant.project_status === 'paused' ? 'تفعيل المشروع (restore)' : 'إيقاف المشروع (pause)'}
            </button>
          </div>
          <p className="muted small">
            إيقاف الواجهة يستبدل نشر Cloudflare بصفحة «موقوف مؤقتاً» ويعطّل النشر التلقائي من Git مؤقتاً — داتابيس الزبون وبياناته سليمة،
            والاستعادة ترجع آخر نشر ناجح. الإيقاف الفيزيائي للداتابيس منفصل (لمشروع معزول فقط). كلاهما عبر /api/project بتوكنات السيرفر؛
            إن غاب أي توكن ستظهر رسالة تعذّر بأمان دون أي تغيير.
          </p>
        </section>
      </div>

      <section className="card">
        <h2>تعديل كل الحقول</h2>
        <div className="form" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          {field('الاسم', 'name')}
          {field('Slug', 'slug', { dir: 'ltr' })}
          <label>نوع الموقع
            <select value={edit.site_type} onChange={(e) => setEdit({ ...edit, site_type: e.target.value })}>
              <option value="restaurant">مطعم / كافيه — {siteTypeLabels.restaurant}</option>
              <option value="store">متجر — {siteTypeLabels.store}</option>
              <option value="website">موقع — {siteTypeLabels.website}</option>
              <option value="other">أخرى</option>
            </select>
          </label>
          {field('الدومين', 'domain', { dir: 'ltr' })}
          {field('إيميل المالك', 'owner_email', { dir: 'ltr', type: 'email' })}
          {field('هاتف الزبون', 'owner_phone', { dir: 'ltr' })}
          <label>العزل
            <select value={edit.isolation} onChange={(e) => setEdit({ ...edit, isolation: e.target.value })}>
              <option value="siloed">معزول (siloed)</option>
              <option value="shared">مشترك (shared)</option>
            </select>
          </label>
          {field('Storage Bucket', 'storage_bucket', { dir: 'ltr' })}
          {field('Project Ref', 'project_ref', { dir: 'ltr' })}
          {field('Project URL', 'project_url', { dir: 'ltr' })}
          {field('المستودع', 'repo_url', { dir: 'ltr' })}
          {field('المزود', 'provider', { dir: 'ltr' })}
          {field('Endpoint', 'api_endpoint', { dir: 'ltr' })}
          {field('CDN', 'cdn_url', { dir: 'ltr' })}
          <label>نوع نشر Cloudflare
            <select value={edit.deploy_type ?? 'pages'} onChange={(e) => setEdit({ ...edit, deploy_type: e.target.value })}>
              <option value="pages">Cloudflare Pages</option>
              <option value="worker">Cloudflare Worker (إيقاف الواجهة غير مدعوم بعد)</option>
            </select>
          </label>
          {field('مشروع Cloudflare (Deploy Project)', 'deploy_project', { dir: 'ltr' })}
          {field('رابط الموقع المنشور (Deploy URL)', 'deploy_url', { dir: 'ltr' })}
          <label>ملاحظات إدارية
            <textarea value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
          </label>
        </div>
        <h3 style={{ marginTop: 18 }}>الاشتراك</h3>
        <div className="form" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          <label>الفئة
            <select value={editPlan} onChange={(e) => setEditPlan(e.target.value)}>
              <option value="basic">أساسية</option>
              <option value="standard">معيارية</option>
              <option value="premium">مميزة</option>
            </select>
          </label>
          <label>حالة الاشتراك
            <select value={editSubStatus} onChange={(e) => setEditSubStatus(e.target.value)}>
              <option value="active">نشط</option>
              <option value="blocked">مسدود</option>
              <option value="paused">موقوف</option>
            </select>
          </label>
          <label>نهاية الفترة الحالية
            <input type="date" dir="ltr" value={editPeriodEnd} onChange={(e) => setEditPeriodEnd(e.target.value)} />
          </label>
        </div>
        <div className="row">
          <button className="btn primary" disabled={busy} onClick={() => void saveAll()}>
            حفظ التعديلات
          </button>
        </div>
      </section>

      <section className="card">
        <h2>سجل دفعة جديدة بإيصال + تجديد</h2>
        <form className="form" onSubmit={recordPayment} style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <label>المبلغ (دينار) *
            <input type="number" min="0" step="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="50000" />
          </label>
          <label>طريقة الدفع
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
              {(Object.entries(methodLabels) as [string, string][]).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </label>
          <label>تاريخ الدفع
            <input type="date" dir="ltr" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
          </label>
          <label>مدة التجديد
            <select value={payMonths} onChange={(e) => setPayMonths(Number(e.target.value))}>
              {[1, 3, 6, 12].map((m) => (
                <option key={m} value={m}>{m} {m === 1 ? 'شهر' : 'أشهر'}</option>
              ))}
            </select>
          </label>
          <label>إيصال (صورة أو PDF — يُحفظ ببكت payment-proofs الخاص)
            <input type="file" accept="image/*,application/pdf" onChange={(e) => setProofFile(e.target.files?.[0] ?? null)} />
          </label>
          <label>ملاحظات
            <input value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
          </label>
          <div className="row">
            <button className="btn primary" disabled={busy} type="submit">
              {busy ? 'جارٍ الحفظ…' : 'تسجيل الدفعة والتجديد'}
            </button>
          </div>
        </form>

        <h3 style={{ marginTop: 20 }}>معاملات الزبون</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>التاريخ</th><th>المبلغ</th><th>الطريقة</th><th>الإيصال</th><th>ملاحظات</th></tr></thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id}>
                  <td>{fmtDate(p.paid_at)}</td>
                  <td>{fmtIQD(Number(p.amount))}</td>
                  <td>{methodLabels[p.method] ?? p.method}</td>
                  <td>
                    {p.proof_path ? (
                      <button className="btn small" onClick={() => void openProof(p.proof_path!).catch((e) => setErr(String(e)))}>
                        عرض الإيصال
                      </button>
                    ) : <span className="muted">بدون إيصال</span>}
                  </td>
                  <td>{p.notes ?? '—'}</td>
                </tr>
              ))}
              {payments.length === 0 ? <tr><td colSpan={5} className="muted">لا معاملات بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>أحداث الزبون</h2>
        {events.length === 0 ? (
          <p className="muted">لا أحداث بعد.</p>
        ) : (
          <ul className="events-list">
            {events.map((ev) => (
              <li key={ev.id}>
                <div>{ev.message}</div>
                <div className="muted small"><span dir="ltr">{ev.type}</span> · {fmtDateTime(ev.created_at)}</div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
