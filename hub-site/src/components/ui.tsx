'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  Activity, Banknote, CalendarClock, Cloud, CloudOff, Info, OctagonX, Pause, PencilLine, Play,
  RefreshCw, ShieldCheck, TriangleAlert, UserPlus, X, Zap,
  type LucideIcon,
} from 'lucide-react';
import { daysLeft, fmtDate } from '@/lib/format';
import { stageLabels, type CentralEvent, type Stage } from '@/lib/types';

/* ─── شعار واحة (نخلة بخط نظيف) ─── */
export function LogoMark({ size = 46 }: { size?: number }) {
  const r = Math.round(size * 0.3);
  return (
    <span
      className="logo-mark"
      style={{ width: size, height: size, borderRadius: r }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 48 48" width={size * 0.72} height={size * 0.72} fill="none" aria-hidden="true">
        <circle cx="34.5" cy="13" r="3.4" fill="#e8edf0" />
        <path
          d="M24 41c-.4-6.5.4-11.8 3-16.5M27 24.5c-4.5-1-8.8-.4-12.5 2M27 24.5c-3.8-2.8-8.2-3.6-12.8-2.2M27 24.5c-1.6-4.3-4.9-7.4-9.4-8.8M27 24.5c.8-4.6 3-8.3 6.8-10.6M27 24.5c3.2-3.4 7.3-5 11.8-4.6M27 24.5c4.6-1.2 9.2-.4 13 2.8"
          stroke="#ffffff"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M16 41.5c4 1.6 8 2.2 12 1.6M22 44.2c2.4.7 4.8.7 7.2 0"
          stroke="#9fb0bc"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

export function Brand({ size = 46 }: { size?: number }) {
  return (
    <>
      <LogoMark size={size} />
      <span className="brand-txt">
        <span className="brand-name">منصة واحة</span>
        <span className="brand-sub" dir="ltr">WAHA HUB</span>
      </span>
    </>
  );
}

/* ─── أفاتار بحرف أول الزبون ─── */
const AV_COLORS = ['#059669', '#b45309', '#0284c7', '#e11d48', '#7c3aed', '#0d9488', '#d97706', '#2563eb'];
export function Avatar({ name, size }: { name: string; size?: 'sm' | 'lg' }) {
  const ch = (name?.trim()[0] ?? 'و').toUpperCase();
  const code = [...(name ?? '')].reduce((a, c) => a + c.charCodeAt(0), 0);
  const bg = AV_COLORS[code % AV_COLORS.length];
  return (
    <span className={`avatar${size ? ` ${size}` : ''}`} style={{ background: `linear-gradient(140deg, ${bg}, ${bg}b8)` }} aria-hidden="true">
      {ch}
    </span>
  );
}

/* ─── شارات الحالة ─── */
export function StageBadge({ stage }: { stage: Stage | string }) {
  return (
    <span className={`badge b-${stage}`}>
      <span className="dot" />
      {stageLabels[stage as Stage] ?? stage}
    </span>
  );
}

export function DeployBadge({ status }: { status: 'live' | 'stopped' | string | null | undefined }) {
  return status === 'stopped' ? (
    <span className="badge b-blocked"><span className="dot" />الموقع متوقف للصيانة</span>
  ) : (
    <span className="badge b-active"><span className="dot" />الموقع يعمل</span>
  );
}

export function ProjectBadge({ status }: { status: 'running' | 'paused' | string | null | undefined }) {
  return status === 'paused' ? (
    <span className="badge b-paused"><span className="dot" />قاعدة البيانات متوقفة</span>
  ) : (
    <span className="badge b-active"><span className="dot" />قاعدة البيانات تعمل</span>
  );
}

/* ─── عدّاد الأيام المتبقية ─── */
export function DaysPill({ iso, emptyText = 'بدون اشتراك' }: { iso?: string | null; emptyText?: string }) {
  const left = daysLeft(iso);
  if (iso == null || left === null) return <span className="days-pill" style={{ background: 'var(--surface3)', color: 'var(--muted)' }}>{emptyText}</span>;
  if (left > 7) return <span className="days-pill ok">باقي {left} يوم</span>;
  if (left > 3) return <span className="days-pill warn">باقي {left} أيام</span>;
  if (left > 0) return <span className="days-pill danger">باقي {left} {left === 1 ? 'يوم' : 'أيام'} — عاجل</span>;
  if (left === 0) return <span className="days-pill over">ينتهي اليوم</span>;
  return <span className="days-pill over">منتهي منذ {Math.abs(left)} يوم</span>;
}

/* ─── شريط تقدّم الفترة ─── */
export function PeriodProgress({ start, end }: { start?: string | null; end?: string | null }) {
  if (!start || !end) return null;
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  const now = Date.now();
  const pct = Math.min(100, Math.max(0, ((now - s) / (e - s)) * 100));
  const left = daysLeft(end) ?? 0;
  const tone = left <= 3 ? 'danger' : left <= 7 ? 'warn' : '';
  return (
    <div>
      <div className="row between flush" style={{ marginBottom: 7 }}>
        <span className="small muted">تقدّم الفترة الحالية ({Math.round(pct)}%)</span>
        <DaysPill iso={end} />
      </div>
      <div className="progress" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div className={`progress-fill ${tone}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="small faint" style={{ marginTop: 6, marginBottom: 0 }}>
        من {fmtDate(start)} إلى {fmtDate(end)}
      </p>
    </div>
  );
}

/* ─── نوع الحدث: عنوان عربي + أيقونة ─── */
interface EventMeta { label: string; Icon: LucideIcon; tone: string }
const EVENT_META: Record<string, EventMeta> = {
  tenant_created: { label: 'إنشاء زبون', Icon: UserPlus, tone: 'green' },
  payment_recorded: { label: 'تسجيل دفعة', Icon: Banknote, tone: 'green' },
  renewed: { label: 'تجديد اشتراك', Icon: RefreshCw, tone: 'teal' },
  blocked: { label: 'إيقاف اشتراك', Icon: OctagonX, tone: 'red' },
  unblocked: { label: 'إعادة تفعيل اشتراك', Icon: ShieldCheck, tone: 'green' },
  warn_7d: { label: 'تنبيه قبل ٧ أيام', Icon: TriangleAlert, tone: 'amber' },
  warn_3d: { label: 'تنبيه قبل ٣ أيام', Icon: TriangleAlert, tone: 'orange' },
  project_paused: { label: 'إيقاف قاعدة البيانات', Icon: Pause, tone: 'violet' },
  project_restored: { label: 'استعادة قاعدة البيانات', Icon: Play, tone: 'green' },
  deploy_stopped: { label: 'إيقاف الموقع', Icon: CloudOff, tone: 'orange' },
  deploy_restored: { label: 'إعادة تشغيل الموقع', Icon: Cloud, tone: 'green' },
  tenant_updated: { label: 'تعديل بيانات', Icon: PencilLine, tone: '' },
  billing_cycle: { label: 'فحص التجديد اليومي', Icon: CalendarClock, tone: 'sky' },
  auto_pause_run: { label: 'فحص إيقاف تلقائي', Icon: Zap, tone: 'amber' },
  cloudflare_linked: { label: 'ربط كلودفلير', Icon: Cloud, tone: 'green' },
};

export function eventMeta(type: string): EventMeta {
  return EVENT_META[type] ?? { label: type, Icon: Activity, tone: '' };
}

export function TimelineItem({ ev, showTenant = true }: { ev: CentralEvent; showTenant?: boolean }) {
  const m = eventMeta(ev.type);
  const Icon = m.Icon;
  return (
    <div className="tl-item">
      <span className={`tl-ic ${m.tone}`}><Icon /></span>
      <div className="tl-body">
        <div className="tl-msg">{ev.message}</div>
        <div className="tl-meta">
          <span>{new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ev.created_at))}</span>
          <span className="badge" style={{ fontSize: 11, padding: '1px 8px' }}>{m.label}</span>
          {showTenant && ev.tenants ? (
            <Link href={`/tenants/${ev.tenants.slug}`}>{ev.tenants.name}</Link>
          ) : null}
        </div>
        {ev.details && Object.keys(ev.details).length > 0 ? (
          <details className="tl-details">
            <summary>تفاصيل الحدث</summary>
            <pre dir="ltr">{JSON.stringify(ev.details, null, 2)}</pre>
          </details>
        ) : null}
      </div>
    </div>
  );
}

/* ─── عنوان صفحة ─── */
export function PageHead({ title, desc, children }: { title: string; desc?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {desc ? <p className="desc">{desc}</p> : null}
      </div>
      {children ? <div className="page-actions">{children}</div> : null}
    </div>
  );
}

/* ─── حالة فارغة ─── */
export function EmptyState({ icon: Icon, title, hint, children }: { icon: LucideIcon; title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="e-ic"><Icon /></span>
      <b>{title}</b>
      {hint ? <p style={{ marginBottom: 12 }}>{hint}</p> : null}
      {children}
    </div>
  );
}

/* ─── مودال تأكيد ─── */
export function ConfirmModal({
  open, danger, icon: Icon, title, body, confirmLabel, busy, onConfirm, onCancel,
}: {
  open: boolean;
  danger?: boolean;
  icon: LucideIcon;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <span className={`modal-ic${danger ? ' danger' : ''}`}><Icon /></span>
        <h2 style={{ marginBottom: 8 }}>{title}</h2>
        <div className="muted" style={{ fontSize: 14, lineHeight: 1.8 }}>{body}</div>
        <div className="row" style={{ justifyContent: 'center', marginTop: 20 }}>
          <button className={`btn ${danger ? 'btn-danger-solid' : 'btn-primary'}`} disabled={busy} onClick={onConfirm}>
            {busy ? <span className="spin" /> : null}
            {confirmLabel}
          </button>
          <button className="btn btn-ghost" disabled={busy} onClick={onCancel}>
            <X size={16} /> إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── أيقونة نوع الموقع ─── */
import { Globe, LayoutGrid, Store, UtensilsCrossed } from 'lucide-react';
export function siteTypeIcon(t: string | null | undefined): LucideIcon {
  switch (t) {
    case 'restaurant': return UtensilsCrossed;
    case 'store': return Store;
    case 'website': return Globe;
    default: return LayoutGrid;
  }
}

/* ─── رقم متحرك: يعدّ من القيمة السابقة للجديدة بحركة ناعمة ─── */
export function AnimatedNumber({
  value,
  format = (n) => Math.round(n).toLocaleString('en-US'),
  duration = 900,
}: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
}) {
  const [display, setDisplay] = useState(0);
  const prev = useRef(0);
  const raf = useRef<number | null>(null);

  useEffect(() => {
    const from = prev.current;
    const to = value;
    if (from === to) {
      setDisplay(to);
      return;
    }
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(from + (to - from) * eased);
      if (p < 1) {
        raf.current = requestAnimationFrame(tick);
      } else {
        prev.current = to;
      }
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
      prev.current = to;
    };
  }, [value, duration]);

  return <>{format(display)}</>;
}

/* ─── بطاقة رقم رئيسية بعدّاد متحرك ─── */
export function KpiCard({
  icon: Icon,
  tone = 'green',
  value,
  format,
  label,
  sub,
  hint,
}: {
  icon: LucideIcon;
  tone?: 'green' | 'gold' | 'red' | 'sky';
  value: number;
  format?: (n: number) => string;
  label: string;
  sub?: string;
  hint?: string;
}) {
  return (
    <div className="kpi-card rise">
      <span className={`kpi-ic ${tone}`}><Icon /></span>
      <div>
        <div className="kpi-num">
          <AnimatedNumber value={value} format={format} />
        </div>
        <div className="kpi-label">{label}</div>
        {sub ? <div className="kpi-sub">{sub}</div> : null}
        {hint ? <div className="kpi-sub" style={{ color: 'var(--gold)' }}>{hint}</div> : null}
      </div>
    </div>
  );
}

/* ─── صندوق شرح: يوضح معنى قسم أو خطوة بلغة بسيطة ─── */
export function InfoNote({
  title,
  children,
  tone = 'gold',
}: {
  title?: string;
  children: ReactNode;
  tone?: 'gold' | 'green' | 'red' | 'info';
}) {
  return (
    <div className={`info-note ${tone}`}>
      <Info />
      <div>
        {title ? <b>{title}</b> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}

/* ─── شريط تقدّم الفترة فقط (بلا نص) — لبطاقات الزبائن ─── */
export function PeriodBar({ start, end }: { start?: string | null; end?: string | null }) {
  if (!start || !end) return null;
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return null;
  const pct = Math.min(100, Math.max(0, ((Date.now() - s) / (e - s)) * 100));
  const left = daysLeft(end) ?? 0;
  const tone = left <= 3 ? 'danger' : left <= 7 ? 'warn' : '';
  return (
    <div className="progress" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} title={`تقدّم فترة الاشتراك ${Math.round(pct)}٪`}>
      <div className={`progress-fill ${tone}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/* ─── جارت أعمدة عمودية (أشهر / أيام) ─── */
export interface BarPoint {
  label: string;
  value: number;
  title?: string;
  color?: string;
}

export function BarChart({
  data,
  formatValue = (v) => Math.round(v).toLocaleString('en-US'),
  emptyText = 'لا بيانات بعد بهذه الفترة',
  height = 168,
}: {
  data: BarPoint[];
  formatValue?: (v: number) => string;
  emptyText?: string;
  height?: number;
}) {
  const max = Math.max(0, ...data.map((d) => d.value));
  if (data.length === 0 || max === 0) {
    return (
      <div className="chart-empty" style={{ minHeight: height }}>
        <p className="muted" style={{ margin: 0 }}>{emptyText}</p>
      </div>
    );
  }
  return (
    <div className="bar-chart" style={{ height }} role="img" aria-label="مخطط أعمدة">
      {data.map((d, i) => {
        const pct = Math.max(3, (d.value / max) * 100);
        return (
          <div className="bar-col" key={`${d.label}-${i}`}>
            <span className="bar-val">{formatValue(d.value)}</span>
            <div className="bar-track">
              <div
                className="bar-fill"
                title={d.title ?? `${d.label}: ${formatValue(d.value)}`}
                style={{
                  height: `${pct}%`,
                  animationDelay: `${i * 80}ms`,
                  ...(d.color ? { background: `linear-gradient(180deg, ${d.color}, ${d.color}99)` } : {}),
                }}
              />
            </div>
            <span className="bar-lbl">{d.label}</span>
          </div>
        );
      })}
    </div>
  );
}

/* ─── جارت دائري (توزيع نسب) ─── */
export interface DonutSlice {
  label: string;
  value: number;
  color: string;
  hint?: string;
}

export function DonutChart({
  data,
  centerTop,
  centerBottom,
  formatValue = (v) => Math.round(v).toLocaleString('en-US'),
}: {
  data: DonutSlice[];
  centerTop: string;
  centerBottom?: string;
  formatValue?: (v: number) => string;
}) {
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  const size = 168;
  const r = 80;
  const C = 2 * Math.PI * r;
  let acc = 0;
  const segments = data
    .filter((d) => d.value > 0)
    .map((d) => {
      const frac = total > 0 ? d.value / total : 0;
      const seg = { ...d, frac, start: acc };
      acc += frac;
      return seg;
    });

  return (
    <div className="donut-wrap">
      <div className="donut-box" style={{ width: size, height: size }}>
        <svg viewBox="0 0 200 200" width={size} height={size} className="donut-svg" role="img" aria-label="مخطط دائري">
          <circle cx="100" cy="100" r={r} fill="none" stroke="var(--surface3)" strokeWidth="26" />
          {segments.map((s, i) => (
            <circle
              key={`${s.label}-${i}`}
              cx="100"
              cy="100"
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth="26"
              strokeDasharray={`${Math.max(0, s.frac * C - 3)} ${C}`}
              strokeDashoffset={-s.start * C}
              transform="rotate(-90 100 100)"
              style={{ animationDelay: `${i * 120}ms` }}
              className="donut-seg"
            >
              <title>{`${s.label}: ${formatValue(s.value)}`}</title>
            </circle>
          ))}
        </svg>
        <div className="donut-center">
          <b>{centerTop}</b>
          {centerBottom ? <span>{centerBottom}</span> : null}
        </div>
      </div>
      <div className="legend-list">
        {data.map((d, i) => {
          const pct = total > 0 ? Math.round((Math.max(0, d.value) / total) * 100) : 0;
          return (
            <div className="legend-row" key={`${d.label}-${i}`}>
              <span className="legend-dot" style={{ background: d.color }} />
              <span className="legend-lbl">
                {d.label}
                {d.hint ? <span className="legend-hint">{d.hint}</span> : null}
              </span>
              <span className="legend-val">
                {formatValue(d.value)} <span className="faint">({pct}٪)</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ─── أشرطة أفقية مصنّفة (حسب النوع / الفئة / الطريقة) ─── */
export interface HBarPoint {
  label: string;
  value: number;
  color?: string;
  hint?: string;
}

export function HBarChart({
  data,
  formatValue = (v) => Math.round(v).toLocaleString('en-US'),
}: {
  data: HBarPoint[];
  formatValue?: (v: number) => string;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const t = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(t);
  }, []);
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  return (
    <div className="hbar-list">
      {data.map((d, i) => {
        const pct = (Math.max(0, d.value) / max) * 100;
        const share = total > 0 ? Math.round((Math.max(0, d.value) / total) * 100) : 0;
        return (
          <div className="hbar-row" key={`${d.label}-${i}`}>
            <span className="hbar-lbl">
              {d.label}
              {d.hint ? <span className="hbar-hint">{d.hint}</span> : null}
            </span>
            <span className="hbar-track">
              <span
                className="hbar-fill"
                style={{
                  width: mounted ? `${pct}%` : '0%',
                  transitionDelay: `${i * 90}ms`,
                  ...(d.color ? { background: `linear-gradient(90deg, ${d.color}cc, ${d.color})` } : {}),
                }}
              />
            </span>
            <span className="hbar-val">
              {formatValue(d.value)} <span className="faint">({share}٪)</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}
