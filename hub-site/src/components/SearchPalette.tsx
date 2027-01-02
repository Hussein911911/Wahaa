'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CalendarClock, Search, Users, Wallet, type LucideIcon } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fmtDate, fmtIQD } from '@/lib/format';
import { eventMeta } from '@/components/ui';

type TenantRow = { name: string; slug: string };
type PayRow = { amount: number; paid_at: string; tenants: TenantRow | TenantRow[] | null };
type EvRow = { id: string; event_type: string; created_at: string; tenants: TenantRow | TenantRow[] | null };
type PaletteItem = { key: string; href: string; title: string; sub: string; Icon: LucideIcon };
type Group = { title: string; items: PaletteItem[] };

function tenantOf(r: { tenants: TenantRow | TenantRow[] | null }): TenantRow | null {
  return Array.isArray(r.tenants) ? (r.tenants[0] ?? null) : r.tenants;
}

/** بحث شامل Ctrl+K: زبائن + دفعات + أحداث (يبحث لقب-2+ أحرف، نتائج مجمعة). */
export function SearchPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [pays, setPays] = useState<PayRow[]>([]);
  const [evs, setEvs] = useState<EvRow[]>([]);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setTenants([]);
    setPays([]);
    setEvs([]);
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    return () => clearTimeout(t);
  }, [open]);

  const run = useCallback(async (term: string) => {
    const v = term.trim();
    if (v.length < 2) {
      setTenants([]);
      setPays([]);
      setEvs([]);
      return;
    }
    setBusy(true);
    const like = `%${v}%`;
    const db = supabase();
    const [tRes, pRes, eRes] = await Promise.all([
      db.from('tenants').select('name, slug').or(`name.ilike.${like},slug.ilike.${like}`).limit(8),
      db.from('payment_transactions').select('amount, paid_at, tenants(name, slug)').or(`notes.ilike.${like}`).order('paid_at', { ascending: false }).limit(8),
      db.from('central_events').select('id, event_type, created_at, tenants(name, slug)').order('created_at', { ascending: false }).limit(40),
    ]);
    setTenants((tRes.data ?? []) as TenantRow[]);
    setPays((pRes.data ?? []) as PayRow[]);
    setEvs(((eRes.data ?? []) as EvRow[]).filter((e) => {
      const t = tenantOf(e);
      return (t?.name ?? '').includes(v) || (t?.slug ?? '').toLowerCase().includes(v.toLowerCase());
    }).slice(0, 6));
    setBusy(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => void run(q), 250);
    return () => clearTimeout(t);
  }, [q, open, run]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const groups: Group[] = [
    {
      title: 'الزبائن',
      items: tenants.map((t) => ({ key: `t-${t.slug}`, href: `/tenants/${t.slug}`, title: t.name, sub: t.slug, Icon: Users })),
    },
    {
      title: 'الدفعات',
      items: pays.map((p, i) => {
        const t = tenantOf(p);
        return {
          key: `p-${i}`,
          href: t ? `/tenants/${t.slug}` : '/payments',
          title: `${t?.name ?? 'دفعة'} — ${fmtIQD(Number(p.amount))}`,
          sub: fmtDate(p.paid_at),
          Icon: Wallet,
        };
      }),
    },
    {
      title: 'الأحداث',
      items: evs.map((e) => {
        const t = tenantOf(e);
        return {
          key: `e-${e.id}`,
          href: t ? `/tenants/${t.slug}` : '/events',
          title: `${eventMeta(e.event_type).label} — ${t?.name ?? ''}`,
          sub: fmtDate(e.created_at),
          Icon: CalendarClock,
        };
      }),
    },
  ].filter((g) => g.items.length > 0);

  return (
    <div className="palette-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label="البحث الشامل">
      <div className="palette" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Search />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ابحث باسم الزبون، الرابط، أو ملاحظة دفعة…"
            aria-label="ابحث بالزبائن والدفعات والأحداث"
          />
        </div>
        {q.trim().length < 2 ? (
          <p className="muted small" style={{ margin: '14px 4px 0' }}>
            اكتب حرفين على الأقل — سنبحث لك بالزبائن والدفعات والأحداث دفعة وحدة.
          </p>
        ) : busy ? (
          <p className="muted small" style={{ margin: '14px 4px 0' }}>جارٍ البحث…</p>
        ) : groups.length === 0 ? (
          <p className="muted small" style={{ margin: '14px 4px 0' }}>لا نتائج لـ «{q.trim()}».</p>
        ) : (
          groups.map((g) => (
            <div key={g.title}>
              <div className="palette-group-title">{g.title} ({g.items.length})</div>
              {g.items.map((it) => (
                <Link key={it.key} href={it.href} className="palette-item" onClick={onClose}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                    <it.Icon size={16} className="faint" />
                    <span>
                      <b>{it.title}</b>
                      <span className="faint small" style={{ display: 'block' }}>{it.sub}</span>
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          ))
        )}
        <p className="faint small" style={{ margin: '14px 4px 0' }}>
          <span className="palette-kbd" dir="ltr">Esc</span> للإغلاق · <span className="palette-kbd" dir="ltr">Ctrl K</span> للفتح
        </p>
      </div>
    </div>
  );
}
