'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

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

  // ── غير مسجل: بلوك الهوية في الصفحة الرئيسية ──
  if (!user) return <AuthBlock />;

  // ── مسجل لكن التحقق جارٍ ──
  if (isAdmin === null) {
    return (
      <main className="center-page">
        <p>جارٍ التحقق من الصلاحيات…</p>
      </main>
    );
  }

  // ── حساب عادي ليس مدير منصة ──
  if (!isAdmin) {
    return (
      <main className="center-page">
        <div className="card narrow">
          <h1>غير مدير</h1>
          <p>
            الحساب <b dir="ltr">{user.email}</b> مسجل دخوله لكنه ليس مديراً لمنصة واحة،
            لذا لا يمكنه فتح الكونسول المركزي.
          </p>
          <p className="muted">غيّر الحساب إلى حساب مدير المنصة، أو اطلب من مدير المنصة إضافتك إلى platform_admins.</p>
          <div className="row">
            <button className="btn" onClick={() => void checkAdmin(user)}>
              تحديث الصلاحية
            </button>
            <button className="btn ghost" onClick={() => void logout()}>
              تسجيل الخروج
            </button>
          </div>
        </div>
      </main>
    );
  }

  const nav: [string, string][] = [
    ['لوحة القيادة', '/'],
    ['الزبائن', '/tenants'],
    ['زبون جديد', '/new'],
    ['الدفعات', '/payments'],
    ['الأحداث', '/events'],
  ];

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link href="/" className="brand">
          منصة واحة <span>Hub</span>
        </Link>
        <nav className="main-nav">
          {nav.map(([label, href]) => (
            <Link key={href} href={href} className={pathname === href ? 'active' : undefined}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="topbar-side">
          <Link href="/events" className="bell" title="الإشعارات — أحداث جديدة منذ آخر زيارة" aria-label="الإشعارات">
            🔔
            {bell > 0 ? <span className="bell-badge">{bell}</span> : null}
          </Link>
          <span className="muted small" dir="ltr">
            {user.email}
          </span>
          <button className="btn small ghost" onClick={() => void logout()}>
            خروج
          </button>
        </div>
      </header>
      <main className="page">{children}</main>
    </div>
  );
}

function AuthBlock() {
  const [mode, setMode] = useState<'login' | 'register'>('register');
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
      <div className="card narrow">
        <h1 className="brand-title">منصة واحة</h1>
        <p className="muted">الكونسول المركزي لكل مواقع الزبائن — سجّل بحساب مدير المنصة للمتابعة.</p>
        <div className="tabs">
          <button type="button" className={mode === 'register' ? 'tab active' : 'tab'} onClick={() => setMode('register')}>
            إنشاء حساب
          </button>
          <button type="button" className={mode === 'login' ? 'tab active' : 'tab'} onClick={() => setMode('login')}>
            دخول
          </button>
        </div>
        <form onSubmit={submit} className="form">
          <label>
            البريد الإلكتروني
            <input
              ref={inputRef}
              type="email"
              required
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@example.com"
            />
          </label>
          <label>
            كلمة المرور
            <input
              type="password"
              required
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </label>
          <button className="btn primary" disabled={busy}>
            {busy ? 'جارٍ العمل…' : mode === 'register' ? 'إنشاء حساب' : 'دخول'}
          </button>
          {msg ? <p className="notice">{msg}</p> : null}
        </form>
      </div>
    </main>
  );
}
