'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { sb } from '@/lib/db';
import { PAGES } from '@/lib/nav';

const SOURCES = [
  { table: 'products', pk: 'product_id', label: 'public_product_name', sub: 'internal_sku',
    cols: 'public_product_name,internal_sku,colour,fabric', href: '/products', kind: 'Product' },
  { table: 'contacts', pk: 'contact_id', label: 'full_name', sub: 'email',
    cols: 'full_name,email,phone_number,business_category', href: '/contacts', kind: 'Contact' },
  { table: 'orders', pk: 'order_id', label: 'order_number', sub: 'order_status',
    cols: 'order_number,order_status,external_order_reference', href: '/orders', kind: 'Order' },
  { table: 'campaigns', pk: 'campaign_id', label: 'campaign_name', sub: 'channel',
    cols: 'campaign_name,channel,objective', href: '/campaigns', kind: 'Campaign' },
  { table: 'companies', pk: 'company_id', label: 'company_name', sub: 'country',
    cols: 'company_name,country,company_type', href: '/companies', kind: 'Company' },
  { table: 'suppliers', pk: 'supplier_id', label: 'name', sub: 'cluster',
    cols: 'name,cluster,specialty', href: '/suppliers', kind: 'Supplier' },
];

export default function Search() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [hits, setHits] = useState([]);
  const [warning,setWarning] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  const [shortcut, setShortcut] = useState('');
  useEffect(() => {
    setShortcut(/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K');
  }, []);
  const trigger = useRef(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((v) => !v); }
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) box.current?.focus();
    else if (wasOpen.current) trigger.current?.focus();
    wasOpen.current = open;
  }, [open]);

  function navigate(event) {
    const list = Array.from(event.currentTarget.querySelectorAll('input,button'));
    const i = list.indexOf(event.target);
    const arrow = event.key === 'ArrowDown' || event.key === 'ArrowUp';
    if (!arrow && event.key !== 'Tab') return;
    event.preventDefault();
    const step = event.key === 'ArrowUp' || (event.key === 'Tab' && event.shiftKey) ? -1 : 1;
    const options = arrow ? list.filter(el => !el.classList.contains('search-close')) : list;
    const start = arrow ? options.indexOf(event.target) : i;
    options[(Math.max(start,0) + step + options.length) % options.length]?.focus();
  }

  const q = term.trim();
  const pageHits = q.length < 1 ? [] : PAGES
    .filter((p) => p.label.toLowerCase().includes(q.toLowerCase())
      || (p.href === '/meta' && ['instagram','facebook'].some(name => name.startsWith(q.toLowerCase())))
      || p.href.slice(1).startsWith(q.toLowerCase())
      || p.group.toLowerCase().startsWith(q.toLowerCase()))
    .slice(0, 10);

  useEffect(() => {
    const q = term.trim();
    setHits([]); setWarning('');
    if (!open || q.length < 2) { setBusy(false); return; }
    let alive = true;
    setBusy(true);
    const t = setTimeout(async () => {
      const pattern = q.replace(/[\\"]/g, ch => '\\' + ch);
      const results = await Promise.allSettled(SOURCES.map(async s => {
        const or = s.cols.split(',').map(c => c + '.ilike."%' + pattern + '%"').join(',');
        const {data,error} = await sb().from(s.table).select(s.pk + ',' + s.cols).or(or).limit(4);
        if (error) throw error;
        return (data || []).map(row => ({
          id:row[s.pk], kind:s.kind, href:s.href + '?id=' + encodeURIComponent(row[s.pk]),
          label:row[s.label] || '—', sub:row[s.sub] || '',
        }));
      }));
      if (!alive) return;
      setHits(results.flatMap(r => r.status === 'fulfilled' ? r.value : []));
      const failed = SOURCES.filter((s,i) => results[i].status === 'rejected');
      if (failed.length) setWarning('Could not search ' + failed.map(s=>s.kind).join(', ') + '.');
      setBusy(false);
    }, 180);
    return () => { alive = false; clearTimeout(t); };
  }, [term, open]);

  function goTo(h) { setOpen(false); setTerm(''); router.push(h.href); }

  // Enter with nothing chosen goes to the first page that matched, which is the
  // common case: open, type three letters of a page name, Enter.
  function onKeyDown(e) {
    const first = pageHits[0] || (!busy && hits[0]);
    if (e.key === 'Enter' && !e.nativeEvent.isComposing && first) { e.preventDefault(); goTo(first); }
  }

  const button = (
      <button ref={trigger} aria-label="Search" className="btn btn-sm search-trigger" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} title="Search (⌘ K or Ctrl K)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
        Search {shortcut && <kbd aria-hidden="true">{shortcut}</kbd>}
      </button>
    );
  if (!open) return button;

  return <>{button}{createPortal(
    <div className="search-dialog" onKeyDown={navigate} role="dialog" aria-modal="true" aria-label="Search workspace" onClick={() => setOpen(false)}
      style={{ position: 'fixed', inset: 0, background: 'rgba(16,16,20,.45)', zIndex: 60,
        display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: '12vh' }}>
      <div className="card" onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(540px,92vw)', boxShadow: 'var(--shadow-lg)', overflow: 'hidden' }}>
        <div className="search-box">
          <input aria-label="Search pages and records" ref={box} value={term} onChange={(e) => setTerm(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Find pages, products, people or orders" />
          <button className="btn btn-sm search-close" onClick={() => setOpen(false)}>Close</button>
        </div>
        <div className="search-results">
          {pageHits.map((p) => (
            <button key={p.href} onClick={() => goTo(p)} className="hit">
              <span className="badge b-accent" style={{ marginRight: 8 }}>Page</span>
              <span style={{ fontWeight: 500 }}>{p.label}</span>
              <span className="small faint"> · {p.group}</span>
            </button>))}
          {q.length < 1 && <div className="small faint" style={{ padding: 15 }}>
            Type a page name to jump to it, or two letters to search your records.</div>}
          {warning && <div role="status" className="note warn">{warning}</div>}
          {q.length >= 2 && !busy && !warning && hits.length === 0 && pageHits.length === 0 &&
            <div className="small faint" style={{ padding: 15 }}>Nothing matches “{term}”.</div>}
          {busy && <div className="small faint" style={{ padding: 15 }}>Searching…</div>}
          {hits.map((h) => (
            <button key={`${h.kind}-${h.id}`} onClick={() => goTo(h)} className="hit">
              <span className="badge" style={{ marginRight: 8 }}>{h.kind}</span>
              <span style={{ fontWeight: 500 }}>{h.label}</span>
              {h.sub && <span className="small faint"> · {h.sub}</span>}
            </button>))}
        </div>
      </div>
    </div>, document.body
  )}</>;
}
