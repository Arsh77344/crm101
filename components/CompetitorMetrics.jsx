'use client';
import { Bars, Donut } from '@/components/Charts';
import { change, coverage, historyFor } from '@/lib/competitorMetrics.mjs';

const fmt = n => n == null ? '—' : Number(n).toLocaleString('en-IN');
const colour = i => 'var(--plot-' + (i % 8 + 1) + ')';

function Numbers({items}) {
  return <div className="measure-grid">{items.map(([label,value,note],i) => (
    <div key={label} style={{'--tone':colour(i)}}>
      <span>{label}</span><strong>{fmt(value)}</strong><small>{note}</small>
    </div>))}</div>;
}

export function MarketView({brands, categories, links, ads, records, select}) {
  const {good,current,previous} = coverage(brands, records || []);
  const ready = records != null;
  const sites = brands.filter(b => b.site);
  const missing = sites.filter(b => !good.has(b.competitor_id));
  const counts = ['Rival','Reference','Volume'].map((label,i) => ({
    label, colour:colour(i), value:brands.filter(b => b.tier === label).length
  }));
  const byCategory = categories.map(k => ({
    label:k.name, value:brands.filter(b => links.some(l =>
      l.category_id === k.category_id && l.competitor_id === b.competitor_id)).length
  })).sort((a,b) => b.value-a.value);
  return <div className="stack">
    <Numbers items={[
      ['Brands tracked',brands.length,sites.length + ' with websites'],
      ['Scanned in 30 days',ready ? good.size : null,ready ? 'Unique brands' : 'Scan history unavailable'],
      ['Scanned in 7 days',ready ? current : null,ready
        ? (previous ? change(current,previous) + ' vs ' + previous + ' in prior 7 days' : 'Previous 7 days: 0 brands')
        : 'Scan history unavailable'],
      ['Active ads',ads.filter(a => a.still_running).length,ads.length + ' ads recorded']
    ]}/>
    <div className="signal-pair">
      <div className="card signal-block">
        <h3>Who you watch</h3>
        <Donut data={counts} size={128} thickness={18} centre={{value:brands.length,label:'brands'}}/>
        <div className="muted">Rivals compete for the same buyers. References inspire ideas. Volume brands compete on reach and price.</div>
      </div>
      <div className="card signal-block">
        <h3>Brands by category</h3>
        <Bars data={byCategory} max={Math.max(1,...byCategory.map(x => x.value))}/>
        <div className="muted">A brand can appear in several categories. Counts reflect the selected group.</div>
      </div>
    </div>
    <div className="card signal-block">
      <h3>What to check next</h3>
      <div>{!ready ? 'Choose a brand to review its latest scan.' : missing.length ?
        missing.length + ' websites have no successful scan in the last 30 days. Choose a brand, read its site, then generate AI insights.' :
        sites.length ? 'All recorded sites have a recent scan. Choose a brand to review changes or generate insights.' :
        'Add a website to a brand profile to start scanning.'}</div>
      {ready && missing.length > 0 && <div className="row wrap">
        {missing.slice(0,4).map(b => <button className="chip" key={b.competitor_id} onClick={() => select(b.competitor_id)}>{b.name}</button>)}
      </div>}
      <small className="muted">Scan counts measure research activity. Competitor revenue, sales and traffic are unavailable.</small>
    </div>
  </div>;
}

export function BrandView({scans, last, ads, terms, craft, catalogue}) {
  const history = historyFor(scans);
  const latest = history.at(-1), prior = history.at(-2);
  const max = Math.max(1,...history.map(s => Number(s.word_count)));
  const date = (s, time=false) => new Date(s.fetched_at).toLocaleString('en-GB',
    {day:'numeric',month:'short',...(time ? {year:'numeric',hour:'2-digit',minute:'2-digit'} : {})});
  const top = terms.filter(t => t.placement === 'body').sort((a,b) => b.hits-a.hits)
    .slice(0,6).map(t => ({label:t.term,value:t.hits}));
  return <div className="stack" style={{padding:14}}>
    <Numbers items={[
      ['Page words',last?.word_count,prior && latest === last ? change(latest.word_count, prior.word_count) + ' vs ' + date(prior) : 'Latest readable page'],
      ['Craft terms',last ? new Set(craft.map(t => t.term)).size : null,'Distinct terms detected'],
      ['Active ads',ads.filter(a=>a.still_running).length,ads.length + ' recorded'],
      ['Product URLs',catalogue.filter(x=>x.kind==='product').length,'In ' + catalogue.length + ' loaded entries']
    ]}/>
    {last && <div className="signal-pair">
      <div className="card signal-block">
        <h3>Page content over time</h3>
        {history.length > 1 ? <>
          <div className="scan-history">{history.map((s,i) => (
            <div key={s.scan_id} title={date(s,true)}>
              <b>{fmt(s.word_count)}</b>
              <i style={{height:90 * s.word_count/max,background:i===history.length-1 ? colour(1) : colour(0)}}/>
              {date(s)}
            </div>))}</div>
          <div className="muted">Words per successful scan of the same URL. The latest reading is on the right.</div>
        </> : <div className="muted">Read the same URL again later to compare word counts. This tracks changes to the page copy.</div>}
        {history.length > 0 && <details><summary>Scan dates and values</summary>
          {history.map(s => <div key={s.scan_id}>{date(s,true)} · {fmt(s.word_count)} words</div>)}
        </details>}
      </div>
      <div className="card signal-block">
        <h3>Most frequent page terms</h3>
        <Bars data={top}/>
        <div className="muted">Mentions in the latest extracted text. Navigation and repeated labels can affect counts.</div>
      </div>
    </div>}
  </div>;
}
