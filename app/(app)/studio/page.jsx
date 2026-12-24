'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, sb, insertRow, updateRow } from '@/lib/db';
import { PROVIDERS, NO_KEYS, providerOption, firstWithKey, hasKey } from '@/lib/assist';
import { Page, Badge, Empty, Loading, ErrorNote, money, when } from '@/components/ui';
import CampaignPlanner from '@/components/CampaignPlanner';
import { brief, conflicts } from '@/lib/campaignPlan.mjs';
import Dictate from '@/components/Dictate';
import { executeCampaign } from '@/lib/execute';
import { SizePicker, ShotList } from '@/components/PostReview';
import MediaPlan, { Steps } from '@/components/MediaPlan';
import { cleanMedia, kindName, mediaFromPosts, mediaGaps, mediaSummary, planApproved, stageOf } from '@/lib/mediaPlan.mjs';
import { campaignGaps } from '@/lib/postReview.mjs';
import { FORMATS, FORMAT_KEYS, countImages, formatOf, formatsOf } from '@/lib/formats.mjs';
import { loadOccasions, runUp, spanLabel, worthMentioning } from '@/lib/occasions';

import { campaignAgent as agent } from '@/lib/assist';
import { localDate } from '@/lib/reliability.mjs';

const MODES = [
  ['Quick', 'Quick draft', 'Takes what you said, assumes the rest, shows a whole campaign now.'],
  ['Interview', 'Take the brief', 'Asks you one thing at a time, then drafts once it has the picture.'],
];

// What the owner agreed to when they approved the plan. Writing the posts may
// not quietly change any of it.
const AGREED = ['campaign_name', 'objective', 'audience_note', 'channel', 'start_date', 'end_date', 'budget',
  'offer', 'brief', 'spine', 'key_line', 'occasion', 'channel_plan', 'art_direction', 'casting', 'look_id',
  'pieces', 'test', 'ad_plan', 'six_cs'];

export default function Studio() {
  const [resetPlan, setResetPlan] = useState(0);
  const [sel, setSel] = useState(null);
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState('Quick');
  const [provider, setProvider] = useState('gemini');
  const [search, setSearch] = useState(true);
  // The market the campaign is for. It changes the copy, the language and the
  // casting more than anything else, so it is asked for up front.
  const [market, setMarket] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [step, setStep] = useState('');
  const [ran, setRan] = useState(null);
  // The sizes the owner changed, by post. Kept apart from the draft, which
  // belongs to the agent and is replaced whenever it answers.
  const [sizes, setSizes] = useState({});
  const [keys, setKeys] = useState(null);
  const [replan, setReplan] = useState(false);
  const [withImages, setWithImages] = useState(true);

  // What is coming up, shown beside the brief box. The agent reads the same
  // calendar from the database, so what the owner sees here is what it sees.
  const occ = useQuery(async (c) => loadOccasions(c), []);
  const soon = worthMentioning(occ.data || [], 3);
  const endRef = useRef(null);

  useEffect(() => {
    agent({ action: 'health' })
      .then((k) => { setKeys(k); setProvider((p) => (k[p] ? p : firstWithKey(k, 'gemini'))); })
      .catch(e => { setKeys(null); setErr('Could not check the AI service. ' + e.message); });
  }, []);

  const q = useQuery(async (c) => {
    const { data, error } = await c.from('campaign_threads').select('*')
      .order('updated_at', { ascending: false }).limit(30);
    if (error) throw error;
    const items = await c.from('products').select('product_id,public_product_name,status,availability');
    if (items.error) throw items.error;
    return { threads: data || [], products: items.data || [] };
  }, []);

  const threads = q.data?.threads || [];
  const thread = threads.find((t) => t.thread_id === sel) || null;

  const m = useQuery(async (c) => {
    if (!sel) return { messages: [] };
    const { data, error } = await c.from('campaign_messages').select('*')
      .eq('thread_id', sel).order('created_at');
    if (error) throw error;
    return { id:sel, messages: data || [] };
  }, [sel]);

  const threadReady = !sel || (thread && m.data?.id === sel && !m.loading && !m.error);
  const messages = sel && threadReady ? m.data.messages : [];
  function selectThread(t) {
    if (busy) return;
    setSel(t?.thread_id || null); setMarket(t?.market || ''); setMode(t?.mode || 'Quick');
    setRan(null); setErr(''); setDraft(''); setSizes({});
    // The planning form belongs to the thread, so moving between threads has
    // to clear it as well, or the previous campaign's plan sits on the new one.
    setResetPlan((n) => n + 1);
  }
  const proposal = thread?.proposal || null;
  const stage = stageOf(thread);
  const posts = (proposal?.posts || []).map((x, i) => (sizes[i] ? { ...x, formats: sizes[i] } : x));
  const planned = countImages(posts);
  const plan = thread?.brief?.planner;
  // Drafts made before there was a plan step have posts and no plan.
  const media = cleanMedia(proposal?.media_plan?.length ? proposal.media_plan : mediaFromPosts(proposal?.posts));
  const gaps = stage === 'posts' ? campaignGaps(proposal, q.data?.products) : { stop: [], fix: [] };
  if (stage === 'posts') gaps.fix.push(...mediaGaps(media, proposal.posts));
  const issues = [...conflicts(plan, proposal), ...(thread?.status === 'Approved' ? [] : gaps.stop)];
  // A thread carries its own market once set; the box follows it.
  const marketOf = thread?.market ?? '';

  // Another page can open a draft, or start one with a few words filled in. It
  // is never sent from here: the owner reads it first.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !q.data) return;
    opened.current = true;
    const at = new URLSearchParams(window.location.search);
    const t = threads.find((x) => x.thread_id === at.get('thread'));
    if (t) selectThread(t); else if (at.get('say')) setDraft(at.get('say').slice(0, 1500));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);

  useEffect(() => { // Only the conversation scrolls. Moving the page would hide the steps.
    const box = endRef.current?.parentElement;
    if (box) box.scrollTop = box.scrollHeight; },
    [messages.length, busy]);

  async function send(said, revised, approved) {
    const notes = String(said ?? draft).trim();
    const active = revised || plan;
    const text = [revised && brief(revised), notes].filter(Boolean).join('\n\n');
    // Both guards, deliberately. The planner branch added the thread-loading
    // check and dropped the key check; without that one, pressing send with no
    // key for this provider writes the owner's message, calls the agent, and
    // fails — leaving a one-sided conversation that looks like the agent
    // ignored them.
    if (!text || busy || !threadReady || !keys?.[provider]) return;
    if (sel && (!thread || m.loading)) return;
    const metadata = revised ? { brief: { ...thread?.brief, planner: revised } } : {};
    setBusy('thinking'); setErr('');
    try {
      let id = sel;
      if (!id) {
        const t = await insertRow('campaign_threads', {
          ...metadata, title: text.slice(0, 60), mode, objective: text.slice(0, 200),
          market: market || null,
        });
        id = t.thread_id; setSel(id); await q.reload();
      }
      await insertRow('campaign_messages', { thread_id: id, role: 'owner', body: text });
      setDraft('');
      await m.reload();
      const history = [...(sel ? messages : []).map((x) => ({ role: x.role, body: x.body })),
                       { role: 'owner', body: text }];
      if (active && !revised) {
        history[history.length - 1].body = brief(active) + '\nKeep this plan fixed. Latest request: ' + notes;
      }
      const out = await agent({ action: 'reply', provider, mode, search,
                               thread_id: id, market: market || marketOf, messages: history,
                               // Without the draft itself it can only guess at what it is keeping.
                               draft: revised ? null : proposal, media: approved || null,
                               stage: approved || (stage === 'posts' && !revised) ? 'posts' : 'plan' });
      if (approved) {
        if (!out.proposal?.posts?.length) throw new Error('No posts came back. Your plan is unchanged; approve it again.');
        for (const k of AGREED) if (proposal[k] !== undefined) out.proposal[k] = proposal[k];
        out.proposal.media_plan = approved;
        if (!out.options?.length) out.options = proposal.options || [];
      }
      if (out.proposal) { setSizes({}); setReplan(false); }
      await insertRow('campaign_messages', {
        thread_id: id, role: 'agent', body: [out.say, out.ask].filter(Boolean).join('\n\n'),
        proposal: out.proposal || null, model: out.model,
      });
      await updateRow('campaign_threads', 'thread_id', id, {
        ...metadata,
        proposal: out.proposal
          ? { ...out.proposal, options: out.options || [] }
          : revised ? null : thread?.proposal || null,
        mode, market: market || thread?.market || null,
        updated_at: new Date().toISOString(),
        ...(out.proposal?.campaign_name ? { title: out.proposal.campaign_name } : {}),
      });
      await Promise.all([m.reload(), q.reload()]);
    } catch (e) { setErr(e.message || String(e)); }
    setBusy('');
  }

  // Nothing is written to the calendar until this is pressed.
  async function approve() {
    // All of it: do not approve while something is running, do not approve
    // twice, and do not approve a proposal that contradicts the plan.
    if (busy || !proposal || !thread || stage !== 'posts' || issues.length) return;
    setBusy('approve'); setErr('');
    try {
      const start = proposal.start_date || localDate();
      const existing = await sb().from('campaigns').select('campaign_id').eq('thread_id',thread.thread_id).limit(1);
      if (existing.error) throw existing.error;
      if (existing.data?.length) throw new Error('A campaign already exists for this thread. Check All campaigns before creating another.');
      const campaign = await insertRow('campaigns', {
        campaign_name: proposal.campaign_name || thread.title,
        objective: proposal.objective || 'Sales',
        audience_type: 'B2C', channel: proposal.channel || 'Instagram',
        status: 'Draft', budget: proposal.budget ?? null, spend: 0,
        start_date: start, end_date: proposal.end_date || null,
        brief: plan ? [proposal.brief, "KPI targets: " + plan.kpis].filter(Boolean).join("\n") : proposal.brief || null, offer: proposal.offer || null,
        thread_id: thread.thread_id, art_direction: proposal.art_direction || null,
        key_line: proposal.key_line || null, spine: proposal.spine || null, casting: proposal.casting || null,
        market: thread.market || null, occasion_name: proposal.occasion?.name || null, look_id: proposal.look_id || null,
        audience_note: proposal.audience_note || null, ad_plan: proposal.ad_plan || null,
        media_plan: media, test_plan: proposal.test || null,
      });
      const rows = posts.map((x) => {
        const day = new Date(start);
        day.setUTCDate(day.getUTCDate() + Number(x.day_offset || 0));
        return {
          campaign_id: campaign.campaign_id, channel: x.channel || 'Instagram',
          title: x.title || '', body: x.body || '', hashtags: x.hashtags || '',
          scheduled_for: day.toISOString().slice(0, 10), status: 'In review',
          product_id: x.product_id || null, art_direction: x.art_direction || null,
          cta: x.cta || null, placement: x.placement || null,
          format: formatsOf(x).length ? formatOf(x) : null, formats: formatsOf(x), slides: x.slides || null,
          script: x.script || null, phase: x.phase || null,
          headline: x.headline || null, shot: x.shot || null,
        };
      });
      let saved = [];
      if (rows.length) {
        const { data, error } = await sb().from('campaign_posts').insert(rows).select();
        if (error) throw error;
        saved = data || [];
      }
      await updateRow('campaign_threads', 'thread_id', thread.thread_id,
        { status: 'Approved', campaign_id: campaign.campaign_id });
      await q.reload();

      // Everything the CRM can do on its own. Meta is where it stops.
      setBusy('executing');
      const withIds = {
        ...proposal,
        posts: posts.map((x, i) => ({ ...x, post_id: saved[i]?.post_id || null })),
      };
      const result = await executeCampaign({
        proposal: withIds, campaign, thread, makeImages: withImages, onStep: setStep,
      });
      setRan(result); setStep('');
    } catch (e) { setErr(e.message || String(e)); }
    setBusy(''); setStep('');
  }

  const ready = keys && hasKey(keys, provider);

  return (
    <Page title="Campaign studio"
      sub="It suggests the platforms, formats and posts. You approve each step before the next one starts."
      actions={<>
        <button className="btn btn-sm" disabled={Boolean(busy)} onClick={() => selectThread(null)}>New campaign</button>
        <Link className="btn btn-sm" href="/campaigns">Campaign history</Link>
      </>}>
      <ErrorNote error={q.error || m.error || occ.error || err} />

      {keys && !keys.brand_set && (
        <div className="note warn small" style={{ marginBottom: 14 }}>
          <strong>The brand is not described yet.</strong> Fill in what Zarivia sells and who buys
          it on <Link className="link" href="/settings">Settings</Link>, or the agent has nothing
          true to work from.
        </div>)}

      <Steps stage={stage} />
      <div className="grid studio-grid">
        <div className="card campaign-rail">
          <div className="card-head"><h3>Campaigns</h3></div>
          <div className="card-body" style={{ padding: 8 }}>
            {q.loading ? <Loading /> : threads.length === 0
              ? <div className="small faint" style={{ padding: 8 }}>
                  Nothing yet. Say what you want to sell and to whom.</div>
              : threads.map((t) => (
                <button key={t.thread_id} aria-pressed={sel === t.thread_id} disabled={Boolean(busy)} onClick={() => selectThread(t)}
                  className={`thread-row ${sel === t.thread_id ? 'on' : ''}`}>
                  <div className="thread-name">{t.title}</div>
                  <div className="row" style={{ gap: 4, marginTop: 3 }}>
                    <Badge>{t.status}</Badge>
                    <span className="small faint">{when(t.updated_at)}</span>
                  </div>
                </button>))}
          </div>
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', minHeight: 560 }}>
          <div className="card-head">
            <h3>{thread ? thread.title : 'New campaign'}</h3>
            {thread?.status === 'Approved' && thread.campaign_id && (
              <Link className="link small" href={`/campaigns?id=${thread.campaign_id}`}>
                Open the campaign</Link>)}
          </div>
          <div className="card-body" style={{ flex: 1, overflowY: 'auto', maxHeight: 520 }}>
            {messages.length === 0 && (
              <div className="stack" style={{ gap: 10 }}>
                <div className="small muted">
                  Tell it what you are trying to do. It knows your catalogue, your stock, your
                  looks and what you have run before.
                </div>
                <div className="note plain small">
                  <strong>Try:</strong>
                  <ul>
                    <li>Push the blue pieces before wedding season, ₹15,000, two weeks.</li>
                    <li>We have slow stock in the lighter sarees. Move it without discounting hard.</li>
                    <li>Build awareness for Zarivia in Delhi. No sales target yet.</li>
                  </ul>
                </div>
              </div>)}
            {messages.map((x) => (
              <div key={x.message_id} className={`chat ${x.role}`}>
                <div className="chat-who">{x.role === 'owner' ? 'You' : 'Campaign lead'}</div>
                <div className="chat-body">{x.body}</div>
                {x.proposal && <div className="small faint" style={{ marginTop: 4 }}>
                  Draft updated beside this.</div>}
              </div>))}
            {busy === 'thinking' && (
              <div className="chat"><div className="chat-who">Campaign lead</div>
                <div className="chat-body muted">
                  {search ? 'Reading your workspace and checking what is on…' : 'Thinking…'}
                </div></div>)}
            <div ref={endRef} />
          </div>
          <div className="card-foot stack" style={{ gap: 8 }}>
            {(!sel || thread) && thread?.status !== 'Approved' && (
              <CampaignPlanner key={JSON.stringify([resetPlan, sel, plan])}
                saved={plan} submit={values => send(undefined, values)}
                disabled={Boolean(busy) || !ready || (sel && m.loading)} />)}
            {/* Named, because it is no longer the only textarea on the page:
                the planning form above adds two, and anything looking for
                "the message box" by tag now finds the wrong one. */}
            <textarea aria-label="Message to the campaign agent" name="campaign-message"
              disabled={Boolean(busy)} value={draft} onChange={(e) => setDraft(e.target.value)}
              placeholder={thread ? 'Reply, or tell it what to change…'
                : 'What are you trying to sell, and to whom?'}
              style={{ minHeight: 64, width: '100%', padding: '8px 10px',
                       border: '1px solid var(--line)', borderRadius: 'var(--r-sm)',
                       background: 'var(--panel)' }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); }
              }} />
            <Dictate key={sel || 'new'} onText={(f) => setDraft((cur) => f(cur))} label="Say it instead" />
            {soon.length > 0 && (
              <div className="note plain small" data-occasions>
                <strong>Coming up.</strong>{' '}
                {soon.map((o, i) => (
                  <span key={o.occasion_id}>
                    {i ? ' · ' : ''}
                    <button className="link link-btn" type="button"
                      onClick={() => setDraft((cur) => (cur.trim()
                        ? `${cur.trim()} Build it around ${o.name}.`
                        : `A campaign for ${o.name}.`))}>
                      {o.name}
                    </button>
                    {' '}{spanLabel(o)}, {runUp(o).text}
                  </span>))}
                {' · '}
                <Link className="link" href="/occasions">The calendar</Link>
              </div>)}
            <div className="field" style={{ marginBottom: 9 }}>
              <label>Which market is this for</label>
              <input value={market || marketOf} placeholder="South India · Tamil Nadu · Gulf NRI · all of India"
                onChange={(e) => setMarket(e.target.value)} />
              <span className="hint">
                The single thing that most changes a campaign: the festival it is timed to, the
                language the copy is written in, and who is cast in the pictures. Leave it empty
                and it will ask.
              </span>
            </div>
            <div className="row wrap" style={{ gap: 7 }}>
              {MODES.map(([k, label, blurb]) => (
                <button key={k} className={`chip ${mode === k ? 'on' : ''}`} title={blurb}
                  onClick={() => setMode(k)}>{label}</button>))}
              <label className="row small" style={{ gap: 5, cursor: 'pointer' }}
                title="Lets it search the web for dates, festivals and what is working now.">
                <input type="checkbox" checked={search} style={{ width: 'auto' }}
                  onChange={(e) => setSearch(e.target.checked)} />
                Check what is on
              </label>
              <select value={provider} style={{ width: 'auto' }}
                onChange={(e) => setProvider(e.target.value)}>
                {PROVIDERS.map(([k]) => (
                  <option key={k} value={k}>{providerOption(k, keys)}</option>))}
              </select>
              <span className="spacer" />
              <button className="btn btn-primary btn-sm" onClick={() => send()}
                disabled={!draft.trim() || Boolean(busy) || !ready || !threadReady
                          || Boolean(sel && (!thread || m.loading))}>
                {busy === 'thinking' ? 'Working…' : 'Send'}</button>
            </div>
            {keys && !ready && (
              <div className="small faint">
                No key for {provider}. Add it in Supabase Edge Function secrets, or pick another.
              </div>)}
            {search && keys?.can_search && !keys.can_search[provider] && (
              <div className="small faint">
                {provider} cannot search the web, so this draft works from your workspace alone.
              </div>)}
          </div>
        </div>

        <div className="stack">
          {plan && <div className="note plain small">
            <strong>{plan.goal} · ₹{plan.budget} cap</strong>
            <div>{plan.start} → {plan.end} · {plan.channels.join(', ')}</div>
            <div>KPI targets: {plan.kpis}</div>
          </div>}
          {issues.length > 0 && <div className="note warn small" role="alert">
            <strong>Revise before approval</strong>
            <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
            <button className="btn btn-sm" disabled={Boolean(busy) || !ready || m.loading}
              onClick={() => send('Revise the proposal. ' + issues.join(' '))}>Ask for corrections</button>
          </div>}
          {!proposal
            ? <div className="card"><div className="card-body">
                <Empty title="No draft yet"
                  hint="The campaign appears here as soon as the agent has one." />
              </div></div>
            : <>
              {(proposal.options || []).length > 1 && (
                <div className="card" style={{ marginBottom: 14 }}>
                  <div className="card-head"><h3>Directions it considered</h3>
                    <span className="small muted">{proposal.options.length}</span></div>
                  <div className="card-body stack" style={{ gap: 9 }}>
                    {proposal.options.map((o, i) => (
                      <div key={i} className={`group-card${o.recommended ? ' on' : ''}`}
                        style={{ padding: '9px 11px', borderRadius: 8,
                                 border: '1px solid var(--line)' }}>
                        <div className="row wrap" style={{ gap: 6 }}>
                          <strong className="small">{o.name}</strong>
                          {o.recommended && <span className="badge b-green">Its pick</span>}
                        </div>
                        {o.spine && <div className="small" style={{ marginTop: 3 }}>{o.spine}</div>}
                        {o.why && <div className="small muted" style={{ marginTop: 3 }}>{o.why}</div>}
                        {o.trade_off && (
                          <div className="small faint" style={{ marginTop: 3 }}>
                            Costs: {o.trade_off}</div>)}
                        {!o.recommended && thread?.status !== 'Approved' && (
                          <button className="btn btn-sm" style={{ marginTop: 7 }}
                            disabled={Boolean(busy)}
                            onClick={() => send(`Build "${o.name}" instead. `
                              + `Keep everything else you can.`)}>
                            Build this one instead</button>)}
                      </div>))}
                  </div>
                </div>)}

              <div className="card">
                <div className="card-head"><h3>Platforms and formats</h3>
                  <span className="small muted">{mediaSummary(media)}</span></div>
                <div className="card-body">
                  {stage === 'plan' || replan
                    ? <MediaPlan rows={media} again={replan} writing={busy === 'thinking'} disabled={Boolean(busy) || !ready || !threadReady}
                        onApprove={(rows) => send(planApproved(rows), undefined, rows)}
                        onCancel={replan ? () => setReplan(false) : null} />
                    : <div className="stack" style={{ gap: 9 }}>
                        {media.map((r) => (
                          <div key={r.channel + r.format} className="small">
                            <strong>{r.count} × {kindName(r.format)}</strong> on {r.channel}
                            {r.why && <div className="muted">{r.why}</div>}</div>))}
                        {stage === 'posts' && (
                          <div><button className="btn btn-sm" disabled={Boolean(busy)} onClick={() => setReplan(true)}>
                            Change platforms and formats</button></div>)}
                      </div>}
                </div>
              </div>

              <div className="card">
                <div className="card-head"><h3>The campaign</h3>
                  <Badge>{thread?.status}</Badge></div>
                <div className="card-body stack" style={{ gap: 9 }}>
                  <div style={{ fontWeight: 600 }}>{proposal.campaign_name}</div>
                  <div className="small muted">{proposal.brief}</div>
                  <div className="row wrap" style={{ gap: 5 }}>
                    <span className="badge">{proposal.objective}</span>
                    <span className="badge">{proposal.channel}</span>
                    {proposal.budget ? <span className="badge">{money(proposal.budget)}</span> : null}
                    <span className="badge">{proposal.start_date} → {proposal.end_date}</span>
                  </div>
                  {proposal.spine && (
                    <div className="note small" data-spine>
                      <strong>The spine.</strong> {proposal.spine}
                    </div>)}
                  {proposal.occasion?.name && (
                    <div className="small"><strong>Built on:</strong> {proposal.occasion.name}
                      {proposal.occasion.why ? ` \u2014 ${proposal.occasion.why}` : ''}</div>)}
                  {proposal.offer && <div className="small"><strong>Offer:</strong> {proposal.offer}</div>}
                  <div className="small"><strong>Who it is for:</strong> {proposal.audience_note}</div>
                  <div className="small"><strong>Art direction:</strong> {proposal.art_direction}</div>
                  {proposal.casting && (
                    <div className="small"><strong>Casting:</strong> {proposal.casting}</div>)}
                  {(proposal.channel_plan || []).length > 0 && (
                    <div data-channel-plan>
                      <div className="small"><strong>Across the channels:</strong></div>
                      <div className="stack" style={{ gap: 6, marginTop: 5 }}>
                        {proposal.channel_plan.map((ch, i) => (
                          <div key={i} className="small" style={{ paddingLeft: 9,
                               borderLeft: '2px solid var(--line)' }}>
                            <strong>{ch.channel}</strong>
                            {ch.cadence ? <span className="faint"> · {ch.cadence}</span> : null}
                            {ch.role ? <div className="muted">{ch.role}</div> : null}
                            {ch.first_move ? <div>First move: {ch.first_move}</div> : null}
                            {ch.hands_off_to
                              ? <div className="faint">Hands off to {ch.hands_off_to}</div> : null}
                          </div>))}
                      </div>
                    </div>)}
                  {(proposal.six_cs || []).length > 0 && (
                    <div data-six-cs>
                      <div className="small"><strong>Its own check, the six C’s:</strong></div>
                      <div className="row wrap" style={{ gap: 5, marginTop: 5 }}>
                        {proposal.six_cs.map((x, i) => (
                          <span key={i}
                            className={`badge ${x.verdict === 'met' ? 'b-green' : 'b-amber'}`}
                            title={x.note || ''}>{x.c}</span>))}
                      </div>
                      {proposal.six_cs.filter((x) => x.verdict !== 'met').map((x, i) => (
                        <div key={i} className="small muted" style={{ marginTop: 4 }}>
                          <strong>{x.c}:</strong> {x.note}
                        </div>))}
                    </div>)}
                  {(proposal.pieces || []).length > 0 && (
                    <div className="small">
                      <strong>Pieces it sells:</strong>{' '}
                      {proposal.pieces.filter((x) => x.imagery !== 'ready').length} of{' '}
                      {proposal.pieces.length} still need a shoot
                    </div>)}
                  {proposal.test && (
                    <div className="small"><strong>What it tests:</strong> {proposal.test}</div>)}
                  {proposal.key_line && (
                    <div className="small"><strong>Key line on every platform:</strong> {proposal.key_line}</div>)}
                  {thread?.status !== 'Approved' && gaps.fix.length > 0 && (
                    <div className="note warn small" data-gaps>
                      <strong>Worth fixing first.</strong>
                      <ul>{gaps.fix.map((g) => <li key={g}>{g}</li>)}</ul>
                      <button className="btn btn-sm" disabled={Boolean(busy)}
                        onClick={() => send('Fix these and keep everything else the same: ' + gaps.fix.join(' '))}>
                        Ask it to fix these</button>
                    </div>)}
                  {stage === 'posts' && (
                    <>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label>Sizes for every post</label>
                        <div className="pill-row" role="group" aria-label="Sizes for every post">
                          {FORMAT_KEYS.map((k) => {
                            const all = posts.length > 0 && posts.every((x) => formatsOf(x).includes(k));
                            return (
                              <button key={k} type="button" className={`chip ${all ? 'on' : ''}`} aria-pressed={all}
                                disabled={Boolean(busy)} title={FORMATS[k].use}
                                onClick={() => setSizes(Object.fromEntries(posts.map((x, i) => {
                                  const has = formatsOf(x).filter((f) => f !== k);
                                  return [i, all ? has : [...has, k]];
                                })))}>{FORMATS[k].label}</button>);
                          })}
                        </div>
                        <span className="hint">
                          {!posts.some((x) => x.product_id)
                            ? 'No post names a piece from the catalogue, so none can be made.'
                            : `${planned.images} image${planned.images === 1 ? '' : 's'} in ${planned.shapes} `
                              + `size${planned.shapes === 1 ? '' : 's'}. This is the part that costs. `
                              + 'Change one post’s sizes under Posts.'}
                        </span>
                      </div>
                      {planned.images > 0 && (
                        <label className="row small" style={{ gap: 7 }}>
                          <input type="checkbox" checked={withImages} style={{ width: 'auto' }}
                            onChange={(e) => setWithImages(e.target.checked)} />
                          Make the images now. Untick to make them later, post by post.</label>)}
                      <button className="btn btn-primary btn-sm" onClick={approve}
                        disabled={Boolean(busy) || issues.length > 0}>
                        {busy === 'approve' ? 'Saving…' : busy === 'executing' ? 'Building it…'
                          : withImages && planned.images ? 'Approve the posts and make the images' : 'Approve the posts'}
                      </button>
                      <div className="small faint">
                        Writes the campaign and {(proposal.posts || []).length} posts, groups the
                        pieces into a collection, makes the tracked links and raises the tasks.
                        Every post then waits in Post review. It stops at Meta.
                      </div>
                    </>)}
                  {busy === 'executing' && step && (
                    <div className="note small"><strong>{step}</strong></div>)}
                  {ran && (
                    <div className={`note small ${ran.trouble.length ? 'warn' : 'good'}`}>
                      <strong>{ran.trouble.length ? 'Built, with some gaps.' : 'Built.'}</strong>
                      <ul>
                        {ran.done.map((d) => <li key={d}>{d}</li>)}
                        {ran.trouble.map((t) => <li key={t}><strong>{t}</strong></li>)}
                      </ul>
                      Nothing was sent to Meta or posted anywhere.{' '}
                      {thread?.campaign_id && <Link className="link" href={`/campaigns?id=${thread.campaign_id}`}>
                        See the posts and images</Link>}
                    </div>)}
                </div>
              </div>

              {posts.length > 0 && <div className="card">
                <div className="card-head"><h3>Posts</h3>
                  <span className="small faint">{(proposal.posts || []).length}</span></div>
                <div className="card-body stack" style={{ gap: 10 }}>
                  {posts.map((x, i) => (
                    <div key={i} style={{ borderLeft: '2px solid var(--line)', paddingLeft: 9 }}>
                      <div className="row" style={{ gap: 5 }}>
                        <span className="badge b-accent">Day {x.day_offset}</span>
                        {x.phase && <span className="badge">{x.phase}</span>}
                        <span className="small faint">{x.channel} · {x.placement}</span>
                      </div>
                      <div className="small" style={{ fontWeight: 600, marginTop: 3 }}>{x.title}</div>
                      <div className="small muted" style={{ marginTop: 2 }}>{x.body}</div>
                      {x.art_direction && <div className="small faint" style={{ marginTop: 3 }}>
                        Shot: {x.art_direction}</div>}
                      {x.cta && <div className="small faint">Next step: {x.cta}</div>}
                      {formatsOf(x).includes('reel') && <div style={{ marginTop: 6 }}><ShotList script={x.script} /></div>}
                      {formatsOf(x).includes('carousel') && (x.slides || []).length > 0 && (
                        <ol className="small muted" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                          {x.slides.map((sl, j) => (
                            <li key={j}>{[sl.headline, sl.line].filter(Boolean).join('. ') || 'Picture only'}</li>))}
                        </ol>)}
                      {thread?.status !== 'Approved' && x.product_id && (
                        <div style={{ marginTop: 7 }}>
                          <SizePicker post={x} disabled={Boolean(busy)}
                            onChange={(f) => setSizes((s) => ({ ...s, [i]: f }))} /></div>)}
                    </div>))}
                </div>
              </div>}

              {proposal.ad_plan && (
                <div className="card">
                  <div className="card-head"><h3>Meta ads</h3>
                    <span className="badge b-amber">Draft only</span></div>
                  <div className="card-body stack" style={{ gap: 10 }}>
                    <div className="note warn small">
                      <strong>Nothing here is live.</strong> This workspace is not connected to
                      Meta, so no campaign has been created and no money has moved. Copy it into
                      Ads Manager yourself.
                    </div>
                    {proposal.ad_plan.daily_budget ? (
                      <div className="small"><strong>Daily budget:</strong> {money(proposal.ad_plan.daily_budget)}</div>) : null}
                    {(proposal.ad_plan.ad_sets || []).map((a, i) => (
                      <div key={i} style={{ borderLeft: '2px solid var(--line)', paddingLeft: 9 }}>
                        <div className="small" style={{ fontWeight: 600 }}>{a.name}</div>
                        <div className="small faint">{a.platforms} · {a.placements} · {a.budget_share}</div>
                        <div className="small muted" style={{ marginTop: 3 }}>
                          {[a.audience, a.age, a.geography].filter(Boolean).join(' · ')}
                        </div>
                        {a.interests && <div className="small faint">Interests: {a.interests}</div>}
                        <div className="small" style={{ marginTop: 4 }}>{a.primary_text}</div>
                        <div className="small faint">{a.headline}{a.cta_button ? ` · ${a.cta_button}` : ''}</div>
                      </div>))}
                    {proposal.ad_plan.measurement && (
                      <div className="small"><strong>Watch:</strong> {proposal.ad_plan.measurement}</div>)}
                  </div>
                </div>)}
            </>}
        </div>
      </div>
    </Page>
  );
}
