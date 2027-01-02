'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import {
  Activity, Bell, CircleAlert, LayoutDashboard, Lock, LogOut, Mail,
  ShieldAlert, TriangleAlert, UserPlus, Users, Wallet,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Avatar, Brand } from '@/components/ui';

export const LAST_SEEN_KEY = 'wahaa_hub_last_seen_events_at';

function useBellCount(isAdmin: boolean): number {
  const [count, setCount] = useState(0);
  const pathname = usePathname();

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

  return count;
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
  const bell = useBellCount(isAdmin === true);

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

  const bellBtn = (
    <Link href="/events" className="icon-btn" title="الإشعارات — أحداث جديدة منذ آخر زيارة" aria-label="الإشعارات">
      <Bell />
      {bell > 0 ? <span className="bell-badge">{bell}</span> : null}
    </Link>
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
          {bellBtn}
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
