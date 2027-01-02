'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import {
  Activity, Bell, CircleAlert, CloudOff, LayoutDashboard, Lock, LogOut, Mail,
  MessageCircle, Moon, OctagonX, Search, ShieldAlert, Sun, TriangleAlert, UserPlus, Users, Wallet, X,
  type LucideIcon,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { daysLeft, fmtDate, fmtDateTime } from '@/lib/format';
import { Avatar, Brand, eventMeta } from '@/components/ui';
import { SearchPalette } from '@/components/SearchPalette';

export const LAST_SEEN_KEY = 'wahaa_hub_last_seen_events_at';

function useBellCount(isAdmin: boolean): [number, () => void] {
  const [count, setCount] = useState(0);
  const pathname = usePathname();

  const clear = useCallback(() => {
    localStorage.setItem(LAST_SEEN_KEY, new Date().toISOString());
    setCount(0);
  }, []);

  const refresh = useCallback(async () => {
    if (!isAdmin) return;
    if (pathname === '/events') {
      localStorage.setItem(LAST_SEEN_KEY, new Date().toISOString());
      setCount(0);
      return;
    }
    const since = localStorage.getItem(LAST_SEEN_KEY) ?? '1970-01-01T00:00:00Z';
    const { count: c } = await supabase().from('central_events').select('id', { count: 'exact', head: true }).gt('created_at', since);
    setCount(c ?? 0);
  }, [isAdmin, pathname]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 60_000); // يتحدث كل دقيقة
    return () => clearInterval(t);
  }, [refresh]);

  return [count, clear];
}

/* ─── إشعارات ذكية: مرتبة حسب الأهمية (عاجل ← تنبيهات ← آخر نشاط) ─── */
type NotifTone = 'red' | 'amber' | 'green' | 'sky' | 'violet';
interface NotifItem {
  id: string;
  tone: NotifTone;
  title: string;
  desc?: string;
  href: string;
  when?: string;
  tag?: string;
  waHref?: string;
}

/** رابط واتساب برسالة تذكير جاهزة للزبون (إن وُجد رقم هاتف). */
function remindWaHref(name: string, phone: string | null | undefined, endIso: string | null): string | undefined {
  const d = (phone ?? '').replace(/\D/g, '');
  if (!d) return undefined;
  const wa = d.startsWith('964') ? d : d.startsWith('0') ? `964${d.slice(1)}` : d;
  const text = `مرحباً ${name}،\nتذكير من منصة واحة: اشتراك موقعك ينتهي بتاريخ ${fmtDate(endIso)}.\nلتجنّب إيقاف الموقع، يرجى تجديد الاشتراك قبل هذا التاريخ.\nشكراً لثقتك بنا.`;
  return `https://wa.me/${wa}?text=${encodeURIComponent(text)}`;
}
interface NotifGroup {
  key: string;
  title: string;
  tone: NotifTone;
  Icon: LucideIcon;
  items: NotifItem[];
}

function notifTone(tone: string): NotifTone {
  if (tone === 'red') return 'red';
  if (tone === 'amber' || tone === 'orange') return 'amber';
  if (tone === 'green') return 'green';
  if (tone === 'violet') return 'violet';
  return 'sky';
}

const NAV = [
  { label: 'لوحة القيادة', href: '/', Icon: LayoutDashboard, desc: 'نظرة شاملة وجارتات المنصة' },
  { label: 'الزبائن', href: '/tenants', Icon: Users, desc: 'كل مواقع الزبائن وإدارتها' },
  { label: 'زبون جديد', href: '/new', Icon: UserPlus, desc: 'معالج من ٤ خطوات' },
  { label: 'الدفعات', href: '/payments', Icon: Wallet, desc: 'الفلوس والإيصالات' },
  { label: 'الأحداث', href: '/events', Icon: Activity, desc: 'سجل كل ما حدث' },
];

function isNavActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  if (href === '/tenants') return pathname.startsWith('/tenants');
  return pathname === href;
}

export default function Shell({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null); // null = جارٍ التحقق
  const pathname = usePathname();
  const router = useRouter();
  const [bell, clearBell] = useBellCount(isAdmin === true);
  const [trayOpen, setTrayOpen] = useState(false);
  const [notifGroups, setNotifGroups] = useState<NotifGroup[]>([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [todaySummary, setTodaySummary] = useState<{
    active: number; expSoon: number; blocked: number; suspended: number; lastRun?: string;
  } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  // قراءة الثيم المحفوظ (الحالة الافتراضية ليلية — تُضبط قبل الرسم بسطر بـ layout)
  useEffect(() => {
    if (document.documentElement.dataset.theme === 'light') setTheme('light');
  }, []);

  const toggleTheme = useCallback(() => {
    const root = document.documentElement;
    const nextLight = theme !== 'light';
    setTheme(nextLight ? 'light' : 'dark');
    root.classList.add('theme-anim');
    if (nextLight) root.dataset.theme = 'light';
    else delete root.dataset.theme;
    try {
      localStorage.setItem('wahaa_theme', nextLight ? 'light' : 'dark');
    } catch {
      /* التخزين اختياري */
    }
    setTimeout(() => root.classList.remove('theme-anim'), 420);
  }, [theme]);

  const themeBtn = (
    <button
      className="icon-btn"
      onClick={toggleTheme}
      title={theme === 'light' ? 'الثيم الليلي' : 'الثيم النهاري'}
      aria-label={theme === 'light' ? 'التبديل إلى الثيم الليلي' : 'التبديل إلى الثيم النهاري'}
    >
      {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  );

  // Ctrl+K (أو Ctrl+Shift+P) — فتح البحث الشامل من أي صفحة
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'p')) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const fetchNotifications = useCallback(async () => {
    const db = supabase();
    const [eRes, tRes] = await Promise.all([
      db.from('central_events').select('*, tenants(name, slug)').order('created_at', { ascending: false }).limit(12),
      db
        .from('tenants')
        .select('id, slug, name, stage, deploy_status, owner_phone, subscriptions(current_period_end)')
        .order('created_at', { ascending: false })
        .limit(500),
    ]);

    type TenantLite = {
      id: string; slug: string; name: string; stage: string; deploy_status: string; owner_phone: string | null;
      subscriptions?: { current_period_end?: string } | { current_period_end?: string }[] | null;
    };
    const tenants = (tRes.data ?? []) as unknown as TenantLite[];
    const subEnd = (t: TenantLite) => {
      const s = Array.isArray(t.subscriptions) ? t.subscriptions[0] : t.subscriptions;
      return s?.current_period_end ?? null;
    };

    // تدرّج الأهمية: حرجة (موقوف ← منتهي ← واجهة موقوفة) ثم تنبيهات الاشتراك ثم النشاط.
    // «منتهي» يُحسب من تاريخ انتهاء الاشتراك مباشرة حتى لو لم تتحدث المرحلة بعد بفحص التجديد اليومي.
    type Graded = NotifItem & { rank: number; left: number };
    const critical: Graded[] = [];
    const warn: Graded[] = [];
    for (const t of tenants) {
      const href = `/tenants/${t.slug}`;
      const left = daysLeft(subEnd(t));
      const leftKey = left ?? 9999;
      if (t.stage === 'blocked') {
        critical.push({
          id: `blocked-${t.id}`, tone: 'red', rank: 0, left: leftKey, tag: 'موقوف',
          title: `اشتراك موقوف: ${t.name}`,
          desc: left !== null && left < 0
            ? `انتهى منذ ${Math.abs(left)} يوم — جدّد الاشتراك من ملفه أو أوقف واجهته.`
            : 'افتح ملفه لتجديد الاشتراك أو إيقاف واجهته من كلودفلير.',
          href,
          waHref: remindWaHref(t.name, t.owner_phone, subEnd(t)),
        });
      } else if (left !== null && left < 0) {
        critical.push({
          id: `overdue-${t.id}`, tone: 'red', rank: 1, left: leftKey, tag: 'منتهي',
          title: `انتهى اشتراك ${t.name} منذ ${Math.abs(left)} يوم`,
          desc: 'سجّل دفعة بأقرب وقت، وإلا سيتوقف الموقع تلقائياً حسب إعدادات الأتمتة.',
          href,
          waHref: remindWaHref(t.name, t.owner_phone, subEnd(t)),
        });
      }
      if (t.deploy_status === 'stopped') {
        critical.push({
          id: `stopped-${t.id}`, tone: 'red', rank: 2, left: leftKey, tag: 'الموقع متوقف',
          title: `الموقع متوقف للصيانة: ${t.name}`,
          desc: 'الزوار يشوفون صفحة «تم الإيقاف لأغراض الصيانة» — فعّلها من ملفه عند الدفع.',
          href,
        });
      }
      if (left !== null && left >= 0 && left <= 7 && t.stage !== 'blocked') {
        warn.push({
          id: `warn-${t.id}`, tone: 'amber', rank: 0, left: leftKey,
          tag: left <= 3 ? 'تجديد عاجل' : 'اقترب التجديد',
          title: `ينتهي اشتراك ${t.name} ${left === 0 ? 'اليوم' : `بعد ${left} يوم`}`,
          desc: 'سجّل دفعة من ملفه قبل الانتهاء.',
          href,
          waHref: remindWaHref(t.name, t.owner_phone, subEnd(t)),
        });
      }
    }
    critical.sort((a, b) => a.rank - b.rank || a.left - b.left);
    warn.sort((a, b) => a.left - b.left);

    type EventLite = {
      id: string; type: string; message: string; created_at: string;
      tenants?: { name: string; slug: string } | null;
    };
    const activity: NotifItem[] = ((eRes.data ?? []) as unknown as EventLite[]).map((ev) => ({
      id: `ev-${ev.id}`,
      tone: notifTone(eventMeta(ev.type).tone),
      title: ev.message,
      desc: ev.tenants?.name ?? undefined,
      href: ev.tenants ? `/tenants/${ev.tenants.slug}` : '/events',
      when: fmtDateTime(ev.created_at),
    }));

    // ملخص اليوم: عدّادات حية + نتيجة آخر فحص إيقاف تلقائي
    const lastRunEv = ((eRes.data ?? []) as unknown as EventLite[]).find((ev) => ev.type === 'auto_pause_run');
    setTodaySummary({
      active: tenants.filter((t) => t.stage === 'active').length,
      expSoon: warn.length,
      blocked: tenants.filter((t) => t.stage === 'blocked').length,
      suspended: tenants.filter((t) => t.deploy_status === 'stopped').length,
      lastRun: lastRunEv ? `${lastRunEv.message} — ${fmtDateTime(lastRunEv.created_at)}` : undefined,
    });

    const groups: NotifGroup[] = [];
    if (critical.length) groups.push({ key: 'critical', title: 'حرجة — تحتاج إجراء فوري', tone: 'red', Icon: OctagonX, items: critical.slice(0, 8) });
    if (warn.length) groups.push({ key: 'warn', title: 'مواعيد التجديد القريبة', tone: 'amber', Icon: TriangleAlert, items: warn.slice(0, 6) });
    if (activity.length) groups.push({ key: 'activity', title: 'آخر النشاط', tone: 'sky', Icon: Activity, items: activity.slice(0, 8) });
    setNotifGroups(groups);
  }, []);

  useEffect(() => {
    if (!trayOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTrayOpen(false);
    };
    window.addEventListener('keydown', onKey);
    const t = setInterval(() => void fetchNotifications(), 60_000);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearInterval(t);
    };
  }, [trayOpen, fetchNotifications]);

  const checkAdmin = useCallback(async (u: User | null) => {
    if (!u) {
      setIsAdmin(null);
      return;
    }
    const { data } = await supabase().from('platform_admins').select('user_id').eq('user_id', u.id).maybeSingle();
    setIsAdmin(Boolean(data));
  }, []);

  useEffect(() => {
    let mounted = true;
    supabase()
      .auth.getUser()
      .then(async ({ data }) => {
        if (!mounted) return;
        setUser(data.user);
        await checkAdmin(data.user);
      });
    const { data: sub } = supabase().auth.onAuthStateChange(async (_evt, session) => {
      if (!mounted) return;
      setUser(session?.user ?? null);
      await checkAdmin(session?.user ?? null);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [checkAdmin]);

  async function logout() {
    await supabase().auth.signOut();
    router.push('/');
  }

  // ── غير مسجل: شاشة الدخول ──
  if (!user) return <AuthBlock />;

  // ── مسجل لكن التحقق جارٍ ──
  if (isAdmin === null) {
    return (
      <main className="center-page">
        <div style={{ textAlign: 'center' }}>
          <span className="spin lg dark" style={{ display: 'inline-block' }} />
          <p className="muted" style={{ marginTop: 14 }}>جارٍ التحقق من الصلاحيات…</p>
        </div>
      </main>
    );
  }

  // ── حساب عادي ليس مدير منصة ──
  if (!isAdmin) {
    return (
      <main className="center-page">
        <div className="card narrow" style={{ padding: 30 }}>
          <span className="modal-ic danger" style={{ margin: '0 auto 13px' }}><ShieldAlert /></span>
          <h1 style={{ fontSize: 21 }}>هذا الحساب ليس مديراً</h1>
          <p className="muted">
            الحساب <b dir="ltr" style={{ color: 'var(--text)' }}>{user.email}</b> مسجّل دخوله،
            لكنه ليس مديراً لمنصة واحة — لذا لا يمكنه فتح لوحة التحكم.
          </p>
          <p className="muted small">سجّل بحساب مدير المنصة، أو اطلب من المدير إضافتك إلى قائمة المديرين.</p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn" onClick={() => void checkAdmin(user)}>تحديث الصلاحية</button>
            <button className="btn btn-ghost" onClick={() => void logout()}>تسجيل الخروج</button>
          </div>
        </div>
      </main>
    );
  }

  async function toggleTray() {
    if (trayOpen) {
      setTrayOpen(false);
      return;
    }
    setTrayOpen(true);
    setNotifLoading(true);
    await fetchNotifications();
    setNotifLoading(false);
    clearBell();
  }

  const bellBtn = (
    <span className="notif-wrap">
      <button
        type="button"
        className="icon-btn"
        onClick={() => void toggleTray()}
        title="الإشعارات الذكية — مرتبة حسب الأهمية"
        aria-label="الإشعارات الذكية"
        aria-haspopup="dialog"
        aria-expanded={trayOpen}
      >
        <Bell />
        {bell > 0 ? <span className="bell-badge">{bell}</span> : null}
      </button>
      {trayOpen ? (
        <>
          <span className="notif-overlay" onClick={() => setTrayOpen(false)} />
          <span className="notif-pop" role="dialog" aria-label="الإشعارات الذكية">
            <span className="notif-head">
              <span>
                <b>الإشعارات الذكية</b>
                <span className="notif-sub"><span className="live-dot" /> مرتبة حسب الأهمية — عاجل أولاً</span>
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTrayOpen(false)} aria-label="إغلاق الإشعارات">
                <X size={16} />
              </button>
            </span>
            {todaySummary ? (
              <span className="notif-summary">
                <span className="notif-summary-head">ملخص اليوم</span>
                <span className="notif-summary-grid">
                  <span><b>{todaySummary.active}</b> اشتراك فعّال</span>
                  <span><b>{todaySummary.expSoon}</b> ينتهي خلال أسبوع</span>
                  <span><b>{todaySummary.blocked}</b> موقوف</span>
                  <span><b>{todaySummary.suspended}</b> موقع متوقف</span>
                </span>
                {todaySummary.lastRun ? <span className="notif-summary-run">{todaySummary.lastRun}</span> : null}
              </span>
            ) : null}
            {notifLoading && notifGroups.length === 0 ? (
              <span className="notif-empty"><span className="spin dark" /> جارٍ جلب الإشعارات…</span>
            ) : notifGroups.length === 0 ? (
              <span className="notif-empty">ما أكو شي يحتاج متابعة الآن — المنصة هادئة.</span>
            ) : (
              notifGroups.map((g) => (
                <span key={g.key} className="notif-group">
                  <span className={`notif-group-title ${g.tone}`}><g.Icon size={14} /> {g.title}</span>
                  {g.items.map((it) => (
                    <span key={it.id} className="notif-row">
                      <Link href={it.href} className="notif-item" onClick={() => setTrayOpen(false)}>
                        <span className={`notif-ic ${it.tone}`}><g.Icon /></span>
                        <span className="notif-body">
                          <span className="notif-title">{it.title}{it.tag ? <span className={`notif-tag ${it.tone}`}>{it.tag}</span> : null}</span>
                          {it.desc ? <span className="notif-desc">{it.desc}</span> : null}
                          {it.when ? <span className="notif-when">{it.when}</span> : null}
                        </span>
                      </Link>
                      {it.waHref ? (
                        <a className="notif-wa" href={it.waHref} target="_blank" rel="noreferrer" title="إرسال تذكير تجديد عبر واتساب — الرسالة مكتوبة وجاهزة">
                          <MessageCircle size={15} /> إرسال
                        </a>
                      ) : null}
                    </span>
                  ))}
                </span>
              ))
            )}
            <Link href="/events" className="notif-foot" onClick={() => setTrayOpen(false)}>
              فتح سجل الأحداث الكامل
            </Link>
          </span>
        </>
      ) : null}
    </span>
  );

  return (
    <div className="app-frame">
      {/* ── قائمة جانبية (ديسكتوب) ── */}
      <aside className="sidebar">
        <Link href="/" className="brand-block" aria-label="منصة واحة — لوحة القيادة">
          <Brand />
        </Link>
        <div className="side-label">التنقل الرئيسي</div>
        <nav className="side-nav">
          <button type="button" className="palette-btn" onClick={() => setPaletteOpen(true)}>
            <Search /> البحث الشامل
            <span className="palette-kbd" dir="ltr">Ctrl K</span>
          </button>
          {NAV.map(({ label, href, Icon, desc }) => (
            <Link key={href} href={href} className={isNavActive(pathname, href) ? 'active' : undefined} title={desc}>
              <Icon />
              <span className="nav-txt">
                <span>{label}</span>
                <span className="nav-desc">{desc}</span>
              </span>
            </Link>
          ))}
        </nav>
        <div className="side-foot">
          <div className="side-user">
            <Avatar name={user.email ?? 'مدير'} size="sm" />
            <div className="who">
              <b>مدير المنصة</b>
              <span dir="ltr">{user.email}</span>
            </div>
            {bellBtn}
            {themeBtn}
            <button className="icon-btn" onClick={() => void logout()} title="تسجيل الخروج" aria-label="تسجيل الخروج">
              <LogOut />
            </button>
          </div>
        </div>
      </aside>

      {/* ── عمود المحتوى ── */}
      <div className="main-col">
        <header className="mobile-topbar">
          <Link href="/" className="brand-block" style={{ padding: 0 }} aria-label="منصة واحة">
            <Brand size={38} />
          </Link>
          <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
            <button className="icon-btn" onClick={() => setPaletteOpen(true)} title="البحث الشامل" aria-label="البحث الشامل">
              <Search size={18} />
            </button>
            {themeBtn}
            {bellBtn}
          </span>
        </header>
        <main className="page-wrap">{children}</main>
      </div>

      {/* ── شريط سفلي (تليفون) ── */}
      <div className="bottom-nav">
        <nav>
          {NAV.map(({ label, href, Icon }) => (
            <Link key={href} href={href} className={isNavActive(pathname, href) ? 'active' : undefined}>
              <Icon />
              {label}
            </Link>
          ))}
        </nav>
      </div>
      {isAdmin && <SearchPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />}
    </div>
  );
}

function AuthBlock() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (mode === 'register') {
        const { error } = await supabase().auth.signUp({ email: email.trim(), password });
        if (error) throw error;
        setMsg('تم إنشاء الحساب بنجاح. إن لم تفتح اللوحة تلقائياً، سجّل الدخول من تبويب «دخول».');
      } else {
        const { error } = await supabase().auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'حدث خطأ');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="center-page">
      <div className="auth-card">
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <Brand size={68} />
        </div>
        <h1>مرحباً بك في واحة</h1>
        <p className="muted" style={{ marginBottom: 0 }}>
          الكونسول المركزي لكل مواقع الزبائن — سجّل بحساب مدير المنصة للمتابعة.
        </p>

        <div className="auth-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setMsg(null); }}>
            دخول
          </button>
          <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'active' : ''} onClick={() => { setMode('register'); setMsg(null); }}>
            إنشاء حساب
          </button>
        </div>

        <form onSubmit={submit} className="auth-form">
          <div className="field">
            <span className="lbl"><Mail /> البريد الإلكتروني</span>
            <input
              ref={inputRef}
              type="email"
              required
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@example.com"
              autoComplete="email"
            />
            <span className="hint">إيميل حساب مدير منصة واحة فقط.</span>
          </div>
          <div className="field">
            <span className="lbl"><Lock /> كلمة المرور</span>
            <input
              type="password"
              required
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
            <span className="hint">كلمة مرور حساب المدير — الحسابات العادية ما تكدر تفتح اللوحة.</span>
          </div>
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
            {busy ? <><span className="spin" /> جارٍ العمل…</> : mode === 'register' ? 'إنشاء الحساب' : 'دخول إلى اللوحة'}
          </button>
          {msg ? (
            <p className="notice" style={{ marginBottom: 0 }}>
              {msg.includes('success') || msg.includes('تم') ? <ShieldAlert style={{ display: 'none' }} /> : <TriangleAlert />}
              <span>{msg}</span>
            </p>
          ) : null}
        </form>

        <p className="small faint" style={{ marginTop: 18, marginBottom: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          <CircleAlert size={13} /> دخول الإدارة فقط — حسابات الزبائن لا تُفتح من هنا
        </p>
      </div>
    </main>
  );
}
