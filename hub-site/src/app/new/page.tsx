'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft, ArrowRight, Check, CircleAlert, ClipboardCheck, CreditCard,
  Server, TriangleAlert, User, UserPlus,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { callProjectApi, type CfProjectOption } from '@/lib/actions';
import { addMonths, fmtDate, slugify } from '@/lib/format';
import { PageHead } from '@/components/ui';

const STEPS = [
  { label: 'الهوية', Icon: User },
  { label: 'الاشتراك', Icon: CreditCard },
  { label: 'البنية والنشر', Icon: Server },
  { label: 'المراجعة', Icon: ClipboardCheck },
];

const STEP_DESC = [
  'نسجّل بهالخطوة منو الزبون وشلون تتواصل وياه — هاي البيانات الأساسية.',
  'نحدد فئة اشتراكه ومدته الأولى ونوع عزل مشروع قاعدة بياناته.',
  'معلومات بنية الموقع اختيارية وتكدر تكملها لاحقاً — أهم شي اسم مشروع Cloudflare حتى يشتغل زر «إيقاف الواجهة».',
  'راجع كلشي قبل الإنشاء — الناقص والمهم يبين بقائمة التحقق أدناه.',
];

function F({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="lbl">{label}</span>
      {children}
      {hint ? <span className="hint">{hint}</span> : null}
    </label>
  );
}

function ReviewCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card" style={{ marginBottom: 14 }}>
      <h3 style={{ color: 'var(--gold)', marginBottom: 10 }}>{title}</h3>
      {children}
    </section>
  );
}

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
  const [cfProjects, setCfProjects] = useState<CfProjectOption[]>([]);

  // جلب مشاريع Cloudflare الحقيقية لمنتقي اسم المشروع (إن كان الربط مكتملاً)
  useEffect(() => {
    callProjectApi({ action: 'cf_projects' })
      .then((res) => {
        if (res.ok && Array.isArray(res.projects)) setCfProjects(res.projects);
      })
      .catch(() => undefined);
  }, []);

  const emptyToNull = (v: string) => (v.trim() === '' ? null : v.trim());

  function onName(v: string) {
    setName(v);
    if (!slugTouched) setSlug(slugify(v));
  }

  function validateStep(): string | null {
    if (step === 0) {
      if (!name.trim()) return 'اسم الزبون مطلوب.';
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug.trim()))
        return 'الرابط (slug) فارغ أو غير صالح — اكتب الاسم أولاً ليُولّد تلقائياً، أو اكتبه بالإنجليزية (أحرف صغيرة وأرقام وشرطات).';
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
    // احتياطي: إن بقي الرابط فارغاً (اسم برموز فقط) يُولّد تلقائياً حتى لا يفشل الإنشاء
    const finalSlug = slug.trim() || slugify(name) || `customer-${Date.now().toString(36)}`;

    const { data: tenant, error: tErr } = await db
      .from('tenants')
      .insert({
        slug: finalSlug,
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
      setErr(tErr.message.includes('duplicate') || tErr.message.includes('unique') ? 'هذا الرابط (slug) مستخدم من قبل — اختر slugاً آخر.' : tErr.message);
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
      message: `أُنشئ الزبون ${name} (${finalSlug}) بفئة ${plan} لمدة ${months} شهر`,
      details: { slug: finalSlug, plan, months, isolation },
    });

    router.push(`/tenants/${tenant.slug}`);
  }

  const kv = (rows: [string, ReactNode][]) => (
    <dl className="kv2">
      {rows.map(([k, v], i) => (
        <div key={i} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  );
  const dash = (v: string) => (v.trim() !== '' ? v : <span className="faint">—</span>);
  const periodEndPreview = fmtDate(addMonths(new Date(), months).toISOString());
  const readiness: { ok: boolean; text: string }[] = [
    {
      ok: name.trim() !== '' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug.trim()) && ownerEmail.trim() !== '' && ownerPhone.trim() !== '',
      text: 'الهوية والتواصل مكتملة (الاسم، الرابط، الإيميل، الهاتف) — وهي الحقول المطلوبة الوحيدة.',
    },
    {
      ok: true,
      text: `الاشتراك الأول: فئة ${plan} لمدة ${months} ${months === 1 ? 'شهر' : 'أشهر'} — ينتهي بتاريخ ${periodEndPreview}.`,
    },
    {
      ok: deployProject.trim() !== '',
      text: deployProject.trim() !== ''
        ? `اسم مشروع Cloudflare مضبوط (${deployProject.trim()}) — زر «إيقاف الواجهة» رح يشتغل لهذا الزبون.`
        : 'تنبيه: بدون اسم مشروع Cloudflare، زر «إيقاف الواجهة» ما رح يشتغل — تكدر تضيفه لاحقاً من «تعديل البيانات» بملف الزبون.',
    },
    {
      ok: deployUrl.trim() !== '',
      text: deployUrl.trim() !== ''
        ? 'رابط الموقع المنشور مضبوط — يبين بملف الزبون كزر «فتح الموقع».'
        : 'رابط الموقع المنشور فارغ (اختياري) — أضفه لاحقاً من تعديل البيانات.',
    },
    {
      ok: projectRef.trim() !== '',
      text: projectRef.trim() !== ''
        ? 'معرف مشروع Supabase مضبوط — يحتاجه زر إيقاف الداتابيس لاحقاً.'
        : 'معرف مشروع Supabase فارغ (اختياري للتوثيق) — يُحتاج فقط لزر إيقاف الداتابيس الفيزيائي.',
    },
  ];

  return (
    <>
      <PageHead
        title="إضافة زبون جديد"
        desc="أربع خطوات بسيطة. هذا يضيف سجل الزبون بالهب فقط — لا تُنشأ أي منظمة أو مشروع جديد من هنا (المشاريع تُبنى يدوياً بجلسة تشغيل منفصلة)."
      />

      {err ? <p className="notice error"><CircleAlert /><span>{err}</span></p> : null}

      <div className="stepper" aria-label="خطوات الإضافة">
        {STEPS.map(({ label, Icon }, i) => (
          <div key={label} style={{ display: 'contents' }}>
            {i > 0 ? <div className={`step-line${i <= step ? ' done' : ''}`} /> : null}
            <div className={`step-item${i === step ? ' current' : i < step ? ' done' : ''}`}>
              <span className="step-ic">{i < step ? <Check /> : <Icon />}</span>
              <span className="s-lbl">{label}</span>
            </div>
          </div>
        ))}
      </div>

      <p className="small faint" style={{ marginTop: -6, marginBottom: 16 }}>
        الخطوة {step + 1} من ٤ — <b style={{ color: 'var(--text)' }}>{STEPS[step].label}</b>: {STEP_DESC[step]}
      </p>

      <section className="card">
        {step === 0 && (
          <>
            <h2>١) هوية الزبون وتواصله</h2>
            <div className="form-grid">
              <F label="اسم الزبون *" hint="الاسم التجاري كما يعرفه الناس — يظهر بكل صفحة بالهب.">
                <input value={name} onChange={(e) => onName(e.target.value)} placeholder="مثال: مطعم واحة" />
              </F>
              <F label="الرابط (Slug) — يُولّد تلقائياً" hint="رابط صفحة الزبون داخل الهب فقط — يُولّد تلقائياً من الاسم حتى لو كان عربياً، فما تحتاج تكتبه أبداً. عدّله فقط إن أردت رابطاً خاصاً.">
                <input dir="ltr" value={slug} onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} placeholder="waha" />
              </F>
              <F label="نوع الموقع" hint="يساعد على تصنيف الزبائن بالجارتات بلوحة القيادة.">
                <select value={siteType} onChange={(e) => setSiteType(e.target.value)}>
                  <option value="restaurant">مطعم / كافيه</option>
                  <option value="store">متجر</option>
                  <option value="website">موقع عام</option>
                  <option value="other">أخرى</option>
                </select>
              </F>
              <F label="الدومين" hint="اختياري — اتركه فارغاً إن لم يوجد دومين بعد (سنتكفي برابط pages.dev).">
                <input dir="ltr" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="waha.example.com" />
              </F>
              <F label="إيميل المالك *" hint="يُنشأ لهذا الإيميل سجل «مالك» بملف الزبون تلقائياً عند الإنشاء.">
                <input dir="ltr" type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} placeholder="owner@example.com" />
              </F>
              <F label="هاتف الزبون *" hint="للتواصل معه بخصوص الاشتراك وتذكير الدفع.">
                <input dir="ltr" value={ownerPhone} onChange={(e) => setOwnerPhone(e.target.value)} placeholder="+964 770 000 0000" />
              </F>
              <label className="field" style={{ gridColumn: '1 / -1' }}>
                <span className="lbl">ملاحظات إدارية</span>
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ملاحظات داخلية لا تظهر للزبون أبداً…" />
                <span className="hint">أي ملاحظة داخلية تحتاج تتذكرها عن هذا الزبون — ما تظهر له أبداً.</span>
              </label>
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <h2>٢) الاشتراك والعزل</h2>
            <div className="form-grid">
              <F label="فئة الاشتراك" hint="تظهر بقائمة الزبائن — لا يوجد دفع إلكتروني، التجديد يدوي من ملف الزبون.">
                <select value={plan} onChange={(e) => setPlan(e.target.value)}>
                  <option value="basic">أساسية</option>
                  <option value="standard">معيارية</option>
                  <option value="premium">مميزة</option>
                </select>
              </F>
              <F label="مدة الاشتراك الأولى" hint="تُحسب من تاريخ اليوم. دورة الفوترة تنبّهك قبل الانتهاء بأسبوع وبثلاثة أيام.">
                <select value={months} onChange={(e) => setMonths(Number(e.target.value))}>
                  {[1, 3, 6, 12].map((m) => (
                    <option key={m} value={m}>{m} {m === 1 ? 'شهر' : 'أشهر'}</option>
                  ))}
                </select>
              </F>
              <F label="نوع العزل" hint="المعتمد عندك: معزول — لكل زبون مشروع Supabase وريبو ونشر خاص به. المشترك للتجمعات الصغيرة فقط.">
                <select value={isolation} onChange={(e) => setIsolation(e.target.value as 'siloed' | 'shared')}>
                  <option value="siloed">معزول (siloed) — مشروع خاص بالزبون</option>
                  <option value="shared">مشترك (shared)</option>
                </select>
              </F>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h2>٣) البنية والنشر</h2>
            <p className="muted small" style={{ marginBottom: 14 }}>
              كل الحقول هنا <b>اختيارية</b> — تكدر تعبّيها هسه أو لاحقاً من «تعديل البيانات» بملف الزبون.
              الاستثناء الوحيد: اسم مشروع Cloudflare — بدونه زر «إيقاف الواجهة» ما يشتغل.
            </p>

            <h3 style={{ color: 'var(--gold)' }}>مشروع قاعدة البيانات — Supabase (اختياري للتوثيق)</h3>
            <div className="form-grid">
              <F label="Project Ref" hint="معرف مشروع سوبربيس مال الزبون (20 حرفاً).">
                <input dir="ltr" value={projectRef} onChange={(e) => setProjectRef(e.target.value)} placeholder="abcdefghijklmnopqrst" />
              </F>
              <F label="Project URL" hint="رابط مشروع الزبون على supabase.co.">
                <input dir="ltr" value={projectUrl} onChange={(e) => setProjectUrl(e.target.value)} placeholder="https://….supabase.co" />
              </F>
              <F label="Storage Bucket" hint="اسم باكت ملفات الزبون إن وجد.">
                <input dir="ltr" value={storageBucket} onChange={(e) => setStorageBucket(e.target.value)} placeholder="tenant-slug" />
              </F>
              <F label="مستودع الكود (Repo)" hint="رابط كود موقع الزبون على GitHub.">
                <input dir="ltr" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="org/repo أو رابط كامل" />
              </F>
              <F label="المزوّد" hint="غالباً supabase.">
                <input dir="ltr" value={provider} onChange={(e) => setProvider(e.target.value)} placeholder="supabase" />
              </F>
              <F label="API Endpoint" hint="نقطة نهاية API الخاصة بمشروع الزبون.">
                <input dir="ltr" value={apiEndpoint} onChange={(e) => setApiEndpoint(e.target.value)} placeholder="https://…/rest/v1" />
              </F>
              <F label="CDN" hint="رابط شبكة توصيل موقع الزبون إن وجدت.">
                <input dir="ltr" value={cdnUrl} onChange={(e) => setCdnUrl(e.target.value)} placeholder="https://cdn.example.com" />
              </F>
            </div>

            <h3 style={{ color: 'var(--gold)', marginTop: 24 }}>النشر على Cloudflare — لزر إيقاف الواجهة لاحقاً</h3>
            <div className="form-grid">
              <F label="نوع نشر Cloudflare" hint="مواقع الزبائن (مطاعم، متاجر، صيدليات) تُنشر على Pages عادة.">
                <select value={deployType} onChange={(e) => setDeployType(e.target.value)}>
                  <option value="pages">Cloudflare Pages</option>
                  <option value="worker">Cloudflare Worker (إيقاف الواجهة غير مدعوم بعد)</option>
                </select>
              </F>
              {cfProjects.length > 0 ? (
                <F label="اسم مشروع Cloudflare" hint="اختر من مشاريع Pages الحقيقية بحسابك — الاسم والرابط يُملآن تلقائياً حتى ما يصير غلط إملائي.">
                  <select
                    value={deployProject}
                    onChange={(e) => {
                      const name = e.target.value;
                      setDeployProject(name);
                      const proj = cfProjects.find((p) => p.name === name);
                      if (proj?.url) setDeployUrl(proj.url);
                    }}
                  >
                    <option value="">— اختر مشروع Pages —</option>
                    {[...new Set([deployProject, ...cfProjects.map((p) => p.name)])]
                      .filter(Boolean)
                      .map((n) => (
                        <option key={n} value={n}>{n}</option>
                      ))}
                  </select>
                </F>
              ) : (
                <F label="اسم مشروع Cloudflare" hint="الاسم بالضبط كما هو بلوحة Cloudflare (مثلاً: waha-site). هذا ما يبحث عنه زر الإيقاف. (أكمل «ربط كلودفلير» بلوحة القيادة حتى تظهر هنا قائمة المشاريع الحقيقية.)">
                  <input dir="ltr" value={deployProject} onChange={(e) => setDeployProject(e.target.value)} placeholder="tenant-site" />
                </F>
              )}
              <F label="رابط الموقع المنشور" hint="الرابط الحي اللي يفتحه زوار الموقع (pages.dev أو دومين الزبون).">
                <input dir="ltr" value={deployUrl} onChange={(e) => setDeployUrl(e.target.value)} placeholder="https://tenant.pages.dev" />
              </F>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h2>٤) مراجعة قبل الإنشاء</h2>
            <p className="muted small" style={{ marginBottom: 14 }}>راجع كل شيء — تكدر ترجع لأي خطوة بالزر «السابق». القائمة أدناه تختصر لك شنو مكتمل وشنو ناقص قبل ما تدوس «إنشاء الزبون».</p>

            <section className="card" style={{ marginBottom: 14 }}>
              <h3 style={{ color: 'var(--gold)', marginBottom: 10 }}>قائمة التحقق قبل الإنشاء</h3>
              <ul className="check-list">
                {readiness.map((r, i) => (
                  <li key={i}>
                    {r.ok ? <Check className="ok" /> : <TriangleAlert className="warn" />}
                    <span>{r.text}</span>
                  </li>
                ))}
              </ul>
            </section>

            <ReviewCard title="الهوية والتواصل">
              {kv([
                ['الاسم', dash(name)],
                ['الرابط (slug)', <span dir="ltr">{dash(slug.trim() !== '' ? slug : slugify(name))}</span>],
                ['النوع / الدومين', <>{siteType}{domain.trim() ? <> · <span dir="ltr">{domain}</span></> : null}</>],
                ['إيميل المالك', <span dir="ltr">{dash(ownerEmail)}</span>],
                ['الهاتف', <span dir="ltr">{dash(ownerPhone)}</span>],
                ['ملاحظات', dash(notes)],
              ])}
            </ReviewCard>
            <ReviewCard title="الاشتراك">
              {kv([
                ['الفئة والمدة', `${plan} · ${months} ${months === 1 ? 'شهر' : 'أشهر'}`],
                ['نوع العزل', isolation === 'siloed' ? 'معزول (مشروع خاص)' : 'مشترك'],
              ])}
            </ReviewCard>
            <ReviewCard title="البنية والنشر">
              {kv([
                ['مشروع Supabase', <span dir="ltr">{dash(projectRef)}</span>],
                ['رابط المشروع', <span dir="ltr">{dash(projectUrl)}</span>],
                ['المستودع', <span dir="ltr">{dash(repoUrl)}</span>],
                ['المزوّد', <span dir="ltr">{dash(provider)}</span>],
                ['نشر Cloudflare', <>{deployType === 'worker' ? 'Worker' : 'Pages'}{deployProject.trim() ? <> · <span dir="ltr">{deployProject}</span></> : ' · <span className="faint">بدون اسم مشروع (زر الإيقاف لن يعمل بعد)</span>'}</>],
                ['رابط الموقع', <span dir="ltr">{dash(deployUrl)}</span>],
              ])}
            </ReviewCard>
          </>
        )}

        <div className="row between" style={{ marginTop: 20 }}>
          <div className="row flush">
            {step > 0 ? (
              <button className="btn" onClick={() => { setStep(step - 1); setErr(null); }}>
                <ArrowRight size={16} /> السابق
              </button>
            ) : null}
          </div>
          {step < 3 ? (
            <button
              className="btn btn-primary btn-lg"
              onClick={() => {
                const v = validateStep();
                if (v) setErr(v);
                else { setErr(null); setStep(step + 1); }
              }}
            >
              التالي <ArrowLeft size={16} />
            </button>
          ) : (
            <button className="btn btn-primary btn-lg" disabled={busy} onClick={() => void create()}>
              {busy ? <><span className="spin" /> جارٍ الإنشاء…</> : <><UserPlus /> إنشاء الزبون</>}
            </button>
          )}
        </div>
      </section>
    </>
  );
}
