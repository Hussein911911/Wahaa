'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { addMonths, slugify } from '@/lib/format';

const stepNames = ['الهوية', 'الاشتراك', 'البنية', 'المراجعة'];

export default function NewTenantPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // الهوية
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [siteType, setSiteType] = useState('restaurant');
  const [domain, setDomain] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [notes, setNotes] = useState('');

  // الاشتراك
  const [plan, setPlan] = useState('standard');
  const [months, setMonths] = useState(12);
  const [isolation, setIsolation] = useState<'siloed' | 'shared'>('siloed');

  // البنية
  const [projectRef, setProjectRef] = useState('');
  const [projectUrl, setProjectUrl] = useState('');
  const [storageBucket, setStorageBucket] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [provider, setProvider] = useState('supabase');
  const [apiEndpoint, setApiEndpoint] = useState('');
  const [cdnUrl, setCdnUrl] = useState('');
  const [deployType, setDeployType] = useState('pages');
  const [deployProject, setDeployProject] = useState('');
  const [deployUrl, setDeployUrl] = useState('');

  const emptyToNull = (v: string) => (v.trim() === '' ? null : v.trim());

  function onName(v: string) {
    setName(v);
    if (!slugTouched) setSlug(slugify(v));
  }

  function validateStep(): string | null {
    if (step === 0) {
      if (!name.trim()) return 'اسم الزبون مطلوب.';
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug.trim()))
        return 'الـ slug يجب أن يكون أحرفاً إنجليزية صغيرة وأرقاماً وشرطات فقط.';
      if (!ownerEmail.trim()) return 'إيميل المالك مطلوب.';
      if (!ownerPhone.trim()) return 'هاتف الزبون مطلوب.';
    }
    return null;
  }

  async function create() {
    const v = validateStep();
    if (v) {
      setErr(v);
      return;
    }
    setBusy(true);
    setErr(null);
    const db = supabase();
    const periodEnd = addMonths(new Date(), months);

    const { data: tenant, error: tErr } = await db
      .from('tenants')
      .insert({
        slug: slug.trim(),
        name: name.trim(),
        site_type: siteType,
        domain: emptyToNull(domain),
        owner_email: emptyToNull(ownerEmail),
        owner_phone: emptyToNull(ownerPhone),
        notes: emptyToNull(notes),
        isolation,
        storage_bucket: emptyToNull(storageBucket),
        project_ref: emptyToNull(projectRef),
        project_url: emptyToNull(projectUrl),
        repo_url: emptyToNull(repoUrl),
        provider: emptyToNull(provider),
        api_endpoint: emptyToNull(apiEndpoint),
        cdn_url: emptyToNull(cdnUrl),
        deploy_type: deployType,
        deploy_project: emptyToNull(deployProject),
        deploy_url: emptyToNull(deployUrl),
      })
      .select('id, slug')
      .single();
    if (tErr) {
      setBusy(false);
      setErr(tErr.message.includes('duplicate') || tErr.message.includes('unique') ? 'هذا الـ slug مستخدم من قبل — اختر slugاً آخر.' : tErr.message);
      setStep(0);
      return;
    }

    const { error: sErr } = await db.from('subscriptions').insert({
      tenant_id: tenant.id,
      plan,
      status: 'active',
      current_period_start: new Date().toISOString(),
      current_period_end: periodEnd.toISOString(),
    });
    if (sErr) {
      setBusy(false);
      setErr(sErr.message);
      return;
    }

    if (ownerEmail.trim()) {
      await db.from('tenant_members').insert({
        tenant_id: tenant.id,
        email: ownerEmail.trim().toLowerCase(),
        role: 'owner',
      });
    }

    await db.from('central_events').insert({
      tenant_id: tenant.id,
      type: 'tenant_created',
      message: `أُنشئ الزبون ${name} (${slug}) بفئة ${plan} لمدة ${months} شهر`,
      details: { slug: slug.trim(), plan, months, isolation },
    });

    router.push(`/tenants/${tenant.slug}`);
  }

  return (
    <>
      <h1>زبون جديد</h1>
      <p className="muted">معالج إنشاء زبون: الهوية ← الاشتراك ← البنية ← المراجعة. لا تُنشأ أي منظمة/مشروع من هنا.</p>

      <div className="steps">
        {stepNames.map((s, i) => (
          <span key={s} className={`step-dot ${i === step ? 'current' : i < step ? 'done' : ''}`}>
            {i + 1}. {s}
          </span>
        ))}
      </div>

      {err ? <p className="notice error">{err}</p> : null}

      <section className="card">
        {step === 0 && (
          <div className="form">
            <h2>1) الهوية</h2>
            <label>اسم الزبون *
              <input value={name} onChange={(e) => onName(e.target.value)} placeholder="مطعم واحة" />
            </label>
            <label>Slug *
              <input dir="ltr" value={slug} onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} placeholder="waha" />
            </label>
            <label>نوع الموقع
              <select value={siteType} onChange={(e) => setSiteType(e.target.value)}>
                <option value="restaurant">مطعم / كافيه</option>
                <option value="store">متجر</option>
                <option value="website">موقع</option>
                <option value="other">أخرى</option>
              </select>
            </label>
            <label>الدومين
              <input dir="ltr" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="waha.example.com" />
            </label>
            <label>إيميل المالك *
              <input dir="ltr" type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} placeholder="owner@example.com" />
            </label>
            <label>هاتف الزبون *
              <input dir="ltr" value={ownerPhone} onChange={(e) => setOwnerPhone(e.target.value)} placeholder="+964 770 000 0000" />
            </label>
            <label>ملاحظات إدارية
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ملاحظات داخلية لا تظهر للزبون…" />
            </label>
          </div>
        )}

        {step === 1 && (
          <div className="form">
            <h2>2) الاشتراك</h2>
            <label>فئة الاشتراك
              <select value={plan} onChange={(e) => setPlan(e.target.value)}>
                <option value="basic">أساسية</option>
                <option value="standard">معيارية</option>
                <option value="premium">مميزة</option>
              </select>
            </label>
            <label>مدة الاشتراك (شهر)
              <select value={months} onChange={(e) => setMonths(Number(e.target.value))}>
                {[1, 3, 6, 12].map((m) => (
                  <option key={m} value={m}>{m} {m === 1 ? 'شهر' : 'أشهر'}</option>
                ))}
              </select>
            </label>
            <label>العزل
              <select value={isolation} onChange={(e) => setIsolation(e.target.value as 'siloed' | 'shared')}>
                <option value="siloed">معزول (siloed) — مشروع Supabase خاص بالزبون</option>
                <option value="shared">مشترك (shared)</option>
              </select>
            </label>
          </div>
        )}

        {step === 2 && (
          <div className="form">
            <h2>3) البنية</h2>
            <label>Project Ref
              <input dir="ltr" value={projectRef} onChange={(e) => setProjectRef(e.target.value)} placeholder="abcdefghijklmnopqrst" />
            </label>
            <label>Project URL
              <input dir="ltr" value={projectUrl} onChange={(e) => setProjectUrl(e.target.value)} placeholder="https://….supabase.co" />
            </label>
            <label>Storage Bucket
              <input dir="ltr" value={storageBucket} onChange={(e) => setStorageBucket(e.target.value)} placeholder="tenant-slug" />
            </label>
            <label>المستودع (Repo)
              <input dir="ltr" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="org/repo أو رابط" />
            </label>
            <label>المزود
              <input dir="ltr" value={provider} onChange={(e) => setProvider(e.target.value)} placeholder="supabase" />
            </label>
            <label>Endpoint
              <input dir="ltr" value={apiEndpoint} onChange={(e) => setApiEndpoint(e.target.value)} placeholder="https://…/rest/v1" />
            </label>
            <label>CDN
              <input dir="ltr" value={cdnUrl} onChange={(e) => setCdnUrl(e.target.value)} placeholder="https://cdn.example.com" />
            </label>
            <label>نوع نشر Cloudflare
              <select value={deployType} onChange={(e) => setDeployType(e.target.value)}>
                <option value="pages">Cloudflare Pages</option>
                <option value="worker">Cloudflare Worker (إيقاف الواجهة غير مدعوم بعد)</option>
              </select>
            </label>
            <label>اسم مشروع Cloudflare (لإيقاف الواجهة لاحقاً)
              <input dir="ltr" value={deployProject} onChange={(e) => setDeployProject(e.target.value)} placeholder="tenant-site" />
            </label>
            <label>رابط الموقع المنشور
              <input dir="ltr" value={deployUrl} onChange={(e) => setDeployUrl(e.target.value)} placeholder="https://tenant.pages.dev" />
            </label>
          </div>
        )}

        {step === 3 && (
          <div>
            <h2>4) المراجعة</h2>
            <dl className="kv">
              <dt>الاسم</dt><dd>{name}</dd>
              <dt>Slug</dt><dd dir="ltr">{slug}</dd>
              <dt>النوع / الدومين</dt><dd>{siteType}{domain ? <> · <span dir="ltr">{domain}</span></> : null}</dd>
              <dt>إيميل المالك</dt><dd dir="ltr">{ownerEmail}</dd>
              <dt>الهاتف</dt><dd dir="ltr">{ownerPhone}</dd>
              <dt>ملاحظات</dt><dd>{notes || '—'}</dd>
              <dt>الاشتراك</dt><dd>{plan} · {months} شهر · {isolation}</dd>
              <dt>البنية</dt>
              <dd dir="ltr">
                {projectRef || '—'}{projectUrl ? <> · {projectUrl}</> : null}
                {repoUrl ? <><br />repo: {repoUrl}</> : null}
                {provider ? <><br />provider: {provider}</> : null}
                {apiEndpoint ? <><br />endpoint: {apiEndpoint}</> : null}
                {cdnUrl ? <><br />cdn: {cdnUrl}</> : null}
                {storageBucket ? <><br />bucket: {storageBucket}</> : null}
              </dd>
            </dl>
          </div>
        )}

        <div className="row">
          {step > 0 ? (
            <button className="btn" onClick={() => { setStep(step - 1); setErr(null); }}>← السابق</button>
          ) : null}
          {step < 3 ? (
            <button
              className="btn primary"
              onClick={() => {
                const v = validateStep();
                if (v) setErr(v);
                else { setErr(null); setStep(step + 1); }
              }}
            >
              التالي →
            </button>
          ) : (
            <button className="btn primary" disabled={busy} onClick={() => void create()}>
              {busy ? 'جارٍ الإنشاء…' : 'إنشاء الزبون'}
            </button>
          )}
        </div>
      </section>
    </>
  );
}
