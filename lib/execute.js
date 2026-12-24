'use client';
import { sb, insertRow } from './db';
import { slug } from './upload';
import { campaignTarget } from './launchState.mjs';
import { makeCreatives } from './creatives';
import { countImages, formatsOf } from './formats.mjs';

// Approving a campaign is the moment it stops being words. Each step below does
// one real thing and reports it, so a failure halfway leaves a clear record of
// what happened rather than a half-built campaign nobody can account for.
const CODE = () => Math.random().toString(36).slice(2, 8);

export async function executeCampaign({ proposal, campaign, thread, makeImages = true, onStep }) {
  const done = [];
  const trouble = [];
  const say = (text) => { if (onStep) onStep(text); };

  // 1. A collection, so the campaign's pieces hang together in the catalogue.
  const ids = [...new Set((proposal.posts || []).map((p) => p.product_id).filter(Boolean))];
  let collection = null;
  if (ids.length) {
    try {
      say('Grouping the pieces into a collection…');
      collection = await insertRow('collections', {
        name: proposal.campaign_name, slug: slug(proposal.campaign_name, 'campaign'),
        kind: 'Collection', description: proposal.brief || null,
        story: proposal.art_direction || null, status: 'Active',
      });
      const rows = ids.map((pid) => ({ collection_id: collection.collection_id, product_id: pid }));
      const { error } = await sb().from('product_collections').insert(rows);
      if (error) throw error;
      done.push(`Collection "${proposal.campaign_name}" with ${ids.length} piece${ids.length === 1 ? '' : 's'}`);
    } catch (e) { trouble.push(`Collection: ${e.message || e}`); }
  }

  // 2. One tracked link per ad set, plus one for the collection, so what sells
  //    can be told apart from what merely ran.
  try {
    say('Making the tracked links…');
    // A link has to lead somewhere real: the shop if there is one, otherwise a
    // WhatsApp chat about the campaign.
    const { data: set, error: setErr } = await sb().from('settings').select('setting_key,setting_value')
      .in('setting_key', ['storefront_url', 'whatsapp_number']);
    if (setErr) throw setErr;
    const val = (k) => String((set || []).find((x) => x.setting_key === k)?.setting_value || '').trim();
    const where = campaignTarget({ shop: val('storefront_url'), number: val('whatsapp_number'),
      slug: collection?.slug, name: proposal.campaign_name });
    if (!where) throw new Error('add your shop address or WhatsApp number in Settings, then make the links on Tracked links.');
    const links = [];
    if (collection) {
      links.push({ code: CODE(), label: `${proposal.campaign_name} — organic`,
        ...where,
        collection_id: collection.collection_id, campaign_id: campaign.campaign_id });
    }
    (proposal.ad_plan?.ad_sets || []).forEach((a) => {
      links.push({ code: CODE(), label: `${proposal.campaign_name} — ${a.name}`,
        ...where,
        collection_id: collection?.collection_id ?? null, campaign_id: campaign.campaign_id });
    });
    if (links.length) {
      const { error } = await sb().from('links').insert(links);
      if (error) throw error;
      done.push(`${links.length} tracked link${links.length === 1 ? '' : 's'}`);
    }
  } catch (e) { trouble.push(`Tracked links: ${e.message || e}`); }

  // 3. The work someone actually has to do, dated.
  try {
    say('Raising the tasks…');
    const start = proposal.start_date || new Date().toISOString().slice(0, 10);
    const before = (days) => {
      const d = new Date(start); d.setDate(d.getDate() - days);
      return d.toISOString().slice(0, 10);
    };
    const tasks = [
      { title: `Review the posts for ${proposal.campaign_name}`,
        detail: 'Open Post review. Check each image against the real piece, the caption and the campaign details, then approve.',
        due_on: before(2), status: 'To do', priority: 'High',
        campaign_id: campaign.campaign_id },
      { title: `Set up the Meta ads for ${proposal.campaign_name}`,
        detail: (proposal.ad_plan?.ad_sets || []).map((a) =>
          `${a.name}: ${a.audience}, ${a.geography}, ${a.budget_share}`).join('\n')
          || 'No ad plan drafted.',
        due_on: before(1), status: 'To do', priority: 'High',
        campaign_id: campaign.campaign_id },
      { title: `Schedule the posts for ${proposal.campaign_name}`,
        detail: `${(proposal.posts || []).length} posts, starting ${start}.`,
        due_on: before(1), status: 'To do', priority: 'Normal',
        campaign_id: campaign.campaign_id },
    ];
    const reels = (proposal.posts || []).filter((p) => formatsOf(p).includes('reel'));
    if (reels.length) tasks.push({ title: `Film ${reels.length} reel${reels.length === 1 ? '' : 's'} for ${proposal.campaign_name}`,
      detail: `${reels.map((r) => r.title).join(', ')}. The shot lists are in Post review. Paste each video's link there when it is ready.`,
      due_on: before(3), status: 'To do', priority: 'High', campaign_id: campaign.campaign_id });
    const { error } = await sb().from('tasks').insert(tasks);
    if (error) throw error;
    done.push(`${tasks.length} tasks`);
  } catch (e) { trouble.push(`Tasks: ${e.message || e}`); }

  // 4. The creatives. Slowest and the only part that costs money, so it runs
  //    last: everything above survives even if the images fail.
  const posts = proposal.posts || [];
  const { images } = countImages(posts);
  if (!posts.some((p) => p.product_id)) {
    trouble.push('No post named a piece from the catalogue, so no images were made.');
  } else if (images && !makeImages) {
    done.push(`${images} image${images === 1 ? '' : 's'} left to make in Post review`);
  } else if (images) {
    try {
      const out = await makeCreatives({ posts: posts.map((p) => ({ ...p, campaign_id: campaign.campaign_id })),
        campaign, onStep: say });
      if (out.made) done.push(`${out.made} image${out.made === 1 ? '' : 's'}`);
      trouble.push(...out.trouble);
    } catch (e) { trouble.push(`Images: ${e.message || e}`); }
  }

  return { done, trouble, collection };
}
