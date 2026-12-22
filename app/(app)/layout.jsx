'use client';
import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { useSession, canManage } from '@/lib/session';
import { sb } from '@/lib/db';
import { initials } from '@/components/ui';
import Icon from '@/components/Icon';
import { LightboxProvider } from '@/components/Lightbox';
import { HOME, NAV, sectionOf } from '@/lib/nav';

export default function WorkspaceLayout({ children }) {
  const { loading, user, profile } = useSession();
  const router = useRouter();
  const path = usePathname();
  const [theme, setTheme] = useState('light');
  const [navOpen, setNavOpen] = useState(false);
  // Which sections stand open. Remembered the way the theme already is, so the
  // rail looks the same on the next visit.
  const [closedPath, setClosedPath] = useState(null);
  const [open, setOpen] = useState([]);

  useEffect(() => {
    try {
      const mode = localStorage.getItem('cos-theme') === 'dark' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', mode);
      setTheme(mode);
    } catch { /* retain the initial theme */ }
    try {
      const kept = JSON.parse(localStorage.getItem('cos-nav') || 'null');
      if (Array.isArray(kept)) setOpen(kept.filter((x) => NAV.some(([g]) => g === x)));
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [loading, user, router]);

  useEffect(() => {
    setClosedPath(null);
    setNavOpen(false);
  }, [path]);

  useEffect(() => {
    function close(event) { if (event.key === 'Escape') setNavOpen(false); }
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, []);

  useEffect(() => {
    if (!user || typeof ResizeObserver === 'undefined') return;
    const main = document.getElementById('main-content');
    const header = main?.querySelector('.topbar');
    if (!header) return;
    const observer = new ResizeObserver(() => {
      main.style.setProperty('--header-offset', (header.offsetHeight + 26) + 'px');
    });
    observer.observe(header);
    return () => observer.disconnect();
  }, [user, path]);

  function toggleTheme(next) {
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('cos-theme', next); } catch { /* ignore */ }
  }

  function toggleSection(group) {
    setOpen((cur) => {
      const next = cur.includes(group) ? cur.filter((g) => g !== group) : [...cur, group];
      try { localStorage.setItem('cos-nav', JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }

  async function signOut() {
    await sb().auth.signOut();
    router.replace('/login');
  }

  if (loading) return <div className="loading" style={{ paddingTop: 120 }}>Loading your workspace…</div>;
  if (!user) return <div className="loading" style={{ paddingTop: 120 }}>Taking you to the sign-in page…</div>;

  const role = profile?.role || 'sales';
  const clean = (p) => (p.length > 1 ? p.replace(/\/$/, '') : p);
  const here = clean(path || '/');
  const current = sectionOf(here);

  return (
    <LightboxProvider>
    <div className="shell">
      <a className="skip-main" href="#main-content">Skip to content</a>
      <aside className="sidebar">
        <div className="rail-head">
        <Link href="/" className="brand" onClick={() => setNavOpen(false)}>
          <div className="brand-mark" aria-hidden="true">
            <svg width="25" height="25" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round">
              <path d="M5 5h18L5 23h18"/>
              <path d="M5 9h8m2 10h8M5 17l6-6m6 6 6-6" stroke="currentColor" opacity=".7" strokeWidth="1.8"/>
            </svg>
          </div>
          <div><span className="brand-name">Zarivia</span><span className="brand-sub">Business workspace</span></div>
        </Link>
        <div className="mode-switch" role="group" aria-label="Appearance">
          {['light','dark'].map(mode => (
            <button type="button" key={mode} aria-label={mode === 'light' ? 'Light mode' : 'Dark mode'}
              aria-pressed={theme === mode} onClick={() => toggleTheme(mode)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                {mode === 'light' ? <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></>
                  : <path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z"/>}
              </svg>
              <span>{mode === 'light' ? 'Light' : 'Dark'}</span>
            </button>))}
        </div>
        <button className="menu-btn" aria-controls="workspace-nav" aria-expanded={navOpen} onClick={() => setNavOpen(v => !v)}>{navOpen ? 'Close' : 'Menu'}</button>
        </div>
        <nav id="workspace-nav" aria-label="Workspace" className={`nav ${navOpen ? 'show' : ''}`}>
          <Link href={HOME[0]} aria-current={here === '/' ? 'page' : undefined} className={`nav-home ${here === '/' ? 'on' : ''}`}
            onClick={() => setNavOpen(false)}>
            <span className="ico"><Icon name={HOME[2]} /></span>{HOME[1]}
          </Link>

          {NAV.map(([group, items]) => {
            const live = group === current;
            const shown = live ? closedPath !== here : open.includes(group);
            return (
              <div className="nav-sec" key={group}>
                <button type="button" className={`nav-sec-head ${shown ? 'open' : ''}`}
                  aria-expanded={shown} onClick={() => live ? setClosedPath(shown ? here : null) : toggleSection(group)}>
                  <svg className="caret" aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
                    <path d="m5 3 4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                  <span className="nav-sec-name">{group}</span>
                  {!shown && <span className="nav-sec-n">{items.length}</span>}
                  {!shown && live && <span className="nav-dot" aria-hidden="true" />}
                </button>
                {shown && (
                  <div className="nav-sec-body">
                    {items.map(([href, label, ico]) => (
                      <Link key={href} href={href} aria-current={here === href ? 'page' : undefined} className={here === href || here.startsWith(href + '/') ? 'on' : ''}
                        onClick={() => setNavOpen(false)}>
                        <span className="ico"><Icon name={ico} /></span>{label}
                      </Link>
                    ))}
                  </div>)}
              </div>
            );
          })}
        </nav>
        <div className="side-foot">
          <div className="row" style={{ gap: 8 }}>
            <div className="avatar">{initials(profile?.full_name || user.email)}</div>
            <div style={{ minWidth: 0 }}>
              <div className="who" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {profile?.full_name || user.email}
              </div>
              <div className="role">
                {role}{canManage(role) ? '' : ' · limited'}
              </div>
            </div>
          </div>
          <div className="foot-acts">
            <button className="theme-btn" onClick={signOut}>Sign out</button>
          </div>
        </div>
      </aside>
      <main className="main" id="main-content" tabIndex={-1}>
        {user.user_metadata?.temp_password === true && (
          <div className="note" data-temp-password style={{ margin: '14px 20px 0' }}>
            You are using a temporary password that somebody else has seen.{' '}
            <Link className="link" href="/settings#password">Choose your own</Link>
          </div>
        )}
        {children}
      </main>
    </div>
    </LightboxProvider>
  );
}
