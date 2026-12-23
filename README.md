# Commerce Business OS

One workspace for a handloom D2C brand: products, customers, orders, fulfilment,
campaigns, the people who weave the pieces, and the money.

Static Next.js front end + Supabase (Postgres, auth, row level security).
Deployed to GitHub Pages; no server to run or pay for.

## Screens
**Sell** — dashboard, products, product launch desk, orders, showrooms (with a public buyer page)
**Fulfil** — shipments, payments, returns and exchanges
**Customers** — contacts, companies, pipeline, activities
**Marketing** — campaigns (audience + content plan), content calendar, performance, consent centre
**Make & spend** — weavers and suppliers, expenses, profit and loss
**Run** — tasks, automations, integrations, team and roles, settings

Light and dark mode, switched from the bottom of the sidebar.

## Roles
- **owner**, **admin** — everything; only they add people, change roles or delete records
- **manager** — catalogue, sales, fulfilment, marketing, measurement, messaging; no money
- **marketing** — changes marketing; reads catalogue and measurement
- **fulfilment** — changes fulfilment; reads catalogue and sales
- **finance** — changes money; reads catalogue, sales, fulfilment and measurement
- **pending** ("no access") — sees nothing

There is no public sign-up. An owner or admin creates each account on Team & roles, and can
change one person's access area by area there. Postgres row level security enforces all of it.

## Environment
    NEXT_PUBLIC_SUPABASE_URL=...
    NEXT_PUBLIC_SUPABASE_ANON_KEY=...
    NEXT_PUBLIC_BASE_PATH=/crm101   # only when served from a repo subpath

The anon key is public by design; the database is protected by row level security.
API keys are added on the Integrations page, which stores them encrypted in Supabase Vault.
Never put one in the code or a commit.

## Local
    npm install && npm run dev
