'use client';
import { Suspense, useEffect, useState } from 'react';
import { Page, Loading, ErrorNote } from '@/components/ui';
import { useSession } from '@/lib/session';
import { runBlog, PROVIDERS, firstWithKey } from '@/lib/assist';

const initial = { topic:'', audience:'', keywords:'', tone:'Friendly', words:600, notes:'' };

function Writer({ storageKey }) {
  const [brief, setBrief] = useState(initial);
  const [draft, setDraft] = useState(null);
  const [previous, setPrevious] = useState(null);
  const [revision, setRevision] = useState('');
  const [keys, setKeys] = useState(null);
  const [provider, setProvider] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [storage, setStorage] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved?.brief && typeof saved.brief.topic === 'string') {
        setBrief({...initial,...saved.brief});
        if (typeof saved.draft?.body === 'string') setDraft(saved.draft);
      }
    } catch { setStorage('Browser storage unavailable. Download your article before leaving.'); }
    setLoaded(true);
  }, [storageKey]);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({brief,draft}));
      setStorage('Latest draft saved in this browser only.');
    } catch { setStorage('Unable to save locally. Download your article before leaving.'); }
  }, [loaded,brief,draft,storageKey]);

  async function connect() {
    setKeys(null); setError(''); setProvider('');
    try {
      const available = await runBlog({action:'health'});
      setKeys(available);
      setProvider(firstWithKey(available,''));
    } catch (e) { setKeys({}); setError(e.message); }
  }
  useEffect(() => { connect(); }, []);

  async function write(revise) {
    if (!brief.topic.trim() || !provider || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await runBlog({action:'write', provider, brief:revise
        ? {...brief, draft, revision:revision.trim()} : brief});
      if (!['title','description','body'].every(k => typeof result.draft?.[k] === 'string' && result.draft[k].trim()))
        throw Error('Incomplete draft. Try again.');
      setPrevious(draft); setDraft(result.draft); setRevision('');
      setNotice('Draft ready. Review facts and links before publishing.');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  const text = draft ? '# ' + draft.title + '\n\n' + draft.body : '';
  async function copy() {
    try { await navigator.clipboard.writeText(text); setNotice('Article copied.'); }
    catch { setNotice('Clipboard unavailable. Select the text or download the article.'); }
  }
  const field = k => ({id:k, value:brief[k], disabled:busy,
    onChange:e=>setBrief({...brief,[k]:k==='words'?Number(e.target.value):e.target.value})});
  const edit = k => ({id:k,value:draft[k], disabled:busy,
    onChange:e=>{ setDraft({...draft,[k]:e.target.value}); setNotice(''); }});
  const ready = loaded && !busy && provider && brief.topic.trim();
  return <Page title="Blog writer" sub="From a topic to a first draft. Nothing is posted automatically.">
    <ErrorNote error={error}/>
    <div className="row wrap" style={{alignItems:'flex-start',gap:16}}>
      <section className="card" style={{flex:'1 1 300px',minWidth:0}}>
        <div className="card-head"><h3>Article brief</h3></div>
        <div className="card-body stack" style={{gap:10}}>
          <div className="field"><label htmlFor="topic">Topic (required)</label>
            <textarea {...field('topic')} maxLength={300} placeholder="How to choose a silk saree for a summer wedding" /></div>
          <div className="field"><label htmlFor="audience">Who is reading?</label>
            <input {...field('audience')} maxLength={300} placeholder="First-time buyers in India" /></div>
          <div className="field"><label htmlFor="keywords">Search keywords</label>
            <input {...field('keywords')} maxLength={300} placeholder="lightweight silk, wedding sarees" /></div>
          <div className="row wrap">
            <div className="field"><label htmlFor="tone">Tone</label><select {...field('tone')}>
              {['Friendly','Expert','Playful','Editorial'].map(t=><option key={t}>{t}</option>)}</select></div>
            <div className="field"><label htmlFor="words">Target length</label><select {...field('words')}>
              {[300,600,1000].map(n=><option key={n} value={n}>{n} words</option>)}</select></div>
          </div>
          <div className="field"><label htmlFor="notes">Brand details and instructions</label>
            <textarea {...field('notes')} maxLength={4000} placeholder="Add facts, language, links or a call to action." /></div>
          <div className="field"><label htmlFor="provider">AI provider</label>
            <select id="provider" disabled={busy || !provider} value={provider} onChange={e=>setProvider(e.target.value)}>
              {!provider && <option value="">{keys?'No provider available':'Connecting…'}</option>}
              {PROVIDERS.filter(([id])=>keys?.[id]).map(([id,name])=><option value={id} key={id}>{name}</option>)}
            </select></div>
          {keys && !provider && <button className="btn" onClick={connect}>Check connection again</button>}
          <button className="btn btn-primary" disabled={!ready} onClick={()=>write(false)}>
            {busy?'Writing…':draft?'Write a fresh version':'Write article'}</button>
          <span className="hint">Your brief goes to the selected provider. Keep private customer details out of it.</span>
        </div>
      </section>
      <section className="card" style={{flex:'2 1 480px',minWidth:0}}>
        <div className="card-head"><h3>Your draft</h3></div>
        <div className="card-body stack" style={{gap:12}}>
          <div role="status" className="small">{notice || storage}</div>
          {!draft ? <div className="note plain">Enter a topic and choose Write article. Your headline, search description and full article will appear here.</div> : <>
            <div className="field"><label htmlFor="title">Headline</label><input {...edit('title')}/></div>
            <div className="field"><label htmlFor="description">Search description · {draft.description.length} characters</label>
              <textarea {...edit('description')}/></div>
            <div className="field"><label htmlFor="body">Article · {draft.body.match(/[^\s#]+/g)?.length || 0} words</label>
              <textarea {...edit('body')} style={{minHeight:390,lineHeight:1.65}}/></div>
            <div className="row wrap">
              <button className="btn" onClick={copy}>Copy article</button>
              <a className="btn" download="article.md" href={'data:text/markdown;charset=utf-8,'+encodeURIComponent(text)}>Download Markdown</a>
              {previous && <button className="btn" disabled={busy} onClick={()=>{setDraft(previous);setPrevious(draft);setNotice('Versions switched.');}}>Swap versions</button>}
            </div>
            <div className="field"><label htmlFor="revision">Ask for changes</label>
              <input id="revision" disabled={busy} maxLength={1000} placeholder="Shorten the introduction and add a checklist"
                value={revision} onChange={e=>setRevision(e.target.value)}/></div>
            <button className="btn btn-primary" disabled={!ready || !revision.trim()} onClick={()=>write(true)}>Revise current draft</button>
            <span className="hint">Revisions send the current text and brief. {storage}</span>
          </>}
        </div>
      </section>
    </div>
  </Page>;
}

export default function Blog() {
  const {user} = useSession();
  return <Suspense fallback={<Loading/>}>{user ? <Writer key={user.id} storageKey={'cos-blog-v1-'+user.id}/> : <Loading/>}</Suspense>;
}
