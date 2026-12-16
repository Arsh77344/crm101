// Only send selected public scan fields. No notes, credentials or customer data.
export function evidence(scan, previous, terms, ads) {
  const facts = [];
  function add(label, value) {
    const text = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 350);
    if (text) facts.push(label + ' — ' + text);
  }
  add('Page title', scan.title);
  add('Meta description', scan.meta_description);
  add('Main headings', scan.h1?.join(' / '));
  add('Subheadings', scan.h2?.slice(0, 8).join(' / '));
  add('Structured data types', scan.schema_types?.join(', '));
  for (const placement of ['title', 'meta', 'h1', 'body', 'alt']) {
    add(placement + ' terms', terms.filter(t => t.placement === placement).slice(0, 12)
      .map(t => t.term + ' ×' + t.hits).join(', '));
  }
  if (!facts.length) throw new Error('No readable page evidence. Try a fresh scan or another public page.');
  if (previous && previous.url === scan.url) {
    add('Previous title on ' + previous.fetched_at, previous.title);
    add('Previous description on ' + previous.fetched_at, previous.meta_description);
  }
  for (const a of ads.slice(0, 5)) add('Recorded ad', [a.hook, a.headline, a.duration_days + ' observed days'].join(' / '));
  return facts;
}

export function parseInsights(raw, facts) {
  const data = JSON.parse(raw.trim().replace(/^\x60\x60\x60(?:json)?\s*|\x60\x60\x60$/gi, ''));
  const items = Array.isArray(data?.items) ? data.items : [];
  const valid = items.filter(x => Number.isInteger(x?.source) && facts[x.source - 1] &&
    ['finding','test','metric'].every(k => typeof x[k] === 'string' && x[k].trim() && x[k].length <= 700));
  if (!valid.length) throw new Error('No supported recommendations returned. Try again.');
  return valid.slice(0, 3).map(({source, finding, test, metric}) => ({
    finding, test, metric, evidence: facts[source - 1],
  }));
}
