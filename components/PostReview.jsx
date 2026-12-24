'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, updateRow, removeRow } from '@/lib/db';
import { useSession, canManage } from '@/lib/session';
import { CLEARED, postGaps } from '@/lib/postReview.mjs';
import { scriptSeconds } from '@/lib/mediaPlan.mjs';
import { deleteImage } from '@/lib/upload';
import { FORMATS, FORMAT_KEYS, formatsOf, missingFor, sizeOf } from '@/lib/formats.mjs';
import { makeCreatives, drawCreative, downloadCreative } from '@/lib/creatives';
import { Badge, Empty, ErrorNote, Loading, money, when } from './ui';

// The sizes one post is made in. Used before approval, on the plan, and after
// it, on the campaign, so it changes nothing itself.
export function SizePicker({ post, onChange, disabled }) {
  const on = formatsOf(post);
  return (
    <div className="pill-row" role="group" aria-label={`Sizes for ${post.title || 'this post'}`}>
      {FORMAT_KEYS.map((k) => (
        <button key={k} type="button" disabled={disabled} aria-pressed={on.includes(k)}
          className={`chip ${on.includes(k) ? 'on' : ''}`} title={`${sizeOf(k)}. ${FORMATS[k].use}`}
          onClick={() => onChange(FORMAT_KEYS.filter((x) => (x === k ? !on.includes(k) : on.includes(x))))}>
          {FORMATS[k].label}</button>))}
    </div>
  );
}

function Frame({ post, asset, words, busy, canDrop, onChange, onDrop, onError }) {
  const ref = useRef(null);
  const [head, setHead] = useState(asset.headline || '');
  const f = FORMATS[asset.format] || FORMATS.feed;
  useEffect(() => {
    let live = true;
    const off = document.createElement('canvas');
    drawCreative(off, asset, words, 420 / f.w).then(() => {
      if (!live || !ref.current) return;
      ref.current.width = off.width; ref.current.height = off.height;
      ref.current.getContext('2d').drawImage(off, 0, 0);
    }).catch((e) => live && onError(e.message || String(e)));
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset.public_url, asset.headline, asset.line, asset.format, words]);
  const wrong = asset.check_result && asset.check_result.match === false;
  const get = () => downloadCreative(post, asset, words).catch((e) => onError(e.message || String(e)));
  return (
    <div>
      <div className="shot" style={{ aspectRatio: `${f.w} / ${f.h}` }}>
        <canvas ref={ref} role="img" aria-label={asset.alt_text || f.label} className="creative" />
        {canDrop && <button type="button" onClick={() => onDrop(asset)} disabled={busy} title="Delete this one">×</button>}
        {wrong && <span className="shot-flag" title={(asset.check_result.differences || []).join(' ')}>Check the piece</span>}
      </div>
      <input value={head} onChange={(e) => setHead(e.target.value)} placeholder="Words on the image"
        aria-label={`Words on ${f.label.toLowerCase()} ${asset.slide_no || 1}`} style={{ marginTop: 6 }}
        onBlur={() => head !== (asset.headline || '') && onChange(asset, { headline: head.trim() || null })} />
      <button type="button" className="btn btn-sm" style={{ marginTop: 6 }} onClick={get}>
        {asset.format === 'carousel' ? `Download slide ${asset.slide_no || 1}` : 'Download'}</button>
    </div>
  );
}

// The words of a post, edited where they are reviewed.
function Words({ post, onSave }) {
  const start = { title: post.title || '', body: post.body || '', hashtags: post.hashtags || '', cta: post.cta || '' };
  const [v, setV] = useState(start);
  const key = JSON.stringify(start);
  useEffect(() => { setV(JSON.parse(key)); }, [key]);
  const changed = JSON.stringify(v) !== key;
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const id = (k) => `${k}-${post.post_id}`;
  const [copied, setCopied] = useState(false);
  return (
    <div className="stack" style={{ gap: 9 }}>
      <div className="field"><label htmlFor={id('title')}>{/mail/i.test(post.channel || '') ? 'Subject line' : 'Title'}</label>
        <input id={id('title')} value={v.title} onChange={set('title')} /></div>
      <div className="field"><label htmlFor={id('body')}>Caption</label>
        <textarea id={id('body')} rows={6} value={v.body} onChange={set('body')} /></div>
      <div className="field"><label htmlFor={id('tags')}>Hashtags</label>
        <input id={id('tags')} value={v.hashtags} onChange={set('hashtags')} /></div>
      <div className="field"><label htmlFor={id('cta')}>What they do next</label>
        <input id={id('cta')} value={v.cta} onChange={set('cta')} /></div>
      <div className="row wrap" style={{ gap: 8 }}>
        {changed && <button type="button" className="btn btn-primary btn-sm" onClick={() => onSave(v)}>Save words</button>}
        <button type="button" className="btn btn-sm" onClick={() => navigator.clipboard
          .writeText([v.body, v.cta, v.hashtags].filter(Boolean).join('\n\n')).then(() => setCopied(true)).catch(() => {})}>
          {copied ? 'Copied' : 'Copy caption'}</button>
      </div>
    </div>
  );
}

// A reel's words: what to film, shot by shot. Shown before approval in the
// studio and after it in the review.
export function ShotList({ script }) {
  if (!script?.scenes?.length) return null;
  return (
    <div className="small" data-shot-list>
      <strong>Shot list, about {scriptSeconds(script)} seconds</strong>
      <ol className="muted" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
        {script.scenes.map((s, i) => (
          <li key={i}>{s.seconds ? `${s.seconds}s. ` : ''}{s.shot}
            {s.on_screen && <div className="faint">On screen: {s.on_screen}</div>}
            {s.voice && <div className="faint">Said: {s.voice}</div>}</li>))}
      </ol>
      {script.sound && <div className="faint" style={{ marginTop: 5 }}>Sound: {script.sound}</div>}
    </div>
  );
}

function Video({ post, onSave }) {
  const [url, setUrl] = useState(post.video_url || '');
  useEffect(() => setUrl(post.video_url || ''), [post.video_url]);
  const id = `video-${post.post_id}`;
  return (
    <form className="stack" style={{ gap: 9, marginTop: 14 }}
      onSubmit={(e) => { e.preventDefault(); onSave({ video_url: url.trim() || null }); }}>
      <ShotList script={post.script} />
      <div className="field" style={{ marginBottom: 0 }}><label htmlFor={id}>Link to the finished video</label>
        <input id={id} type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
        <span className="hint">The CRM makes the cover and the shot list. Making the video here needs a video service, which is not connected yet.</span></div>
      <div className="row" style={{ gap: 8 }}>
        {url.trim() !== (post.video_url || '') && <button className="btn btn-sm">Save link</button>}
        {/^https?:/i.test(post.video_url || '') && <a className="link small" href={post.video_url} target="_blank" rel="noreferrer">Watch it</a>}
      </div>
    </form>
  );
}

function Facts({ post }) {
  const c = post.campaigns, p = post.products;
  const span = c && [c.start_date, c.end_date].filter(Boolean).map((d) => when(d)).join(' to ');
  const rows = [
    ['Goes on', [post.channel, post.placement].filter(Boolean).join(', ')],
    ['Date', post.scheduled_for ? when(post.scheduled_for) : 'Not set'], ['Part', post.phase],
    ['Piece', p ? [p.public_product_name, p.retail_price ? money(p.retail_price) : 'No price'].join(', ') : null],
    ['Campaign', c && <Link className="link" href={`/campaigns?id=${post.campaign_id}`}>{c.campaign_name}</Link>],
    ['Goal', c?.objective], ['Audience', c?.audience_note || c?.audience_type], ['Market', c?.market],
    ['Occasion', c?.occasion_name], ['Key line', c?.key_line], ['Offer', c?.offer], ['Runs', span],
    ['Budget', c?.budget ? money(c.budget) : null],
    ['Testing', c?.test_plan],
    ['Paid ads', (c?.ad_plan?.ad_sets || []).map((a) => a.name).join(', ')],
  ].filter(([, v]) => v);
  return (
    <dl className="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  );
}

// Everything about a post in one place: its images, its words, the campaign it
// belongs to and what is still missing. An owner or admin approves from here,
// and the database refuses anyone else.
export default function PostReview({ posts, title = 'Posts and images', onChange, empty }) {
  const { profile } = useSession();
  const boss = canManage(profile?.role);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [trouble, setTrouble] = useState([]);
  const [words, setWords] = useState(true);
  const [asking, setAsking] = useState({ id: null, note: '' });
  const ids = posts.map((p) => p.post_id);
  const q = useQuery(async (c) => {
    const [assets, brand] = await Promise.all([
      ids.length ? c.from('campaign_assets').select('*').in('post_id', ids).order('slide_no').order('created_at')
        : { data: [] },
      c.from('settings').select('setting_value').eq('setting_key', 'brand_name').maybeSingle(),
    ]);
    if (assets.error) throw assets.error;
    return { assets: assets.data || [], brand: brand.data?.setting_value || '' };
  }, [ids.join()]);
  const assets = q.data?.assets || [];
  const mark = words ? { brand: q.data?.brand || '' } : null;
  const mine = (post) => assets.filter((a) => a.post_id === post.post_id);
  const left = (post) => (post.product_id ? missingFor(post, mine(post)).length : 0);
  const todo = posts.reduce((n, p) => n + left(p), 0);

  async function run(job) {
    setErr('');
    try { await job(); } catch (e) { setErr(e.message || String(e)); }
  }
  async function make(list) {
    setBusy('Starting…'); setTrouble([]);
    await run(async () => {
      const out = await makeCreatives({ posts: list, assets, onStep: setBusy, onMade: () => q.reload() });
      setTrouble(out.trouble);
    });
    setBusy(''); q.reload();
  }
  const save = (post, patch) => run(async () => {
    await updateRow('campaign_posts', 'post_id', post.post_id, patch); onChange?.();
  });
  const change = (asset, patch) => run(async () => {
    await updateRow('campaign_assets', 'asset_id', asset.asset_id, patch); q.reload(); onChange?.();
  });
  const drop = (asset) => run(async () => {
    await removeRow('campaign_assets', 'asset_id', asset.asset_id);
    if (asset.storage_path) await deleteImage(asset.storage_path).catch(() => {});
    q.reload();
  });
  const getAll = (post, list) => run(async () => { for (const a of list) await downloadCreative(post, a, mark); });

  return (
    <div className="card" data-post-review>
      <div className="card-head"><h3>{title}</h3>
        <label className="row small" style={{ gap: 6 }}>
          <input type="checkbox" checked={words} onChange={(e) => setWords(e.target.checked)} style={{ width: 'auto' }} />
          Words on images</label></div>
      <ErrorNote error={q.error || err} />
      {posts.length === 0 ? <Empty title={empty?.title || 'No posts yet'} hint={empty?.hint || 'Add a post, then make its images here.'} />
        : q.loading && !q.data ? <Loading /> : (
        <div className="card-body stack" style={{ gap: 26 }}>
          {busy && <div className="note small" role="status"><strong>{busy}</strong></div>}
          {trouble.length > 0 && (
            <div className="note warn small"><strong>Some were not made.</strong>
              <ul>{trouble.map((t) => <li key={t}>{t}</li>)}</ul></div>)}
          {todo > 0 && !busy && (
            <div className="row wrap" style={{ gap: 10 }}>
              <button className="btn btn-primary btn-sm" onClick={() => make(posts)}>
                Make {todo} image{todo === 1 ? '' : 's'}</button>
              <span className="small faint">Each one is paid for on your Gemini key.</span>
            </div>)}
          {posts.map((post) => {
            const own = mine(post);
            const gaps = postGaps(post, own);
            const cleared = CLEARED.includes(post.status);
            const shown = FORMAT_KEYS.filter((k) => own.some((a) => (a.format || 'feed') === k));
            return (
              <section key={post.post_id} className="post-review" aria-label={post.title || 'Untitled post'}>
                <div>
                  <div className="row wrap" style={{ gap: 8, marginBottom: 9 }}>
                    <strong>{post.title || 'Untitled post'}</strong><Badge>{post.status}</Badge>
                  </div>
                  {post.product_id
                    ? <SizePicker post={post} disabled={Boolean(busy)} onChange={(formats) => save(post, { formats })} />
                    : <div className="small muted">No piece is attached, so there are no images to make.</div>}
                  {left(post) > 0 && !busy && todo !== left(post) && (
                    <button className="btn btn-sm" style={{ marginTop: 9 }} onClick={() => make([post])}>
                      Make {left(post)} for this post</button>)}
                  {shown.map((k) => {
                    const list = own.filter((a) => (a.format || 'feed') === k);
                    return (
                      <div key={k} style={{ marginTop: 14 }}>
                        <div className="row small" style={{ gap: 8, marginBottom: 6 }}>
                          <span>{FORMATS[k].label}{k === 'reel' ? ' cover' : ''}</span><span className="faint">{sizeOf(k)}</span>
                          <span className="spacer" />
                          {list.length > 1 && (
                            <button className="btn btn-sm" onClick={() => getAll(post, list)}>Download all</button>)}
                        </div>
                        <div className={`creatives ${FORMATS[k].w > FORMATS[k].h ? 'across' : ''}`}>
                          {list.map((a) => (
                            <Frame key={a.asset_id} post={post} asset={a} words={mark} busy={Boolean(busy)} canDrop={boss}
                              onChange={change} onDrop={drop} onError={setErr} />))}
                        </div>
                      </div>);
                  })}
                  {formatsOf(post).includes('reel') && <Video post={post} onSave={(v) => save(post, v)} />}
                </div>
                <div className="stack" style={{ gap: 14 }}>
                  <Words post={post} onSave={(v) => save(post, v)} />
                  <Facts post={post} />
                  {post.review_note && post.status === 'Changes asked' && (
                    <div className="note warn small"><strong>Changes asked for.</strong> {post.review_note}</div>)}
                  {gaps.length > 0 && !cleared && (
                    <div className="note plain small"><strong>Before this can go out</strong>
                      <ul>{gaps.map((g) => <li key={g}>{g}</li>)}</ul></div>)}
                  {cleared && post.reviewed_at && (
                    <div className="small faint">Approved {when(post.reviewed_at)}. Post it on {post.channel} yourself; nothing is sent from here.</div>)}
                  <div className="row wrap" style={{ gap: 8 }}>
                    {!cleared && boss && (<>
                      <button className="btn btn-primary btn-sm" disabled={gaps.length > 0 || Boolean(busy)}
                        onClick={() => save(post, { status: 'Approved', review_note: null })}>Approve post</button>
                      <button className="btn btn-sm" onClick={() => setAsking({ id: post.post_id, note: post.review_note || '' })}>
                        Ask for changes</button></>)}
                    {!cleared && !boss && post.status !== 'In review' && (
                      <button className="btn btn-primary btn-sm" onClick={() => save(post, { status: 'In review' })}>
                        Send for review</button>)}
                    {!cleared && !boss && post.status === 'In review' && (
                      <span className="small faint">Waiting for an owner or admin.</span>)}
                    {cleared && post.status !== 'Published' && (
                      <button className="btn btn-sm" onClick={() => save(post, { status: 'Published' })}>Mark as posted</button>)}
                  </div>
                  {asking.id === post.post_id && (
                    <form className="stack" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault();
                      save(post, { status: 'Changes asked', review_note: asking.note.trim() }); setAsking({ id: null, note: '' }); }}>
                      <div className="field"><label htmlFor={`note-${post.post_id}`}>What should change?</label>
                        <textarea id={`note-${post.post_id}`} required rows={3} value={asking.note}
                          onChange={(e) => setAsking({ id: post.post_id, note: e.target.value })} /></div>
                      <div className="row" style={{ gap: 8 }}>
                        <button className="btn btn-primary btn-sm">Send back</button>
                        <button type="button" className="btn btn-sm" onClick={() => setAsking({ id: null, note: '' })}>Cancel</button></div>
                    </form>)}
                </div>
              </section>);
          })}
        </div>)}
    </div>
  );
}

// What a page has to read for the review to show everything.
export const POST_COLUMNS = '*,products(public_product_name,status,availability,retail_price),'
  + 'campaigns(campaign_name,objective,audience_type,audience_note,market,occasion_name,key_line,spine,offer,'
  + 'start_date,end_date,budget,test_plan,ad_plan,art_direction,casting,look_id,thread_id)';
