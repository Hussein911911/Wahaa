'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { openProof } from '@/lib/actions';
import { fmtDate, fmtIQD, monthStartISO } from '@/lib/format';
import { methodLabels, type PaymentTx } from '@/lib/types';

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

  const monthTotal = useMemo(
    () => payments.filter((p) => p.paid_at >= monthStartISO()).reduce((s, p) => s + Number(p.amount), 0),
    [payments],
  );
  const allTotal = useMemo(() => payments.reduce((s, p) => s + Number(p.amount), 0), [payments]);

  return (
    <>
      <h1>الدفعات</h1>
      <p className="muted">كل معاملات الزبائن وإيصالاتها (عرض الإيصال برابط موقّع للإدارة فقط)</p>
      {err ? <p className="notice error">{err}</p> : null}

      <div className="kpis">
        <div className="kpi"><div className="label">إجمالي دفعات الشهر (دينار)</div><div className="value money">{fmtIQD(monthTotal)}</div></div>
        <div className="kpi"><div className="label">الإجمالي الكلي (دينار)</div><div className="value money">{fmtIQD(allTotal)}</div></div>
        <div className="kpi"><div className="label">عدد المعاملات</div><div className="value">{payments.length}</div></div>
      </div>

      <div className="filters" style={{ gridTemplateColumns: '2fr 1fr' }}>
        <input type="search" placeholder="بحث باسم الزبون أو slug…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={method} onChange={(e) => setMethod(e.target.value)} aria-label="فلترة بطريقة الدفع">
          <option value="all">كل طرق الدفع</option>
          {(Object.entries(methodLabels) as [string, string][]).map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
      </div>

      <section className="card">
        {loading ? <p className="muted">جارٍ التحميل…</p> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>الزبون</th><th>التاريخ</th><th>المبلغ</th><th>الطريقة</th><th>الإيصال</th><th>ملاحظات</th></tr></thead>
              <tbody>
                {filtered.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.tenants ? (
                        <Link href={`/tenants/${p.tenants.slug}`}>{p.tenants.name}</Link>
                      ) : '—'}{' '}
                      {p.tenants ? <span className="muted small" dir="ltr">({p.tenants.slug})</span> : null}
                    </td>
                    <td>{fmtDate(p.paid_at)}</td>
                    <td>{fmtIQD(Number(p.amount))}</td>
                    <td>{methodLabels[p.method] ?? p.method}</td>
                    <td>
                      {p.proof_path ? (
                        <button className="btn small" onClick={() => void openProof(p.proof_path!).catch((e) => setErr(String(e)))}>
                          عرض الإيصال{p.proof_name ? ` (${p.proof_name})` : ''}
                        </button>
                      ) : <span className="muted">بدون إيصال</span>}
                    </td>
                    <td>{p.notes ?? '—'}</td>
                  </tr>
                ))}
                {filtered.length === 0 ? <tr><td colSpan={6} className="muted">لا معاملات مطابقة.</td></tr> : null}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
