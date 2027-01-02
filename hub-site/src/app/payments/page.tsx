'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Banknote, CircleAlert, Eye, Receipt, RefreshCw, Search, Wallet } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { openProof } from '@/lib/actions';
import { fmtCompactIQD, fmtDate, fmtDateTime, fmtIQD, revenueByMonth } from '@/lib/format';
import { methodLabels, type PaymentTx } from '@/lib/types';
import { Avatar, BarChart, DonutChart, EmptyState, InfoNote, KpiCard, PageHead } from '@/components/ui';

const METHOD_COLORS: Record<string, string> = {
  cash: '#34d399',
  bank_transfer: '#60a5fa',
  card: '#d9b26a',
  other: '#a78bfa',
};

export default function PaymentsPage() {
  const [payments, setPayments] = useState<PaymentTx[]>([]);
  const [search, setSearch] = useState('');
  const [method, setMethod] = useState('all');
  const [period, setPeriod] = useState('all');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const { data, error } = await supabase()
      .from('payment_transactions')
      .select('*, tenants(name, slug)')
      .order('paid_at', { ascending: false });
    if (error) setErr(error.message);
    setPayments((data ?? []) as unknown as PaymentTx[]);
    setLastUpdated(new Date());
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(true), 60_000);
    return () => clearInterval(t);
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (method !== 'all' && p.method !== method) return false;
      if (period !== 'all') {
        const t = new Date(p.paid_at).getTime();
        const now = new Date();
        let from = 0;
        if (period === 'today') from = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        else if (period === '7d') from = Date.now() - 7 * 86_400_000;
        else if (period === '30d') from = Date.now() - 30 * 86_400_000;
        else if (period === 'month') from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
        if (!(t >= from)) return false;
      }
      if (!q) return true;
      const hay = `${p.tenants?.name ?? ''} ${p.tenants?.slug ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [payments, search, method, period]);

  const methodCounts = useMemo(() => {
    const c: Record<string, number> = { all: payments.length };
    for (const p of payments) c[p.method] = (c[p.method] ?? 0) + 1;
    return c;
  }, [payments]);

  const monthly = useMemo(() => revenueByMonth(payments, 6), [payments]);
  const monthTotal = monthly[monthly.length - 1]?.value ?? 0;
  const allTotal = useMemo(() => payments.reduce((s, p) => s + Number(p.amount), 0), [payments]);
  const total6 = monthly.reduce((s, m) => s + m.value, 0);

  const methodDonut = useMemo(
    () =>
      (Object.entries(methodLabels) as [string, string][]).map(([k, l]) => ({
        label: l,
        value: payments.filter((p) => p.method === k).reduce((s, p) => s + Number(p.amount), 0),
        color: METHOD_COLORS[k] ?? '#a3b8a9',
        hint: `${methodCounts[k] ?? 0} دفعة`,
      })),
    [payments, methodCounts],
  );

  return (
    <>
      <PageHead
        title="الدفعات"
        desc="كل معاملات الزبائن المسجلة يدوياً — الإيصالات تُفتح برابط آمن مؤقت للإدارة فقط. الدفعة تسجّلها من ملف الزبون (تبويب «الدفعات والتجديد») وهي تجدد اشتراكه تلقائياً."
      >
        <button className="btn" disabled={loading} onClick={() => void load(true)} title="جلب آخر الدفعات الآن">
          <RefreshCw size={16} className={loading ? 'rotating' : undefined} /> تحديث
        </button>
      </PageHead>

      <p className="small faint" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: -8, marginBottom: 14 }}>
        <span className="live-dot" /> بيانات حية — تتحدث تلقائياً كل دقيقة
        {lastUpdated ? <>· آخر تحديث {fmtDateTime(lastUpdated.toISOString())}</> : null}
      </p>

      {err ? <p className="notice error"><CircleAlert /><span>{err}</span></p> : null}

      <div className="kpis">
        <KpiCard icon={Banknote} tone="gold" value={monthTotal} format={(n) => fmtIQD(Math.round(n))} label="دفعات هذا الشهر" sub="دينار عراقي" />
        <KpiCard icon={Wallet} tone="green" value={allTotal} format={(n) => fmtIQD(Math.round(n))} label="الإجمالي الكلي" sub="منذ بداية المنصة" />
        <KpiCard icon={Receipt} tone="sky" value={payments.length} label="عدد المعاملات" sub={`${filtered.length} معروضة بالفلتر الحالي`} />
      </div>

      <div className="charts-grid">
        <section className="card rise">
          <div className="card-head">
            <div>
              <h2><Banknote style={{ color: 'var(--gold)' }} /> الدفعات — آخر ٦ أشهر</h2>
              <p className="sub">كل عمود = مجموع مبالغ دفعات هذاك الشهر. العمود الأخير = الشهر الحالي.</p>
            </div>
          </div>
          <BarChart
            data={monthly.map((m) => ({
              label: m.label,
              value: m.value,
              title: `${m.title}: ${fmtIQD(m.value)} (${m.count} دفعة)`,
            }))}
            formatValue={(v) => fmtCompactIQD(v)}
            emptyText="لا دفعات مسجلة بعد — ستظهر هنا أعمدة الأشهر فور تسجيل أول دفعة."
          />
          <p className="chart-foot">مجموع آخر ٦ أشهر: <b style={{ color: 'var(--green)' }}>{fmtIQD(total6)}</b></p>
        </section>

        <section className="card rise" style={{ animationDelay: '90ms' }}>
          <div className="card-head">
            <div>
              <h2><Wallet /> الدفعات حسب طريقة الدفع</h2>
              <p className="sub">شنو أكثر طريقة يستخدموها زبائنك؟ نقداً، تحويل، بطاقة…</p>
            </div>
          </div>
          <DonutChart
            data={methodDonut}
            centerTop={fmtCompactIQD(allTotal)}
            centerBottom="مجموع المبالغ (د.ع)"
          />
          <p className="chart-foot">الأرقام بالمبالغ بالدينار، وعدد الدفعات مكتوب تحت اسم كل طريقة.</p>
        </section>
      </div>

      <InfoNote tone="info" title="شلون تقرأ هاي الصفحة؟">
        الأرقام بالأعلى ملخّص سريع، والجارتات توضح الاتجاه: شگدّ دخلت فلوس كل شهر وبأي طريقة.
        أما القائمة أدناه فهي كل دفعة على حدة — ابحث باسم الزبون أو فلتر بطريقة الدفع للوصول لأي دفعة بسرعة.
      </InfoNote>

      <div className="filters-bar">
        <div className="search-box">
          <Search />
          <input
            type="search"
            placeholder="ابحث باسم الزبون أو الرابط…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="بحث الدفعات"
          />
        </div>
        <select value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="فلترة بالفترة الزمنية">
          <option value="all">كل الفترة</option>
          <option value="today">اليوم</option>
          <option value="7d">آخر ٧ أيام</option>
          <option value="30d">آخر ٣٠ يوم</option>
          <option value="month">هذا الشهر</option>
        </select>
      </div>
      <div className="chips" style={{ marginBottom: 18 }} role="tablist" aria-label="فلترة بطريقة الدفع">
        <button type="button" className={`chip${method === 'all' ? ' active' : ''}`} onClick={() => setMethod('all')}>
          كل الطرق <span className="cnt">{methodCounts.all}</span>
        </button>
        {(Object.entries(methodLabels) as [string, string][]).map(([v, l]) => (
          <button key={v} type="button" className={`chip${method === v ? ' active' : ''}`} onClick={() => setMethod(v)}>
            {l} <span className="cnt">{methodCounts[v] ?? 0}</span>
          </button>
        ))}
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>قائمة الدفعات</h2>
            <p className="sub">من الأحدث للأقدم — اضغط «الإيصال» لعرض صورة الإثبات إن وجدت.</p>
          </div>
        </div>
        {loading ? (
          <p className="muted">جارٍ تحميل الدفعات…</p>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title="لا دفعات مطابقة"
            hint={payments.length === 0 ? 'لم تُسجّل أي دفعة بعد — سجّلها من ملف الزبون (تبويب «الدفعات والتجديد»).' : 'جرّب تغيير البحث أو الفلتر.'}
          />
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {filtered.map((p) => (
              <div className="tx-row" key={p.id}>
                {p.tenants ? <Avatar name={p.tenants.name} size="sm" /> : null}
                <div style={{ minWidth: 0 }}>
                  {p.tenants ? (
                    <Link href={`/tenants/${p.tenants.slug}`} style={{ fontWeight: 800, color: 'var(--text)' }}>{p.tenants.name}</Link>
                  ) : (
                    <span className="muted">زبون محذوف</span>
                  )}
                  <div className="small faint">
                    {fmtDate(p.paid_at)}
                    {p.notes ? <> · {p.notes}</> : null}
                  </div>
                </div>
                <span className="badge">{methodLabels[p.method] ?? p.method}</span>
                <span style={{ flex: 1 }} />
                <span className="tx-amount">{fmtIQD(Number(p.amount))}</span>
                {p.proof_path ? (
                  <button
                    className="btn btn-sm"
                    onClick={() => void openProof(p.proof_path!).catch((e) => setErr(String(e)))}
                    title={p.proof_name ?? undefined}
                  >
                    <Eye size={15} /> الإيصال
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
  );
}
