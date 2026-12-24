'use client';

// The rail's icons.
//
// They were Unicode geometric glyphs before — ▣ ❏ ✦ ◉ ⚯ ☰ — and the trouble with
// that is not taste. Each one came from whatever installed font happened to
// carry it, so stroke weight, optical size and baseline were different for every
// mark: ◉ is a heavy filled disc, ⚯ a hairline, ☰ three bars. They could not
// read as a set because they were not from one. Three of them also meant three
// different things each: ✦ was the product launch, the campaign studio and the
// department agents at once.
//
// So: one grid, one stroke, one colour. A 16px box, 1.5px stroke, round caps and
// joins, currentColor and no fill, which is what makes twenty-odd separate
// drawings look like one family. currentColor matters beyond tidiness — the rail
// dims an icon at rest and brightens it on hover and when live, and a glyph
// could not follow that.
//
// Drawn here rather than installed: this project has no UI library and no icon
// dependency, and a package for forty small paths would be the first one.

const P = {
  // --- the one standalone link
  home:        <><path d="M2.5 6.6 8 2.2l5.5 4.4V13a.8.8 0 0 1-.8.8H3.3a.8.8 0 0 1-.8-.8Z"/><path d="M6.4 13.8V9.2h3.2v4.6"/></>,

  // --- Catalogue
  box:         <><path d="M2.4 5 8 2.2 13.6 5v6L8 13.8 2.4 11Z"/><path d="M2.4 5 8 7.8 13.6 5"/><path d="M8 7.8v6"/></>,
  layers:      <><path d="m2.3 8 5.7 2.9L13.7 8"/><path d="m2.3 11 5.7 2.9L13.7 11"/><path d="M8 2.2 2.3 5.1 8 8l5.7-2.9Z"/></>,
  layers2:     <><path d="M2.4 4.6 8 2.2l5.6 2.4L8 7Z"/><path d="m2.4 8 5.6 2.4L13.6 8"/><path d="m2.4 11.4 5.6 2.4 5.6-2.4"/></>,
  rocket:      <><path d="M8 1.9c2.4 1.9 3.6 4.4 3.6 6.9l-1.5 1.7H5.9L4.4 8.8c0-2.5 1.2-5 3.6-6.9Z"/><circle cx="8" cy="6.3" r="1.2"/><path d="M5.9 10.5 4.1 12.3M10.1 10.5l1.8 1.8M8 12.1v2"/></>,
  aperture:    <><circle cx="8" cy="8" r="5.8"/><path d="M8 2.2v5.3M13 11 8.4 8.3M3 11l4.6-2.7"/></>,

  // --- Sales
  cart:        <><path d="M2.2 2.6h1.9l1.6 7.6h6.3"/><path d="M5.3 5.2h8.5l-1.1 4.1"/><circle cx="6.6" cy="12.6" r="1.1"/><circle cx="11.4" cy="12.6" r="1.1"/></>,
  window:      <><rect x="2.3" y="3" width="11.4" height="10" rx="1.2"/><path d="M2.3 6.3h11.4M6.2 6.3V13"/></>,
  funnel:      <><path d="M2.4 3.2h11.2l-4.3 5v5l-2.6-1.6V8.2Z"/></>,
  person:      <><circle cx="8" cy="5.6" r="2.4"/><path d="M3.4 13.5a4.6 4.6 0 0 1 9.2 0"/></>,
  building:    <><path d="M3 13.6V4.2L8 2.3l5 1.9v9.4"/><path d="M1.9 13.6h12.2"/><path d="M6.4 13.6v-3h3.2v3"/></>,
  quill:       <><path d="M13.6 2.4c-5 .6-8.2 3-9.4 6.5-.5 1.5-.5 3 .1 4.3"/><path d="M4.3 13.2c3.6.5 6.6-1 8.1-4"/><path d="m2.2 13.8 3.4-3.4"/></>,
  pen:         <><path d="m10.4 2.9 2.7 2.7-7.4 7.4-3.4.7.7-3.4Z"/><path d="m9.1 4.2 2.7 2.7"/></>,
  route:       <><circle cx="4.1" cy="4.1" r="1.6"/><circle cx="11.9" cy="11.9" r="1.6"/><path d="M5.7 4.1h3.6a2.6 2.6 0 0 1 0 5.2H6.7a2.6 2.6 0 0 0 0 5.2h-.1"/></>,

  // --- Fulfilment
  truck:       <><path d="M1.9 4.2h7.2v6.6H1.9z"/><path d="M9.1 6.6h2.6l2.4 2.4v1.8H9.1z"/><circle cx="4.6" cy="12" r="1.2"/><circle cx="11.4" cy="12" r="1.2"/></>,
  card:        <><rect x="1.9" y="3.6" width="12.2" height="8.8" rx="1.3"/><path d="M1.9 6.8h12.2"/></>,
  undo:        <><path d="M2.6 5.4h7a3.9 3.9 0 0 1 0 7.8H5.2"/><path d="m5 2.8-2.4 2.6L5 8"/></>,

  // --- Marketing
  megaphone:   <><path d="M3.2 6.4 11.8 3v10L3.2 9.6Z"/><path d="M3.2 6.4H2.4a.8.8 0 0 0-.8.8v1.6a.8.8 0 0 0 .8.8h.8"/><path d="M5.4 10.2v2.6a1 1 0 0 0 2 0v-1.8"/></>,
  share:       <><circle cx="11.8" cy="3.9" r="1.7"/><circle cx="4.2" cy="8" r="1.7"/><circle cx="11.8" cy="12.1" r="1.7"/><path d="m5.7 7.2 4.6-2.5M5.7 8.8l4.6 2.5"/></>,
  target:      <><circle cx="8" cy="8" r="5.8"/><circle cx="8" cy="8" r="3"/><circle cx="8" cy="8" r=".4"/></>,
  approve:     <><path d="M9.2 2.2H4.3a.8.8 0 0 0-.8.8v10a.8.8 0 0 0 .8.8h7.4a.8.8 0 0 0 .8-.8V5.5Z"/><path d="m5.8 9.2 1.6 1.6 2.9-3.2"/></>,
  calendar:    <><rect x="2.2" y="3.4" width="11.6" height="10.4" rx="1.2"/><path d="M2.2 6.6h11.6M5.4 2.2v2.4M10.6 2.2v2.4"/></>,
  gift:        <><rect x="2.2" y="6.4" width="11.6" height="7.4" rx="1"/><path d="M2.2 9.2h11.6M8 6.4v7.4"/><path d="M8 6.4C8 4.8 6.9 3.6 5.6 3.6a1.4 1.4 0 0 0 0 2.8M8 6.4c0-1.6 1.1-2.8 2.4-2.8a1.4 1.4 0 0 1 0 2.8"/></>,

  // --- Measurement
  chart:       <><path d="M2.2 13.6h11.6"/><path d="M4.4 13.6V9.1M7.5 13.6V5.4M10.6 13.6v-6"/></>,
  link:        <><path d="M6.7 9.3a2.6 2.6 0 0 0 3.8 0l1.9-1.9a2.7 2.7 0 0 0-3.8-3.8l-.9.9"/><path d="M9.3 6.7a2.6 2.6 0 0 0-3.8 0L3.6 8.6a2.7 2.7 0 0 0 3.8 3.8l.9-.9"/></>,
  globe:       <><circle cx="8" cy="8" r="5.8"/><path d="M2.2 8h11.6"/><path d="M8 2.2a9 9 0 0 1 0 11.6 9 9 0 0 1 0-11.6"/></>,

  // --- Messaging
  inbox:       <><path d="M1.9 8.4h3.4l1 2h3.4l1-2h3.4"/><path d="m3.3 3.8-1.4 4.6v3.6a1 1 0 0 0 1 1h10.2a1 1 0 0 0 1-1V8.4l-1.4-4.6a1 1 0 0 0-1-.7H4.3a1 1 0 0 0-1 .7Z"/></>,
  send:        <><path d="M14 2.2 7.2 9"/><path d="M14 2.2 9.7 13.8 7.2 9 2.4 6.5Z"/></>,
  signal:      <><circle cx="8" cy="8" r="1.4"/><path d="M5.2 5.2a4 4 0 0 0 0 5.6M10.8 10.8a4 4 0 0 0 0-5.6"/><path d="M3.2 3.2a6.8 6.8 0 0 0 0 9.6M12.8 12.8a6.8 6.8 0 0 0 0-9.6"/></>,
  template:    <><rect x="2.3" y="2.6" width="11.4" height="10.8" rx="1.2"/><path d="M5.2 5.8h5.6M5.2 8.2h5.6M5.2 10.6h3.2"/></>,
  scales:      <><path d="M8 2.6v10.8M4.8 13.4h6.4"/><path d="M3 5.8h10"/><path d="M3 5.8 1.6 9.2a1.6 1.6 0 0 0 2.8 0ZM13 5.8l-1.4 3.4a1.6 1.6 0 0 0 2.8 0Z"/></>,

  // --- Money
  rings:       <><circle cx="6.2" cy="8" r="3.5"/><circle cx="9.8" cy="8" r="3.5"/></>,
  wallet:      <><rect x="2" y="4" width="12" height="8.6" rx="1.3"/><path d="M2 6.8h12"/><circle cx="11" cy="9.8" r=".8"/></>,
  tools:       <><path d="m2.6 12.4 4.5-4.5"/><path d="M9.4 2.6a3 3 0 0 0-2.3 4.3L2.6 11.4a1.3 1.3 0 0 0 1.9 1.9l4.5-4.5A3 3 0 0 0 13.3 6.5l-1.9 1.9-1.8-1.8L11.5 4"/></>,
  receipt:     <><path d="M3.4 2.4h9.2v11.8l-1.8-1.1-1.8 1.1-1.8-1.1-1.8 1.1-1.8-1.1Z"/><path d="M6 5.8h4M6 8.4h4"/></>,
  ledger:      <><rect x="2.4" y="2.4" width="11.2" height="11.2" rx="1.2"/><path d="M2.4 6h11.2M6 6v7.6"/></>,

  // --- Workspace
  robot:       <><rect x="3" y="5.6" width="10" height="7.2" rx="1.6"/><path d="M8 2.4v3.2"/><circle cx="6.1" cy="9.2" r=".8"/><circle cx="9.9" cy="9.2" r=".8"/><path d="M1.6 8.4v2M14.4 8.4v2"/></>,
  check:       <><circle cx="8" cy="8" r="5.8"/><path d="m5.6 8.1 1.7 1.7 3.1-3.6"/></>,
  cycle:       <><path d="M13.3 7.1A5.4 5.4 0 0 0 3.5 4.9"/><path d="M2.7 8.9a5.4 5.4 0 0 0 9.8 2.2"/><path d="M2.6 3.1v2.6h2.6M13.4 12.9v-2.6h-2.6"/></>,
  plug:        <><path d="M6.2 2.4v3.4M9.8 2.4v3.4"/><path d="M4.4 5.8h7.2v2.4a3.6 3.6 0 0 1-7.2 0Z"/><path d="M8 11.8v1.8"/></>,
  people:      <><circle cx="6.2" cy="5.6" r="2.1"/><path d="M2.4 13a3.8 3.8 0 0 1 7.6 0"/><path d="M10.6 3.8a2.1 2.1 0 0 1 0 4M11.5 9.6A3.8 3.8 0 0 1 13.6 13"/></>,
  copy: (<><rect x="5.5" y="5.5" width="7.5" height="9" rx="1.5" /><path d="M3.5 11.5V2.5a1 1 0 0 1 1-1h6" /></>),
  pulse: (<path d="M1.5 8.5h3l2-5.5 3 10 2-4.5h3" />),
  gear:        <><circle cx="8" cy="8" r="2.8"/><path d="M8 2.2v1.4M8 12.4v1.4M13.8 8h-1.4M3.6 8H2.2M12.1 3.9l-1 1M4.9 11.1l-1 1M12.1 12.1l-1-1M4.9 4.9l-1-1"/></>,

  // --- motion and usage, for the pages being built
  film:        <><rect x="2.2" y="3.4" width="11.6" height="9.2" rx="1.2"/><path d="M5.4 3.4v9.2M10.6 3.4v9.2M2.2 8h11.6"/></>,
  gauge:       <><path d="M3 12.4a6 6 0 1 1 10 0"/><path d="m8 8.8 2.6-2.4"/></>,
  binoculars:  <><path d="M6.4 4h3.2"/><path d="M6.4 3.2 4.6 9.4M9.6 3.2l1.8 6.2"/><circle cx="4" cy="11.2" r="2.4"/><circle cx="12" cy="11.2" r="2.4"/></>,
};

export const ICON_NAMES = Object.keys(P);

export default function Icon({ name, size = 16, className = '' }) {
  const d = P[name];
  // A missing name must be visible, not invisible: a blank where an icon should
  // be reads as a rendering fault, while a dotted box reads as "this one is not
  // drawn yet" — which is the truth and is fixable.
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16"
      fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {d ?? <rect x="2.5" y="2.5" width="11" height="11" rx="2" strokeDasharray="2 2" />}
    </svg>
  );
}
