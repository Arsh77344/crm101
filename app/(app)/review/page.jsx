'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@/lib/db';
import { Page, ErrorNote, Loading } from '@/components/ui';
import PostReview, { POST_COLUMNS } from '@/components/PostReview';

const TABS = [
  ['waiting', 'Waiting for review', ['In review']],
  ['changes', 'Changes asked', ['Changes asked']],
  ['ready', 'Approved', ['Approved', 'Scheduled']],
  ['posted', 'Posted', ['Published']],
  ['draft', 'Not sent yet', ['Idea', 'Draft']],
];

export default function Review() {
  const [tab, setTab] = useState('waiting');
  const q = useQuery(async (c) => {
    const { data, error } = await c.from('campaign_posts').select(POST_COLUMNS)
      .order('scheduled_for', { nullsFirst: false }).limit(200);
    if (error) throw error;
    return data || [];
  }, []);
  const posts = q.data || [];
  const of = (want) => posts.filter((p) => want.includes(p.status));
  const [, title, want] = TABS.find(([k]) => k === tab);
  const list = of(want);

  return (
    <Page title="Post review" sub="Nothing goes out until an owner or admin has approved it here."
      actions={<Link className="btn btn-sm" href="/studio">Campaign studio</Link>}>
      <ErrorNote error={q.error} />
      <div className="pill-row" role="group" aria-label="Show" style={{ marginBottom: 14 }}>
        {TABS.map(([k, label, s]) => (
          <button key={k} type="button" className={`chip ${tab === k ? 'on' : ''}`} aria-pressed={tab === k}
            onClick={() => setTab(k)}>{label} {of(s).length}</button>))}
      </div>
      {q.loading && !q.data ? <Loading />
        : <PostReview key={tab} title={title} posts={list} onChange={q.reload}
            empty={{ title: 'Nothing here', hint: tab === 'waiting'
              ? 'Posts appear here when a campaign is built or a social week is saved.' : 'Posts move here as they are reviewed.' }} />}
    </Page>
  );
}
