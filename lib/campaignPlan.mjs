export const channels = ['Instagram', 'Email', 'WhatsApp', 'Facebook', 'Google Ads', 'SMS', 'Offline'];
export const objectives = ['Sales', 'Awareness', 'Lead generation', 'Retention', 'Launch'];

function validDate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s))
    && new Date(s).toISOString().slice(0, 10) === s;
}

export function validatePlan(p) {
  if (!objectives.includes(p.goal) || !p.focus.trim()) return 'Choose a goal and describe the product and audience.';
  if (!/^\d+(\.\d{1,2})?$/.test(p.budget) || !Number.isSafeInteger(Math.round(Number(p.budget) * 100)))
    return 'Enter a budget in rupees, or 0 for organic only.';
  if (!validDate(p.start) || !validDate(p.end) || p.start > p.end) return 'Check the start and end dates.';
  if (!p.channels.length || p.channels.some(c => !channels.includes(c))) return 'Choose at least one channel.';
  if (!p.kpis.trim()) return 'Add a KPI and its target.';
  return '';
}

export function brief(p) {
  return [
    p.goal + ' · ' + p.focus.trim(),
    'Total budget cap INR ' + p.budget + (Number(p.budget) === 0 ? ' (organic only, no paid ads)' : ''),
    'Exact dates ' + p.start + ' through ' + p.end + ' inclusive.',
    'Use only these channel names for channel, channel_plan and posts: ' + p.channels.join(', ') + '.',
    'KPI targets: ' + p.kpis.trim(),
    'Use the stated objective, include tracking and review checkpoints for each KPI, and show the budget split. Flag assumptions.'
  ].join('\n');
}

export function conflicts(p, draft) {
  if (!p || !draft) return [];
  const issues = [];
  const days = (Date.parse(p.end) - Date.parse(p.start)) / 86400000;
  const posts = draft.posts || [];
  if (draft.objective !== p.goal) issues.push('Match the objective to ' + p.goal + '.');
  if (draft.start_date !== p.start || draft.end_date !== p.end ||
      posts.some(x => !Number.isInteger(x.day_offset) || x.day_offset < 0 || x.day_offset > days))
    issues.push('Keep dates and all posts within the exact campaign window.');
  if (![draft, ...posts, ...(draft.channel_plan || []), ...(draft.media_plan || [])].every(x => p.channels.includes(x.channel)))
    issues.push('Use only ' + p.channels.join(', ') + ' with these exact channel names.');
  const cap = Number(p.budget);
  const amount = draft.budget ?? (cap === 0 ? 0 : NaN);
  const daily = draft.ad_plan?.daily_budget ?? 0;
  if (![amount, daily].every(x => Number.isFinite(x) && x >= 0) || amount > cap ||
      daily * (days + 1) > amount + 1e-8 ||
      (!cap && draft.ad_plan?.ad_sets?.length))
    issues.push('Check the total and daily ad budgets against the cap for the full campaign.');
  return issues;
}
