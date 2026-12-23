'use client';
import { useRef, useState } from 'react';
import { useQuery, insertRow } from '@/lib/db';
import { uploadImage, renameImage, nameFor, altFor } from '@/lib/upload';
import { partFromName, partOptions, partGaps, kindFor } from '@/lib/parts';
import { Page, Badge, Empty, Loading, ErrorNote, when } from '@/components/ui';

// The names on the left are the ones the shoot itself knows.
const MODES = [['Editorial', 'Editorial, using your looks'], ['Clean', 'Studio still'], ['Fabric', 'Fabric laid out'],
  ['Mannequin', 'Mannequin'], ['Model', 'AI model'], ['Detail', 'Close-up']];

// A folder name carries the piece's name and often a number. The number is
// read as the stock code only when it leads, because "25 green silk" is piece
// 25 and "green silk 2" is almost certainly the second photograph set rather
// than stock code 2.
function readFolder(folder) {
  const clean = folder.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const lead = clean.match(/^(\d{1,6})[\s.\-)]+(.*)$/);
  const sku = lead ? lead[1] : '';
  const rest = (lead ? lead[2] : clean).trim();
  const name = rest.replace(/\b\w/g, (c) => c.toUpperCase());
  return { sku, name: name || clean, raw: folder };
}

// Everything the drop knows about one piece, before anybody has paid for
// anything. Nothing here is saved until it has been looked at.
// Which part names exist depends on the kind of thing, and the kind comes from
// the category and the material -- which the folder name may or may not say.
// A folder called "25 green silk" is a saree to its owner and a GENERIC object
// to the code, and a generic object has no pallu. So the words in the folder
// name are read for anything that names a kind, and whatever is found is shown
// for correction rather than applied silently.
const KIND_WORDS = [
  [/\bsarees?\b|\bsaris?\b|\blehengas?\b|\bdupattas?\b/i, 'category', 'Saree'],
  [/\bpashmina\b|\bcashmere\b|\bkani\b|\bsozni\b/i, 'category', 'Pashmina'],
  [/\bshawls?\b|\bstoles?\b|\bscarf\b|\bwraps?\b/i, 'category', 'Shawl'],
  [/\bnecklaces?\b|\bearrings?\b|\bbangles?\b|\bringss?\b|\bjhumkas?\b|\bpendants?\b/i,
   'category', 'Necklace'],
  [/\bdiamonds?\b|\bsolitaires?\b|\bpolki\b|\bkundan\b|\bjadau\b/i, 'fabric', 'Diamond'],
  [/\bsilks?\b|\bkatan\b|\btussar\b|\bmuga\b/i, 'fabric', 'Silk'],
  [/\bcottons?\b|\bkhadi\b|\blinen\b/i, 'fabric', 'Cotton'],
];

function kindGuess(text) {
  const out = { category: '', fabric: '' };
  for (const [re, field, value] of KIND_WORDS) {
    if (!out[field] && re.test(text)) out[field] = value;
  }
  // A saree is silk unless the folder says otherwise; naming the material is
  // what makes the saree vocabulary reachable at all.
  if (out.category && !out.fabric) out.fabric = 'Silk';
  return out;
}

function draftFrom(folder, files) {
  const read = readFolder(folder);
  const piece = { public_product_name: read.name, internal_sku: read.sku || null,
                  ...kindGuess(folder) };
  return {
    key: folder,
    folder,
    ...read,
    piece,
    // `auto` marks a part nobody has corrected, so changing the category can
    // re-read those without discarding a label set by hand.
    files: files.map((f) => ({ file: f, name: f.name,
                               part: partFromName(f.name, piece), auto: true })),
  };
}

export default function Bulk() {
  const pick = useRef(null);
  const [drafts, setDrafts] = useState([]);
  const [lookIds, setLookIds] = useState([]);
  const [mode, setMode] = useState('Editorial');
  const [count, setCount] = useState(1);
  const [brief, setBrief] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [said, setSaid] = useState(null);

  const working = busy !== '';

  const q = useQuery(async (c) => {
    const [looks, batches] = await Promise.all([
      c.from('looks').select('look_id,look_no,name,use_for,category,status')
        .eq('status', 'Ready').order('look_no'),
      c.from('batch_progress').select('*').order('created_at', { ascending: false }).limit(10),
    ]);
    return { looks: looks.data || [], batches: batches.data || [] };
  }, [said]);

  const looks = (q.data?.looks || []).filter((l) => l.use_for !== 'Campaign');
  const batches = q.data?.batches || [];
  const chosen = lookIds.length ? looks.filter((l) => lookIds.includes(l.look_id)) : looks;

  // Read the dropped tree. A folder arrives as a list of files whose
  // webkitRelativePath carries the folder it came from, which is the only
  // thing that says which photographs belong to the same piece.
  function take(fileList) {
    setErr('');
    const byFolder = new Map();
    for (const f of Array.from(fileList)) {
      if (!/^image\//.test(f.type)) continue;
      const rel = f.webkitRelativePath || f.name;
      const bits = rel.split('/').filter(Boolean);
      // The last segment is the file; the one before it is the piece. A single
      // wrapping folder around everything is not the piece.
      const folder = bits.length > 1 ? bits[bits.length - 2] : '(loose files)';
      if (!byFolder.has(folder)) byFolder.set(folder, []);
      byFolder.get(folder).push(f);
    }
    if (!byFolder.size) {
      setErr('No images in what you dropped. Folders of photographs, please.');
      return;
    }
    const next = [...byFolder.entries()].map(([folder, files]) => draftFrom(folder, files));
    setDrafts(next);
  }

  async function onDrop(e) {
    e.preventDefault();
    const items = e.dataTransfer?.items;
    if (!items?.length) return;
    // Folders dropped (rather than chosen) arrive as entries that have to be
    // walked. Only Chromium and Safari on a desktop can do this at all; on a
    // phone there is no folder to drop.
    const out = [];
    async function walk(entry, trail) {
      if (!entry) return;
      if (entry.isFile) {
        await new Promise((res) => entry.file((f) => {
          try { Object.defineProperty(f, 'webkitRelativePath', { value: trail + f.name }); }
          catch { /* already set */ }
          out.push(f); res();
        }, res));
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        for (;;) {
          const batch = await new Promise((res) => reader.readEntries(res, () => res([])));
          if (!batch.length) break;
          for (const child of batch) await walk(child, trail + entry.name + '/');
        }
      }
    }
    const entries = Array.from(items)
      .map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
    if (!entries.length) {
      setErr('This browser cannot read dropped folders. Use the Choose folders button instead.');
      return;
    }
    setBusy('reading');
    try { for (const en of entries) await walk(en, ''); take(out); }
    finally { setBusy(''); }
  }

  function setPart(key, idx, part) {
    setDrafts((ds) => ds.map((d) => d.key !== key ? d
      : { ...d, files: d.files.map((f, i) => i === idx ? { ...f, part, auto: false } : f) }));
  }

  function setField(key, field, value) {
    setDrafts((ds) => ds.map((d) => {
      if (d.key !== key) return d;
      const piece = { ...d.piece, [field]: value };
      // Changing the category or the material changes which part names exist,
      // so the filenames are read again against the new vocabulary. Anything
      // corrected by hand is left exactly as it was set.
      const reread = field === 'category' || field === 'fabric';
      const options = partOptions(piece);
      return {
        ...d,
        piece,
        files: !reread ? d.files : d.files.map((f) => f.auto
          ? { ...f, part: partFromName(f.name, piece) }
          : (options.includes(f.part) ? f : { ...f, part: 'Unlabelled', auto: true })),
      };
    }));
  }

  const ready = drafts.length > 0 && drafts.every((d) => d.piece.public_product_name?.trim())
    && (mode !== 'Editorial' || chosen.length > 0);
  const shortOfLooks = chosen.length > 0 && drafts.length > chosen.length;

  async function queueAll() {
    setErr(''); setBusy('queue');
    try {
      const batch = await insertRow('launch_batches', {
        title: `${drafts.length} pieces · ${when(new Date().toISOString())}`,
        look_ids: chosen.map((l) => l.look_id),
      });
      let position = 0;
      for (const d of drafts) {
        // One product, its photographs, and a job that something else will
        // pick up. Nothing is generated here: this page only writes down what
        // to do, so closing the tab cannot lose the work.
        const product = await insertRow('products', { ...d.piece, status: 'Draft' });
        const seen = {};
        for (const [i, f] of d.files.entries()) {
          const up = await uploadImage(f.file, 'inbox');
          const img = { ...up, part: f.part, generated: false };
          const n = (seen[f.part] = (seen[f.part] || 0) + 1);
          const moved = await renameImage(up.path, nameFor(product, { ...img, path: up.path }, n));
          await insertRow('product_images', {
            product_id: product.product_id,
            storage_path: moved.path, public_url: moved.url,
            original_filename: f.name, part: f.part,
            image_role: i === 0 ? 'Primary' : 'Gallery',
            is_primary: i === 0, generated: false,
            alt_text: altFor(product, img),
          });
        }
        // Round robin, so a batch of ten over six looks uses each of them
        // rather than the first one ten times.
        const look = mode === 'Editorial' && chosen.length ? chosen[position % chosen.length] : null;
        await insertRow('launch_jobs', {
          product_id: product.product_id,
          batch_id: batch.batch_id,
          folder_name: d.folder,
          stage: 'Photos',
          status: 'Queued',
          queue_state: 'Queued',
          position,
          look_id: look?.look_id || null,
          imagery_mode: mode,
          imagery_count: count,
          brief: brief || null,
          message: `Queued from folder "${d.folder}"`
            + (look ? ` with look ${look.look_no}.` : ' with no look set.'),
        });
        position += 1;
      }
      setDrafts([]); setSaid(Date.now());
    } catch (e) {
      setErr(e?.message || 'Could not queue these.');
    } finally { setBusy(''); }
  }

  return (
    <Page
      title="Bulk launch"
      sub="Drop a folder per piece. Nothing is generated until you have looked at what it read."
      actions={
        <button className="btn" onClick={() => pick.current?.click()} disabled={working}>
          Choose folders
        </button>
      }
    >
      <ErrorNote error={err || q.error} />

      <input ref={pick} type="file" accept="image/*" multiple webkitdirectory="" directory=""
        style={{ display: 'none' }} onChange={(e) => take(e.target.files)} />

      <div className="card dropzone" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
        <div className="card-body" style={{ textAlign: 'center' }}>
          <p style={{ margin: 0 }}>
            {busy === 'reading' ? 'Reading the folders…'
              : 'Drop folders here — one folder per piece, photographs inside.'}
          </p>
          <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>
            A folder called “25 green silk” becomes piece 25, “Green Silk”. Dropping folders
            needs a desktop browser; the button works everywhere.
          </p>
        </div>
      </div>

      {drafts.length > 0 && (
        <>
          <div className="card" style={{ marginTop: 14 }}>
            <div className="card-head"><h3>How these will be shot</h3></div>
            <div className="card-body">
              <div className="form-grid">
                <label className="field">Mode
                  <select value={mode} disabled={working} onChange={(e) => setMode(e.target.value)}>
                    {MODES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                  </select></label>
                <label className="field">Frames each
                  <input type="number" min="1" max="4" value={count} disabled={working}
                    onChange={(e) => setCount(Math.max(1, Math.min(4, Number(e.target.value) || 1)))} /></label>
                <label className="field">Brief for all of them
                  <input value={brief} disabled={working} placeholder="optional"
                    onChange={(e) => setBrief(e.target.value)} /></label>
              </div>

              {mode !== 'Editorial' && (
                <p className="muted" style={{ marginTop: 10 }}>Looks are only used by the editorial style.</p>)}
              {mode === 'Editorial' && <div className="row" style={{ gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
                <span className="muted" style={{ fontSize: 12, alignSelf: 'center' }}>Looks to rotate</span>
                {looks.map((l) => (
                  <button key={l.look_id} type="button" disabled={working}
                    className={`chip ${lookIds.includes(l.look_id) || !lookIds.length ? 'on' : ''}`}
                    onClick={() => setLookIds((v) => v.includes(l.look_id)
                      ? v.filter((x) => x !== l.look_id) : [...v, l.look_id])}>
                    {l.look_no}. {l.name}
                  </button>
                ))}
              </div>}

              {mode === 'Editorial' && shortOfLooks && (
                // Said plainly rather than fixed quietly. "A unique look per
                // piece" turning into "look 1 again" is the kind of thing you
                // only notice in the finished gallery.
                <p className="muted" style={{ marginTop: 10 }}>
                  {drafts.length} pieces and {chosen.length} looks — each look will be used
                  about {Math.ceil(drafts.length / chosen.length)} times. Add more looks first
                  if every piece has to be different.
                </p>
              )}
              {mode === 'Editorial' && !looks.length && (
                <p className="muted" style={{ marginTop: 10 }}>
                  No looks are ready. Read one in the Look library first, or choose another style.
                </p>
              )}
            </div>
          </div>

          {drafts.map((d) => {
            const gaps = partGaps(d.files.map((f) => f.part), d.piece);
            const options = partOptions(d.piece);
            return (
              <div key={d.key} className="card" style={{ marginTop: 14 }}>
                <div className="card-head">
                  <h3>{d.folder}</h3>
                  <Badge>{d.files.length} photos</Badge>
                </div>
                <div className="card-body">
                  <div className="form-grid">
                    <label className="field">Name
                      <input value={d.piece.public_product_name} disabled={working}
                        onChange={(e) => setField(d.key, 'public_product_name', e.target.value)} /></label>
                    <label className="field">Stock code
                      <input value={d.piece.internal_sku || ''} disabled={working}
                        onChange={(e) => setField(d.key, 'internal_sku', e.target.value)} /></label>
                    <label className="field">Category
                      <input value={d.piece.category || ''} placeholder="Saree, Shawl, Necklace…"
                        disabled={working}
                        onChange={(e) => setField(d.key, 'category', e.target.value)} /></label>
                    <label className="field">Fabric or material
                      <input value={d.piece.fabric || ''} placeholder="Silk, Pashmina, Diamond…"
                        disabled={working}
                        onChange={(e) => setField(d.key, 'fabric', e.target.value)} /></label>
                  </div>
                  <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                    Category and material decide which part names exist — a necklace has a centre
                    stone, a saree has a pallu. Set them before correcting the parts below.
                  </p>

                  <div className="t-wrap" style={{ marginTop: 12 }}>
                    <table className="table">
                      <thead><tr><th>File</th><th style={{ width: 180 }}>Shows</th></tr></thead>
                      <tbody>
                        {d.files.map((f, i) => (
                          <tr key={f.name + i}>
                            <td className="mono" style={{ fontSize: 11 }}>{f.name}</td>
                            <td>
                              <select value={f.part} disabled={working}
                                onChange={(e) => setPart(d.key, i, e.target.value)}>
                                {options.map((o) => <option key={o}>{o}</option>)}
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {gaps.length > 0 && (
                    <ul className="muted" style={{ fontSize: 12, marginTop: 10 }}>
                      {gaps.map((g) => <li key={g}>{g}</li>)}
                    </ul>
                  )}
                </div>
              </div>
            );
          })}

          <div className="row" style={{ gap: 10, marginTop: 14, alignItems: 'center' }}>
            <button className="btn btn-primary" onClick={queueAll} disabled={working || !ready}>
              {busy === 'queue' ? 'Queuing…' : `Queue ${drafts.length} launches`}
            </button>
            <button className="btn btn-ghost" onClick={() => setDrafts([])} disabled={working}>
              Discard
            </button>
            <span className="muted" style={{ fontSize: 12 }}>
              Roughly {drafts.length * count} frames, generated one piece at a time. You can close
              this tab once they are queued.
            </span>
          </div>
        </>
      )}

      <div className="card" style={{ marginTop: 18 }}>
        <div className="card-head"><h3>Batches</h3></div>
        {q.loading ? <Loading /> : batches.length === 0 ? (
          <Empty title="Nothing queued yet" hint="Drop some folders above." />
        ) : (
          <div className="t-wrap">
            <table className="table">
              <thead><tr>
                <th>Batch</th><th>State</th><th className="num">Done</th>
                <th className="num">Left</th><th className="num">Failed</th><th>Started</th>
              </tr></thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.batch_id}>
                    <td>{b.title}</td>
                    <td><Badge>{b.state}</Badge></td>
                    <td className="num">{b.done}</td>
                    <td className="num">{b.queued + b.running}</td>
                    <td className="num">{b.failed}</td>
                    <td className="muted">{when(b.created_at, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Page>
  );
}
