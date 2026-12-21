'use client';
import { useState } from 'react';
import { channels, objectives, validatePlan } from '@/lib/campaignPlan.mjs';

export default function CampaignPlanner({ saved, submit, disabled }) {
  const [error, setError] = useState('');
  function plan(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const values = { ...Object.fromEntries(form), channels: form.getAll('channels') };
    const problem = validatePlan(values);
    setError(problem);
    if (!problem) submit(values);
  }
  return (
    <details className="note plain small">
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
        {saved ? 'Review or revise campaign plan' : 'Plan a campaign'}
      </summary>
      <form onSubmit={plan} className="stack" style={{ marginTop: 12, gap: 10 }}>
        <label className="field">Product and audience
          <textarea name="focus" required maxLength={700} defaultValue={saved?.focus}
            placeholder="Cotton sarees for first-time buyers in Chennai" />
        </label>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 8 }}>
          <label className="field">Goal
            <select name="goal" defaultValue={saved?.goal}>
              {objectives.map(g => <option key={g}>{g}</option>)}
            </select>
          </label>
          <label className="field">Budget cap (₹)
            <input name="budget" type="number" required min="0" step="0.01"
              placeholder="0 for organic" defaultValue={saved?.budget} />
          </label>
          <label className="field">Start date<input name="start" type="date" required defaultValue={saved?.start} /></label>
          <label className="field">End date<input name="end" type="date" required defaultValue={saved?.end} /></label>
        </div>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend>Channels</legend>
          <div className="row wrap" style={{ gap: 10 }}>
            {channels.map(c => <label key={c}>
              <input type="checkbox" name="channels" value={c} style={{ width: 'auto' }}
                defaultChecked={saved?.channels.includes(c)} /> {c}
            </label>)}
          </div>
        </fieldset>
        <label className="field">KPIs and targets
          <textarea name="kpis" required maxLength={500} defaultValue={saved?.kpis}
            placeholder="30 orders, acquisition cost below ₹500" />
        </label>
        <span className="muted">Uses the market, AI provider and draft mode below. Includes any notes in the chat box.</span>
        {error && <span role="alert">{error}</span>}
        <button className="btn btn-primary btn-sm" disabled={disabled}>Send plan to campaign lead</button>
      </form>
    </details>
  );
}
