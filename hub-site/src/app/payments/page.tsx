'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Banknote, CircleAlert, Eye, Receipt, Search, Wallet } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { openProof } from '@/lib/actions';
import { fmtDate, fmtIQD, monthStartISO } from '@/lib/format';
import { methodLabels, type PaymentTx } from '@/lib/types';
import { Avatar, EmptyState, PageHead } from '@/components/ui';

export default function PaymentsPage() {
  const [payments, setPayments] = useState<PaymentTx[]>([]);
  const [search, setSearch] = useState('');
  const [method, setMethod] = useState('all');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase()
      .from('payment_transactions')
      .select('*, tenants(name, slug)')
      .order('paid_at', { ascending: false });
    if (error) setErr(error.message);
    setPayments((data ?? []) as unknown as PaymentTx[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (method !== 'all' && p.method !== method) return false;
      if (!q) return true;
      const hay = `${p.tenants?.name ?? ''} ${p.tenants?.slug ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [payments, search, method]);

  const methodCounts = useMemo(() => {
    const c: Record<string, number> = { all: payments.length };
    for (const p of payments) c[p.method] = (c[p.method] ?? 0) + 1;
    return c;
  }, [payments]);

  const monthTotal = useMemo(
    () => payments.filter((p) => p.paid_at >= monthStartISO()).reduce((s, p) => s + Number(p.amount), 0),
    [payments],
  );
  const allTotal = useMemo(() => payments.reduce((s, p) => s + Number(p.amount), 0), [payments]);

  return (
    <>
      <PageHead
        title="الدفعات"
        desc="كل معاملات الزبائن المسجلة يدوياً — الإيصالات تُفتح برابط آمن مؤقت للإدارة فقط."
      />
      {err ? <p className="notice error"><CircleAlert /><span>{err}</span></p> : null}

      <div className="kpis">
        <div className="kpi-card">
          <span className="kpi-ic gold"><Banknote /></span>
          <div>
            <div className="kpi-num" style={{ fontSize: 20 }}>{fmtIQD(monthTotal)}</div>
            <div className="kpi-label">دفعات هذا الشهر</div>
            <div className="kpi-sub">دينار عراقي</div>
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-ic green"><Wallet /></span>
          <div>
            <div className="kpi-num" style={{ fontSize: 20 }}>{fmtIQD(allTotal)}</div>
            <div className="kpi-label">الإجمالي الكلي</div>
            <div className="kpi-sub">منذ بداية المنصة</div>
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-ic sky"><Receipt /></span>
          <div>
            <div className="kpi-num">{payments.length}</div>
            <div className="kpi-label">عدد المعاملات</div>
            <div className="kpi-sub">{filtered.length} معروضة بالفلتر الحالي</div>
          </div>
        </div>
      </div>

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
