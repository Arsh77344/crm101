export function localDate(days = 0, now = new Date()) {
  const date = new Date(now);
  date.setDate(date.getDate() + Number(days));
  return new Date(date.getTime() - date.getTimezoneOffset()*60000).toISOString().slice(0,10);
}

export function checkWindow(start, days) {
  if (!/^\d{4}-\d\d-\d\d$/.test(start) || !Number.isFinite(Date.parse(start)) ||
      new Date(start).toISOString().slice(0,10) !== start) throw new Error('Choose a valid starting date.');
  if (!Number.isInteger(days) || days < 3 || days > 14) throw new Error('Choose 3 to 14 whole days.');
}

export function validatePosts(posts, days) {
  if (!Array.isArray(posts) || !posts.length) throw new Error('No posts returned. Try revising the brief.');
  for (const post of posts) {
    const offset = post?.day_offset;
    if (!Number.isInteger(offset) || offset < 0 || offset >= days)
      throw new Error('A post falls outside this plan. Generate the plan again.');
  }
}

export function checkResults(results) {
  const failed = results.find(r => r?.error);
  if (failed) throw new Error(failed.error.message || String(failed.error));
  return results;
}

export async function agentResult(response) {
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || typeof data !== 'object' || Array.isArray(data) || data.ok === false ||
      (data.error && !data.scan_id)) {
    const reason = data?.error?.message || data?.error || data?.message;
    throw new Error(typeof reason === 'string' ? reason : 'The agent returned an unusable response (HTTP ' + response.status + ').');
  }
  return data;
}

export function recordPath(path, id, filter) {
  const query = new URLSearchParams();
  if (id != null) query.set('id', id);
  if (filter) query.set('f', filter);
  return query.size ? path + '?' + query : path;
}

export async function allRows(build, size=500) {
  const output = [];
  for (;;) {
    const {data,error,count} = await build().range(output.length, output.length + size - 1);
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error('Missing export rows.');
    output.push(...data);
    if (count != null && output.length > count) throw new Error('Records changed during export. Please retry.');
    if (count == null ? data.length < size : output.length === count) return output;
    if (!data.length) throw new Error('Incomplete export. Please retry.');
  }
}
