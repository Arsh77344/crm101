export function change(now, before) {
  if (now == null || before == null) return 'Needs two readings';
  const diff = now - before;
  if (!diff) return 'No change';
  if (!before) return '+' + diff + ' from zero';
  return (diff > 0 ? '+' : '') + Number((100 * diff / before).toFixed(1)) + '%';
}

export function historyFor(scans) {
  const ok = scans.filter(s => !s.error);
  const latest = ok[0];
  return ok.filter(s => s.url === latest.url && s.word_count != null && Number.isFinite(Number(s.word_count)))
    .slice(0, 6).reverse();
}

export function coverage(brands, scans, now = Date.now()) {
  const ids = new Set(brands.map(b => b.competitor_id));
  const good = new Set(), recent = new Set(), prior = new Set();
  for (const row of scans) {
    if (!ids.has(row.competitor_id) || row.error) continue;
    const age = now - Date.parse(row.fetched_at);
    if (!(age >= 0 && age < 30 * 86400000)) continue;
    good.add(row.competitor_id);
    if (age < 7 * 86400000) recent.add(row.competitor_id);
    else if (age < 14 * 86400000) prior.add(row.competitor_id);
  }
  return { good, current:recent.size, previous:prior.size };
}
