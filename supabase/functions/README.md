# Edge functions

A push to `commerce-os` that touches anything in this folder deploys these
functions. `.github/workflows/functions.yml` does it, using the
`SUPABASE_ACCESS_TOKEN` repository secret.

Before this existed, functions were uploaded by hand. That is how `launch-assist`
(78 KB) came to be retyped whole for one-line changes, and how five functions
ended up running with no source in this repository at all.

## Deployed from here

| function | JWT verified | called by |
|---|---|---|
| `launch-assist` | yes | the app, signed in |
| `social-agent` | yes | the app, signed in |
| `competitor-scan` | yes | the app, signed in |
| `blog-agent` | yes | the app, signed in |
| `team-access` | yes | the Team page; checks the caller is an owner or admin |
| `department-agent` | yes | the app, signed in |
| `nim-models` | yes | the app, signed in |
| `connections` | no | the Integrations page, and services returning from a sign-in. Checks both itself |
| `meta-sync` | no | pg_cron daily, and Refresh on the dashboard. Checks both itself |
| `shiprocket` | no | the app and the scheduler. Checks both itself |
| `campaign-agent` | no | a browser redirect, which carries no user token |
| `whatsapp-agent` | no | Meta's webhook, which carries no user token |
| `batch-runner` | no | pg_cron, which has no user. Checks a Vault secret itself |

The JWT column is not a default. Those marked `no` are reached by callers
that cannot present a signed-in user's token, so deploying them with
verification on would lock out the only callers they have.

`go` and `track` are live and have source here, but the workflow does not deploy
them yet.

## Keys

Functions read keys through `_shared/keys.ts`: a key connected on the
Integrations page (Vault, names starting `conn:`) wins over the Edge Function
secret of the same name.

_Deploys run from `.github/workflows/functions.yml`._

_The deploy step passes `--yes`; CI has no terminal to confirm at._
