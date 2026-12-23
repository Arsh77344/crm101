// Small decisions kept away from the page so they can be tested on their own.

// What a launch is waiting for, in words the owner can act on.
export function launchState(job) {
  const p = job.products || {};
  if (job.stage === 'Published' || p.status === 'Published') return { label: 'Published', done: true };
  if (job.queue_state === 'Failed' || job.status === 'Failed') return { label: 'Failed' };
  if (job.queue_state === 'Running') return { label: 'Running' };
  if (job.queue_state === 'Queued') return { label: 'Queued' };
  if (job.stage !== 'Review') return { label: job.status || 'Queued' };
  const missing = [
    !p.description && 'a description',
    !(Number(p.retail_price) > 0) && 'a price',
    !(Number(p.cost_price) > 0) && 'a cost',
  ].filter(Boolean);
  return missing.length ? { label: 'Review', missing } : { label: 'Review', ready: true };
}

// Where a campaign link leads. Null when there is nowhere real to send anyone.
export function campaignTarget({ shop, number, slug, name }) {
  const digits = String(number || '').replace(/[^0-9]/g, '');
  if (/^https?:\/\//i.test(shop || '')) {
    const base = shop.replace(/\/+$/, '');
    return { kind: 'url', target: slug ? `${base}/collections/${slug}` : base };
  }
  if (digits) {
    const prefill = `Hi, I'd like to know more about ${name || 'your new pieces'}`;
    return { kind: 'whatsapp', prefill, target: `https://wa.me/${digits}?text=${encodeURIComponent(prefill)}` };
  }
  return null;
}
