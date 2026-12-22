'use client';
import { allRows, localDate } from '@/lib/reliability.mjs';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@/lib/db';
import { Page, Stat, Badge, Empty, Loading, ErrorNote, Spark, money, when } from '@/components/ui';
import { Donut, Trend, Bars } from '@/components/Charts';
import OrderMap from '@/components/OrderMap';

const DAY = 864e5;

export default function Dashboard() {
  const [range, setRange] = useState(30);
  const q = useQuery(async (c) => {
    const r = await Promise.all([
      allRows(() => c.from('orders').select('*,contacts(full_name,lifecycle_stage)',{count:'exact'})
        .order('ordered_at',{ascending:false}).order('order_id')).then(data => ({data})),
      allRows(() => c.from('order_items').select('quantity,unit_price,order_id,products(cost_price,public_product_name,category,fabric)',{count:'exact'})
        .order('order_item_id')).then(data => ({data})),
      c.from('opportunities').select('stage,estimated_value'),
      c.from('products').select('product_id,status,stock_qty,public_product_name,retail_price,cost_price'),
      c.from('campaigns').select('*'),
      c.from('campaign_posts').select('*').gte('scheduled_for', new Date().toISOString()).order('scheduled_for').limit(5),
      c.from('contacts').select('contact_id,created_at,lifecycle_stage'),
      c.from('shipments').select('shipment_id,status,shipped_at,awb,address_city,orders(order_number)'),
      c.from('payments').select('amount,fee,status,paid_at,created_at'),
      c.from('expenses').select('amount,spent_on,category'),
      c.from('tasks').select('*', { count: 'exact' }).neq('status', 'Done').order('due_on').limit(6),
      c.from('returns').select('resolution,amount,opened_on'),
      c.from('payables').select('amount,status'),
      c.from('tasks').select('*', { count: 'exact', head: true }).neq('status', 'Done').lt('due_on', localDate()),
    ]);
    const bad = r.find((x) => x.error);
    if (bad) throw bad.error;
    const [orders, items, deals, products, campaigns, posts, contacts, shipments, payments, expenses, tasks, returns, payables, lateTasks] = r;
    return {
      orders: orders.data || [], items: items.data || [], deals: deals.data || [], products: products.data || [],
      campaigns: campaigns.data || [], posts: posts.data || [], contacts: contacts.data || [],
      shipments: shipments.data || [], payments: payments.data || [], expenses: expenses.data || [],
      taskCount: tasks.count, overdueCount: lateTasks.count,
      tasks: tasks.data || [], returns: returns.data || [], payables: payables.data || [],
    };
  }, []);

  if (q.loading) return <Page title="Today"><Loading /></Page>;
  if (q.error) return <Page title="Today"><ErrorNote error={q.error} /></Page>;
  const d = q.data;

  const now = Date.now();
  const sold = d.orders.filter((o) => ['Fulfilled', 'Processing'].includes(o.order_status));
  const win = (list, field, from, to) => list.filter((x) => {
    const t = new Date(x[field]).getTime();
    return t >= from && t < to;
  });

  const R = range * DAY;
  const rev30 = win(sold, 'ordered_at', now - R, now).reduce((s, o) => s + Number(o.total || 0), 0);
  const revPrev = win(sold, 'ordered_at', now - 2 * R, now - R).reduce((s, o) => s + Number(o.total || 0), 0);
  const ord30 = win(sold, 'ordered_at', now - R, now).length;
  const aov = ord30 ? rev30 / ord30 : 0;

  // "Cost" here is what the brand partner is owed on each line, not stock you bought.
  const cogsByOrder = {};
  d.items.forEach((i) => {
    cogsByOrder[i.order_id] = (cogsByOrder[i.order_id] || 0) + Number(i.products?.cost_price || 0) * Number(i.quantity || 0);
  });
  const soldRecent = win(sold, 'ordered_at', now - R, now);
  const cogs30 = soldRecent.reduce((s, o) => s + (cogsByOrder[o.order_id] || 0), 0);
  const margin = rev30 ? Math.round(((rev30 - cogs30) / rev30) * 100) : null;

  const byCustomer = {};
  sold.forEach((o) => { if (o.contact_id) byCustomer[o.contact_id] = (byCustomer[o.contact_id] || 0) + 1; });
  const buyers = Object.keys(byCustomer).length;
  const repeat = buyers ? Math.round((Object.values(byCustomer).filter((n) => n > 1).length / buyers) * 100) : 0;

  const spend30 = win(d.expenses, 'spent_on', now - R, now).reduce((s, e) => s + Number(e.amount || 0), 0);
  const collected = d.payments.filter((p) => ['Paid', 'Settled'].includes(p.status));
  const awaiting = d.payments.filter((p) => ['Created', 'Link sent'].includes(p.status))
    .reduce((s, p) => s + Number(p.amount || 0), 0);

  const openDeals = d.deals.filter((o) => !['Won', 'Lost'].includes(o.stage));
  const owedNow = (d.payables || []).filter((p) => ['Accrued', 'Approved'].includes(p.status))
    .reduce((s, p) => s + Number(p.amount || 0), 0);
  const lowStock = d.products.filter((p) => p.status === 'Published'
    && ['Limited', 'Unavailable'].includes(p.availability));
  const moving = d.shipments.filter((s) => ['Booked', 'Picked up', 'In transit', 'Out for delivery'].includes(s.status));
  const unbooked = d.shipments.filter((s) => s.status === 'Not booked');
  const openReturns = d.returns.filter((r) => r.resolution === 'Pending');
  const live = d.campaigns.filter((c) => ['Running', 'Scheduled'].includes(c.status));

  const segments = Math.min(range, 8);
  const interval = R / segments;
  const revenueTrend = Array.from({ length: segments }, (_, i) => {
    const to = now - i * interval;
    return win(sold, 'ordered_at', to - interval, to).reduce((s, o) => s + Number(o.total || 0), 0);
  }).reverse();

  const change = revPrev ? Math.round(((rev30 - revPrev) / revPrev) * 100) : null;

  const unitsByProduct = {};
  d.items.forEach((i) => {
    const n = i.products?.public_product_name;
    if (n) unitsByProduct[n] = (unitsByProduct[n] || 0) + Number(i.quantity || 0) * Number(i.unit_price || 0);
  });
  const top = Object.entries(unitsByProduct).sort((a, b) => b[1] - a[1]).slice(0, 5);

  // Revenue by week, oldest first, over twice the chosen window so a trend has
  // something to be a trend against.
  const weeksBack = Math.max(8, Math.round((range * 2) / 7));
  const weekly = Array.from({ length: weeksBack }, (_, i) => {
    const to = now - i * 7 * DAY;
    const from = to - 7 * DAY;
    const value = win(sold, 'ordered_at', from, to)
      .reduce((s, o) => s + Number(o.total || 0), 0);
    const day = new Date(from);
    return { label: `${day.getDate()} ${day.toLocaleString('en-GB', { month: 'short' })}`, value };
  }).reverse();

  const STATUS_HUE = {
    Fulfilled: 'var(--pos)', Processing: 'var(--warn)', 'Pending Payment': 'var(--info)',
    Draft: 'var(--ink-3)', Cancelled: 'var(--neg)',
  };
  const byStatus = Object.entries(
    d.orders.reduce((acc, o) => {
      const k = o.order_status || 'Unknown';
      acc[k] = (acc[k] || 0) + 1; return acc;
    }, {})
  ).map(([label, value]) => ({ label, value, colour: STATUS_HUE[label] }));

  const recentIds = new Set(soldRecent.map((o) => o.order_id));
  const byCategory = Object.entries(
    d.items.filter((i) => recentIds.has(i.order_id)).reduce((acc, i) => {
      const k = i.products?.category || i.products?.fabric || 'Uncategorised';
      acc[k] = (acc[k] || 0) + Number(i.quantity || 0) * Number(i.unit_price || 0);
      return acc;
    }, {})
  ).map(([label, value]) => ({ label, value, display: money(value) }))
   .sort((a, b) => b.value - a.value);

  const STAGE_ORDER = ['New', 'Lead', 'Qualified', 'Opportunity', 'Customer'];
  const stageCounts = d.contacts.reduce((acc, c) => {
    const k = c.lifecycle_stage || 'Unknown';
    acc[k] = (acc[k] || 0) + 1; return acc;
  }, {});
  const byStage = [...STAGE_ORDER.filter((k) => stageCounts[k]),
                   ...Object.keys(stageCounts).filter((k) => !STAGE_ORDER.includes(k))]
    .map((label) => ({ label, value: stageCounts[label],
                       colour: label === 'Customer' ? 'var(--pos)' : undefined }));
  const topMax = Math.max(1, ...top.map((t) => t[1]));

  return (
    <Page title="Dashboard" sub={`Sales and spending over the last ${range} days`}
      actions={<>
        <div className="pill-row" role="group" aria-label="Reporting period">
          {[7, 30, 90].map((n) => (
            <button key={n} aria-pressed={range === n} aria-label={`Last ${n} days`} className={`chip ${range === n ? 'on' : ''}`} onClick={() => setRange(n)}>{n}d</button>))}
        </div>
        <Link className="btn btn-primary" href="/launch">Launch a product</Link>
      </>}>

      <div className="kpi-row dashboard-metrics" style={{ marginBottom: 12 }}>
        <Stat label="Revenue" value={money(rev30)} spark={revenueTrend}
          delta={change === null ? `${ord30} orders` : `${change >= 0 ? '+' : ''}${change}% vs previous ${range} days`}
          tone={change === null ? '' : change >= 0 ? 'up' : 'down'} />
        <Stat label="Average order" value={money(aov)} delta={`${ord30} orders in ${range} days`} />
        <Stat label="Contribution" value={margin === null ? '—' : `${margin}%`}
          delta={cogs30 ? `${money(rev30 - cogs30)} after partner costs` : 'Add agreed costs to see this'} />
        <Stat label="Spending" value={money(spend30)}
          delta={rev30 ? `${Math.round((spend30 / rev30) * 100)}% of revenue` : ''} />
      </div>

      <div className="grid g2 dashboard-charts" style={{ marginBottom: 14 }}>
        <div className="card">
          <div className="card-head"><h3>Revenue, week by week</h3>
            <span className="small faint">last {weekly.length} weeks</span></div>
          <div className="card-body">
            <Trend points={weekly} format={(n) => money(n)}
              caption={weekly.length > 1
                ? `Highest week ${money(Math.max(...weekly.map((w) => w.value)))}.` : ''} />
          </div>
        </div>
        <div className="card">
          <div className="card-head"><h3>Order status</h3>
            <Link className="link small" href="/orders">Orders</Link></div>
          <div className="card-body">
            <Donut data={byStatus} size={150}
              centre={{ value: d.orders.length, label: 'orders' }}
              caption="All orders, across all dates." />
          </div>
        </div>
      </div>

      <section className="card operations" aria-labelledby="operations-title">
        <div className="card-head"><h3 id="operations-title">Business overview</h3>
          <span className="small muted">Across all dates</span>
        </div>
        <div className="operations-grid">
          <Stat href="/payments" label="Awaiting payment" value={money(awaiting)}
            delta={`${d.payments.filter((p) => p.status === 'Link sent').length} links unpaid`} />
          <Stat href="/pipeline" label="Open pipeline" value={money(openDeals.reduce((s, o) => s + Number(o.estimated_value || 0), 0))}
            delta={`${openDeals.length} deals`} />
          <Stat href="/payables" label="Owed to partners" value={money(owedNow)} delta="accrued on sales, unpaid" />
          <Stat href="/shipments" label="Parcels moving" value={moving.length}
            delta={unbooked.length ? `${unbooked.length} still unbooked` : 'all booked'}
            tone={unbooked.length ? 'down' : ''} />
          <Stat href="/returns" label="Open returns" value={openReturns.length}
            delta={openReturns.length ? money(openReturns.reduce((s, r) => s + Number(r.amount || 0), 0)) : 'none'} />
          <Stat href="/tasks" label="Tasks open" value={d.taskCount ?? '—'}
            delta={d.overdueCount == null ? '' : d.overdueCount ? `${d.overdueCount} overdue` : 'nothing overdue'}
            tone={d.overdueCount ? 'down' : ''} />
          <Stat href="/products" label="Limited stock" value={lowStock.length}
            delta={lowStock.length ? 'check with the partner' : 'all available'}
            tone={lowStock.length ? 'down' : ''} />
          <Stat href="/contacts" label="Repeat buyers" value={`${repeat}%`} delta={`${buyers} customers have ordered`} />
        </div>
      </section>

      <div className="grid g2" style={{ marginBottom: 14 }}>
        <div className="card">
          <div className="card-head"><h3>What sells</h3>
            <span className="small faint">by value, {range} days</span></div>
          <div className="card-body">
            <Donut data={byCategory} size={150} caption={byCategory.length
              ? 'Line items in the window, grouped by what kind of piece they are.'
              : 'Add line items to orders and this fills in.'} />
          </div>
        </div>
        <div className="card">
          <div className="card-head"><h3>Who is buying</h3>
            <Link className="link small" href="/contacts">Contacts</Link></div>
          <div className="card-body">
            <Bars data={byStage} format={(n) => `${n}`}
              caption="Contacts by the stage they have reached." />
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-head"><h3>Where your customers are</h3>
          <Link className="link small" href="/shipments">Shipments</Link></div>
        <div className="card-body">
          <OrderMap orders={d.orders} shipments={d.shipments} />
        </div>
      </div>

      <div className="grid g2">
        <div className="card">
          <div className="card-head"><h3>Recent orders</h3><Link className="link small" href="/orders">All orders</Link></div>
          {d.orders.length === 0 ? <Empty title="No orders yet" /> : (
            <div className="t-wrap"><table className="table">
              <thead><tr><th>Order</th><th>Customer</th><th>Status</th><th className="num">Total</th></tr></thead>
              <tbody>{d.orders.slice(0, 6).map((o) => (
                <tr key={o.order_id}>
                  <td>{o.order_number}<div className="small faint">{when(o.ordered_at)}</div></td>
                  <td>{o.contacts?.full_name || '—'}</td>
                  <td><Badge>{o.order_status}</Badge></td>
                  <td className="num">{money(o.total)}</td>
                </tr>))}</tbody></table></div>)}
        </div>

        <div className="card">
          <div className="card-head"><h3>Best sellers</h3><Link className="link small" href="/products">Products</Link></div>
          <div className="card-body stack">
            {top.length === 0 && <div className="small muted">No sales recorded yet.</div>}
            {top.map(([name, value]) => (
              <div key={name}>
                <div className="row small"><span style={{ flex: 1 }}>{name}</span>
                  <span className="muted num">{money(value)}</span></div>
                <div className="bar" style={{ marginTop: 3 }}><span style={{ width: `${(value / topMax) * 100}%` }} /></div>
              </div>))}
          </div>
        </div>

        <div className="card">
          <div className="card-head"><h3>Needs you</h3><Link className="link small" href="/tasks">All tasks</Link></div>
          <div className="card-body stack" style={{ gap: 10 }}>
            {d.tasks.length === 0 && <div className="small muted">Nothing waiting on you.</div>}
            {d.tasks.map((t) => (
              <div key={t.task_id} className="row" style={{ alignItems: 'flex-start' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 500 }}>{t.title}</div>
                  <div className="small faint">{t.detail?.slice(0, 70)}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <Badge>{t.priority}</Badge>
                  <div className="small faint">{t.due_on ? when(t.due_on) : ''}</div>
                </div>
              </div>))}
            {lowStock.length > 0 && (
              <div className="note small">
                Limited or unavailable: {lowStock.map((p) => p.public_product_name).join(', ')}.{' '}
                <Link className="link" href="/brands">Check with the partner</Link>
              </div>)}
            {unbooked.length > 0 && (
              <div className="note warn small">
                {unbooked.length} order{unbooked.length === 1 ? '' : 's'} paid but not booked with a courier.{' '}
                <Link className="link" href="/shipments">Book them</Link>
              </div>)}
          </div>
        </div>

        <div className="card">
          <div className="card-head"><h3>Marketing</h3><Link className="link small" href="/campaigns">Campaigns</Link></div>
          <div className="card-body stack">
            {live.length === 0 && <div className="small muted">No campaign is running.</div>}
            {live.map((c) => {
              const pct = c.budget ? Math.min(100, Math.round((Number(c.spend || 0) / Number(c.budget)) * 100)) : 0;
              return (
                <div key={c.campaign_id}>
                  <div className="row"><Link className="link small" href={`/campaigns?id=${c.campaign_id}`}>{c.campaign_name}</Link>
                    <span className="spacer" /><span className="small muted">{money(c.spend)} / {money(c.budget)}</span></div>
                  <div className="bar" style={{ marginTop: 3 }}><span style={{ width: `${pct}%` }} /></div>
                </div>);
            })}
            {d.posts.length > 0 && (
              <>
                <div className="small faint" style={{ marginTop: 4 }}>Next out the door</div>
                {d.posts.slice(0, 3).map((p) => (
                  <div className="row small" key={p.post_id}>
                    <span style={{ flex: 1 }}>{p.title}</span>
                    <span className="faint">{when(p.scheduled_for)}</span>
                  </div>))}
              </>)}
          </div>
        </div>
      </div>
    </Page>
  );
}
