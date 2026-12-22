export function link(value) {
  const raw = String(value || '').trim();
  if (!raw || /[\s\\]/.test(raw)) return;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : 'https://' + raw);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || !u.hostname.includes('.')) return;
    return u.href;
  } catch { return; }
}

export function website(value) {
  if (!value?.trim()) return null;
  const url = link(value);
  if (!url) throw new Error('Enter a valid public website address.');
  return url;
}

export function destination(value) {
  const url = website(value);
  if (!url) return null;
  const u = new URL(url);
  u.hash = '';
  for (const key of [...u.searchParams.keys()]) {
    if (/^utm_|^fbclid$|^gclid$|^mc_/i.test(key)) u.searchParams.delete(key);
  }
  u.searchParams.sort();
  return u.href.replace(/\/$/, '');
}

export function localDay(date = new Date()) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function requireData(...results) {
  for (const r of results) if (r.error) throw new Error(r.error.message || 'Could not load competitor data.');
}

export function summarize(scans, ads, terms, catalogue) {
  const latest = scans.find(s => !s.error);
  const previous = latest && scans.slice(scans.indexOf(latest) + 1).find(s => !s.error && s.url === latest.url);
  const messages = [];
  if (scans[0]?.error) messages.push('Latest read failed. ' + scans[0].error);
  if (latest) {
    const focus = [...new Set(terms.filter(t => ['title','meta','h1'].includes(t.placement)).map(t => t.term))].slice(0, 6);
    messages.push(focus.length ? 'Prominent terms on the last readable page — ' + focus.join(', ') + '.' : 'No prominent terms extracted. Check the page before drawing conclusions.');
    if (previous && previous.title !== latest.title) messages.push('Title changed from “' + (previous.title || 'untitled') + '” to “' + (latest.title || 'untitled') + '”.');
  }
  if (ads.length) {
    const active = ads.filter(a => a.still_running);
    const best = active.sort((a,b) => b.duration_days - a.duration_days)[0];
    messages.push(active.length + ' of ' + ads.length + ' ads marked active.' + (best ? ' Longest observed — ' + best.headline + ' (' + best.duration_days + ' days). Duration alone cannot establish profitability.' : ''));
  }
  if (catalogue.length) messages.push(catalogue.filter(c => c.kind === 'product').length + ' product URLs among ' + catalogue.length + ' loaded entries.');
  return messages;
}
