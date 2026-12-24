// One standalone link, then sections that open and close.
//
// The third slot is an icon NAME, read by components/Icon.jsx — not a character.
// It used to be a Unicode glyph, which meant every mark came from whatever font
// carried it and none of them matched: ◉ was a heavy filled disc beside ⚯, a
// hairline. Three glyphs also meant three things each — ✦ was the product
// launch, the campaign studio and the department agents at once.
//
// Eight sections, none over seven. Marketing used to hold nine: 'Build a
// campaign' is gone, superseded by the campaign studio, and measuring has been
// split from making, because reading a number and planning a campaign are
// different jobs done at different times.
export const HOME = ['/', 'Dashboard', 'home'];

export const NAV = [
  ['Catalogue', [
    ['/products', 'Products', 'box'],
    ['/collections', 'Collections', 'layers'],
    ['/launch', 'Product launch', 'rocket'],
    ['/bulk', 'Bulk launch', 'layers2'],
    ['/looks', 'Look library', 'aperture'],
  ]],
  ['Sales', [
    ['/orders', 'Orders', 'cart'],
    ['/showrooms', 'Showrooms', 'window'],
    ['/pipeline', 'Pipeline', 'funnel'],
    ['/contacts', 'Contacts', 'person'],
    ['/companies', 'Companies', 'building'],
    ['/activities', 'Activities', 'pen'],
    ['/journey', 'Customer journey', 'route'],
  ]],
  ['Fulfilment', [
    ['/shipments', 'Shipments', 'truck'],
    ['/payments', 'Payments', 'card'],
    ['/returns', 'Returns', 'undo'],
  ]],
  ['Marketing', [
    ['/studio', 'Campaign studio', 'target'],
    ['/social', 'Social', 'share'],
    ['/blog', 'Blog writer', 'quill'],
    ['/campaigns', 'Campaigns', 'megaphone'],
    ['/review', 'Post review', 'approve'],
    ['/calendar', 'Content calendar', 'calendar'],
    ['/occasions', 'Occasions', 'gift'],
  ]],
  ['Measurement', [
    ['/performance', 'Performance', 'chart'],
    ['/meta', 'Meta dashboard', 'pulse'],
    ['/links', 'Tracked links', 'link'],
    ['/analytics', 'Website analytics', 'globe'],
    ['/competitors', 'Competitors', 'binoculars'],
  ]],
  ['Messaging', [
    ['/inbox', 'Inbox', 'inbox'],
    ['/outreach', 'Outreach', 'send'],
    ['/templates', 'Message templates', 'template'],
    ['/broadcasts', 'Broadcasts', 'signal'],
    ['/consent', 'Consent centre', 'scales'],
  ]],
  ['Money', [
    ['/brands', 'Brand partners', 'rings'],
    ['/payables', 'What you owe', 'wallet'],
    ['/suppliers', 'Service vendors', 'tools'],
    ['/expenses', 'Expenses', 'receipt'],
    ['/finance', 'Profit & loss', 'ledger'],
  ]],
  ['Workspace', [
    ['/agents', 'Department agents', 'robot'],
    ['/tasks', 'Tasks', 'check'],
    ['/automations', 'Automations', 'cycle'],
    ['/integrations', 'Integrations', 'plug'],
    ['/team', 'Team & roles', 'people'],
    ['/settings', 'Settings', 'gear'],
  ]],
];

// Which section a path sits in, so the right one is open on arrival.
export function sectionOf(here) {
  const hit = NAV.find(([, items]) => items.some(([href]) => here.startsWith(href)));
  return hit ? hit[0] : null;
}

// Every page, flat, so the search can jump to one by name.
export const PAGES = [
  { href: HOME[0], label: HOME[1], group: 'Workspace' },
  ...NAV.flatMap(([group, items]) => items.map(([href, label]) => ({ href, label, group }))),
];
