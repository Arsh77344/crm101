# Commerce Business OS

One workspace for a handloom D2C brand: products, customers, orders, fulfilment,
campaigns, the people who weave the pieces, and the money.

**Live site:** https://arsh77344.github.io/crm101/

## Branches

| Branch | What is on it |
| --- | --- |
| `main` | Published application snapshot, release notes and GitHub Pages workflow. |
| `commerce-os` | The application: Next.js static front end on Supabase. |
| `python-legacy` | The original Python build, kept for reference. No longer used. |

The workflow on `main` checks out `commerce-os`, builds it, and publishes to GitHub Pages.

## The app

Static Next.js talking to Supabase (Postgres, auth, row level security) straight from the
browser. No server to run or pay for.

**Sell** — dashboard, products, product launch desk, orders, showrooms with a public buyer page
**Fulfil** — shipments, payments, returns and exchanges
**Customers** — contacts, companies, pipeline, activities
**Marketing** — campaigns with audience and content plan, content calendar, performance, consent centre
**Make & spend** — weavers and suppliers, expenses, profit and loss
**Run** — tasks, automations, integrations, team and roles, settings

Choose Light or Dark at the top of the sidebar, or use the sun and moon buttons on mobile. Your choice is saved in this browser.

## Dashboard

The date selector updates revenue, average order value, contribution and spending.
Business overview shows totals across all dates. Select a figure to open its records.
Open Search with Command K or Ctrl K and use the arrow keys to move through results.

## Competitor analysis

Under Measurement → Competitors, use **Category overview** to compare brand groups,
category counts and recent scan activity. Search for a competitor and choose **Read their site**.
The profile compares word counts across successful reads of the same URL.
These figures describe page content and research activity. Sales and traffic remain unknown.
After a successful read, **Generate insights** suggests experiments and metrics
with supporting scan excerpts. Use **Save to Observations** to keep a report.
AI requests use the configured provider and may incur usage charges.

The `competitor-scan` Edge Function is deployed separately from GitHub Pages.

## Records and planning

Search opens a record directly, including records outside the initial list.
The social planner shows the dates of each generated draft. To change its dates,
generate a new plan before approval. If calendar storage fails, retry the
same plan to reuse its saved header.

Settings exports the 26 listed core tables visible to your role. A read failure
stops the export so a partial file is not mistaken for a complete one.

## Team access

New accounts require an invitation. Manage roles and area access from Team & roles.
Supabase migrations and Edge Functions are managed separately from GitHub Pages.

## Secrets

The Supabase anon key is public by design and the database is protected by row level
security. API keys for Wix, Instagram, WhatsApp, Razorpay and Shiprocket belong in the
deployment environment, never in the database.
