'use client';
import CrudPage from '@/components/CrudPage';
import Children from '@/components/Children';
import Journey from '@/components/Journey';

export default function Contacts() {
  return <CrudPage cfg={{
    table: 'contacts', pk: 'contact_id', title: 'Contacts', singular: 'contact',
    sub: (r) => `${r.length} people · ${r.filter((c) => c.lifecycle_stage === 'Customer').length} customers`,
    order: ['created_at', false],
    sidePanel: (row) => (
      <div className="stack">
        <Journey contactId={row.contact_id} />
        <Children parentId={row.contact_id} cfg={{
          table: 'journey_events', pk: 'event_id', parentKey: 'contact_id',
          title: 'Journey', order: 'occurred_at',
          columns: [
            { key: 'occurred_at', label: 'When',
              render: (r) => new Date(r.occurred_at).toLocaleDateString('en-GB') },
            { key: 'kind', label: 'What', render: (r) => (r.kind || '').replace(/_/g, ' ') },
            { key: 'detail', label: 'Detail' },
          ],
          fields: [
            { name: 'kind', label: 'What happened', width: 150,
              options: ['Saw ad', 'Clicked', 'Viewed product', 'Added to cart', 'Enquired',
                        'Ordered', 'Delivered', 'Returned', 'whatsapp_in', 'whatsapp_out',
                        'ig_dm', 'showroom_view'] },
            { name: 'detail', label: 'Detail', width: 200 },
            { name: 'source', label: 'Where', width: 120,
              options: ['Manual', 'WhatsApp', 'Instagram', 'Website', 'Phone'] },
          ],
        }} />
        <Children parentId={row.contact_id} cfg={{
          table: 'activities', pk: 'activity_id', parentKey: 'contact_id',
          title: 'Activity', order: 'created_at',
          columns: [
            { key: 'created_at', label: 'When', render: (r) => new Date(r.created_at).toLocaleDateString('en-GB') },
            { key: 'activity_type', label: 'Type' },
            { key: 'summary', label: 'What happened' },
          ],
          fields: [
            { name: 'activity_type', label: 'Type', width: 110,
              options: ['Note', 'Call', 'Email', 'Meeting', 'WhatsApp', 'Visit'] },
            { name: 'summary', label: 'What happened', required: true, width: 220 },
            { name: 'follow_up_at', label: 'Follow up', type: 'date', width: 140 },
          ],
        }} />
        <Children parentId={row.contact_id} cfg={{
          table: 'marketing_permissions', pk: 'permission_id', parentKey: 'contact_id',
          title: 'Marketing consent',
          columns: [
            { key: 'channel', label: 'Channel' },
            { key: 'status', label: 'Status' },
            { key: 'lawful_basis_or_reason', label: 'Basis' },
          ],
          fields: [
            { name: 'channel', label: 'Channel', width: 120, options: ['Email', 'WhatsApp', 'SMS', 'Phone', 'Other'] },
            { name: 'status', label: 'Status', width: 140,
              options: ['OptedIn', 'Allowed', 'Unknown', 'OptedOut', 'Suppressed', 'DoNotContact'] },
            { name: 'lawful_basis_or_reason', label: 'Basis', width: 170 },
          ],
        }} />
      </div>),
    search: ['full_name', 'email', 'phone_number', 'business_category', 'country'],
    searchHint: 'Search name, email, phone, country…',
    filter: { col: 'lifecycle_stage', values: ['New', 'Engaged', 'Lead', 'Opportunity', 'Customer', 'Repeat', 'Dormant'] },
    emptyTitle: 'No contacts match', emptyHint: 'Try another filter, or add someone new.',
    kpis: (r) => [
      { label: 'Customers', value: r.filter((c) => c.lifecycle_stage === 'Customer').length },
      { label: 'Open leads', value: r.filter((c) => ['Lead', 'Opportunity'].includes(c.lifecycle_stage)).length },
      { label: 'Wholesale', value: r.filter((c) => c.contact_type === 'B2B').length, delta: 'B2B contacts' },
      { label: 'Need review', value: r.filter((c) => c.qualification_status === 'Unreviewed').length },
    ],
    columns: [
      { key: 'full_name', label: 'Name' },
      { key: 'contact_type', label: 'Type' },
      { key: 'lifecycle_stage', label: 'Stage', fmt: 'badge' },
      { key: 'email', label: 'Email' },
      { key: 'phone_number', label: 'Phone' },
      { key: 'country', label: 'Country' },
      { key: 'lead_score', label: 'Score', num: true },
    ],
    // The same list gets uploaded again with a few more people on it, so match
    // on something that identifies a person rather than making duplicates.
    matchOn: ['email', 'phone_number'],
    sheet: [
      { key: 'full_name', label: 'Full name', required: true, example: 'Meher Siddiqui' },
      { key: 'contact_type', label: 'Type', example: 'B2B', hint: 'B2C, B2B, Both or Unknown' },
      { key: 'email', label: 'Email', example: 'meher@example.com' },
      { key: 'phone_number', label: 'Phone', example: '+91 98490 11223' },
      { key: 'country', label: 'Country', example: 'India' },
      { key: 'business_category', label: 'Business category', example: 'Boutique' },
      { key: 'lifecycle_stage', label: 'Stage', example: 'Lead', hint: 'New, Engaged, Lead, Opportunity, Customer, Repeat, Dormant' },
      { key: 'qualification_status', label: 'Qualification', example: 'Unreviewed' },
      { key: 'lead_score', label: 'Lead score', type: 'number', example: 50 },
      { key: 'source_name', label: 'Source', example: 'Instagram DM' },
      { key: 'website', label: 'Instagram or website', example: 'instagram.com/meher' },
      { key: 'city', label: 'City', example: 'Varanasi',
        hint: 'Used to put them on the map and to work out shipping' },
      { key: 'state', label: 'State', example: 'Uttar Pradesh' },
      { key: 'pincode', label: 'Pincode', example: '221001' },
      { key: 'whatsapp_opt_in', label: 'WhatsApp opt-in', type: 'boolean', example: 'yes',
        hint: 'yes only if they actually agreed. Sending without it gets the number blocked' },
      { key: 'email_opt_in', label: 'Email opt-in', type: 'boolean', example: 'no', hint: 'yes or no' },
      { key: 'import_batch', label: 'Batch name', example: 'Nov instagram export',
        hint: 'Anything that names this upload, so a bad sheet can be found again' },
      { key: 'relevance_reason', label: 'Notes', example: 'Repeat wholesale buyer' },
    ],
    fields: [
      { name: 'full_name', label: 'Full name', required: true },
      { name: 'contact_type', label: 'Type', options: ['B2C', 'B2B', 'Both', 'Unknown'] },
      { name: 'email', label: 'Email', type: 'email' },
      { name: 'phone_number', label: 'Phone' },
      { name: 'country', label: 'Country' },
      { name: 'business_category', label: 'Business category', placeholder: 'Boutique, Distributor, Individual' },
      { name: 'lifecycle_stage', label: 'Lifecycle stage', options: ['New', 'Engaged', 'Lead', 'Opportunity', 'Customer', 'Repeat', 'Dormant'] },
      { name: 'qualification_status', label: 'Qualification', options: ['Unreviewed', 'Qualified', 'Disqualified', 'On hold'] },
      { name: 'lead_score', label: 'Lead score', type: 'number' },
      { name: 'next_follow_up', label: 'Next follow up', type: 'date' },
      { name: 'source_name', label: 'Source', placeholder: 'Instagram DM, Trade fair' },
      { name: 'website', label: 'Instagram or website' },
      { name: 'relevance_reason', label: 'Notes', type: 'textarea',
        hint: 'Why they matter, what they buy, what to remember.' },
    ],
  }} />;
}
