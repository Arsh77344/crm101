'use client';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@/lib/db';
import { money, Loading } from '@/components/ui';

function Showroom() {
  const slug = useSearchParams().get('slug');

  // One call that returns only what a buyer may see. The database works out the
  // price for this showroom and logs the visit, so cost prices never leave it.
  const q = useQuery(async (c) => {
    if (!slug) return null;
    const { data, error } = await c.rpc('open_showroom', { p_slug: slug });
    if (error) throw error;
    return data;
  }, [slug]);

  if (q.loading) return <Loading />;
  if (!q.data) {
    return <div className="auth"><div className="auth-card"><h1>Not available</h1>
      <p className="sub">This showroom link is closed or does not exist.</p></div></div>;
  }

  const s = q.data;
  const picks = s.pieces || [];

  return (
    <div style={{ background: 'var(--bg)', minHeight: '100vh' }}>
      <div style={{ maxWidth: 940, margin: '0 auto', padding: '56px 24px 80px' }}>
        <div style={{ fontSize: 11, letterSpacing: '.18em', textTransform: 'uppercase', color: 'var(--ink-3)' }}>Private selection</div>
        <h1 style={{ fontSize: 34, margin: '8px 0 10px' }}>{s.title}</h1>
        {s.intro_text && <p style={{ color: 'var(--ink-2)', maxWidth: 560, fontSize: 15 }}>{s.intro_text}</p>}

        <div className="grid g3" style={{ marginTop: 34 }}>
          {picks.map((p, i) => (
            <div className="card" key={i}>
              {p.photo
                ? <img src={p.photo} alt={[p.name, p.colour].filter(Boolean).join(', ')} loading="lazy"
                    style={{ width: '100%', aspectRatio: '4 / 5', objectFit: 'cover', display: 'block',
                      borderRadius: '12px 12px 0 0' }} />
                : <div style={{ aspectRatio: '4 / 5', background: 'var(--line-2)', borderRadius: '12px 12px 0 0',
                    display: 'grid', placeItems: 'center', color: 'var(--ink-3)' }}>{p.colour || 'Piece'}</div>}
              <div className="card-body">
                <div style={{ fontSize: 16 }}>{p.name}</div>
                <div className="small muted" style={{ marginTop: 3 }}>
                  {[p.fabric, p.weave_or_motif].filter(Boolean).join(' · ')}
                </div>
                {p.description && <p className="small" style={{ marginTop: 8 }}>{p.description}</p>}
                {p.price != null && <div style={{ fontSize: 18, color: 'var(--accent)', marginTop: 8 }}>
                  {money(p.price, p.currency)}</div>}
              </div>
            </div>))}
          {picks.length === 0 && <p className="muted">No pieces have been added to this selection yet.</p>}
        </div>

        {s.cta_text && (
          <div className="card" style={{ marginTop: 32, padding: 22, textAlign: 'center' }}>
            <div style={{ fontSize: 18 }}>{s.cta_text}</div>
          </div>)}
      </div>
    </div>
  );
}
export default function Wrapped() { return <Suspense fallback={<Loading />}><Showroom /></Suspense>; }
