# Server

TypeScript and Express server using Drizzle ORM with PostgreSQL on Supabase.

## GitHub Actions

Workflows live in this repository's `.github/workflows/` directory:

- `main-pr-source.yml` checks every PR targeting `main` and passes only when
  its source is this repository's `dev` branch. In GitHub Settings > Branches
  or Rules > Rulesets, require pull requests and the **Dev branch only** status
  check for `main`. The workflow reports a failure; the required status check
  is what blocks a merge. See [GitHub branch protection documentation](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches).
- `dev-merge-build-ssh.yml` checks PRs targeting `dev` before merging. **Dev PR
  build** installs dependencies with `npm ci` and runs `npm run build` on
  Node.js 24 against GitHub's PR merge commit. **Dev SSH readiness** then
  verifies the PEM key, host entry, SSH connection, Node/npm/Git/PM2 tools,
  project folder, clean checkout, PM2 process, and Git access to `origin/dev`.
  Readiness checks do not pull code, install dependencies, build on the
  server, or restart PM2.
- After merging into `dev`, the workflow repeats the build and readiness
  checks before **Deploy to dev server** connects to `ubuntu@15.206.179.171`,
  enters `/home/ubuntu/toshcon-server`,
  switches to `dev`, pulls with `git pull --ff-only origin dev`, installs
  dependencies with `npm ci --include=dev`, runs `npm run build`, and restarts
  the PM2 process with `--update-env`. Closing a PR without merging skips the
  jobs. Remote deployments run one at a time; a failed command stops the
  deployment before the next command runs. Each SSH setup and remote command
  has a named log group, completion message, and failure annotation with its
  step name, line, and exit code. Private keys and application environment
  values are not printed. npm caching is disabled to avoid cache-write warnings.

### Required merge checks

In GitHub Settings > Rules > Rulesets (or Branches > Branch protection),
protect `dev` with **Require a pull request before merging** and **Require
status checks to pass before merging**. Select both checks:

- **Dev PR build**
- **Dev SSH readiness**

Enable **Require branches to be up to date before merging** and disable
bypasses if everyone must meet these checks. Run the workflow on a PR once
if the check names are not yet available in GitHub's selector. The workflow
files alone do not configure or enforce branch protection. Merging remains
a manual action, or uses GitHub auto-merge if separately enabled.

Do not require **Deploy to dev server** before merging: deployment intentionally
runs after the merge. A subsequent deployment failure does not undo the merge.

Before merging into `dev`, add these repository secrets under Settings >
Secrets and variables > Actions:

| Secret | Value |
| --- | --- |
| `DEV_SSH_PRIVATE_KEY` | Complete, unencrypted PEM private key, including the BEGIN/END lines and newlines. Its public key must be authorized for the remote `ubuntu` user. |
| `DEV_SSH_KNOWN_HOSTS` | Verified SSH `known_hosts` entry for `15.206.179.171`. Replace any entry for the previous IP. |

Obtain the host entry from a trusted machine using
`ssh-keyscan -H 15.206.179.171`, verify its fingerprint against the server through
a trusted channel, and save the entry as `DEV_SSH_KNOWN_HOSTS`. The workflow
requires a matching host key and removes its temporary key files on exit.
The server must accept SSH from the GitHub runner on port 22.

The remote checkout must already exist at `/home/ubuntu/toshcon-server`, with
the `dev` branch available and Git credentials allowing `ubuntu` to pull from
`origin`. Node.js, npm, and PM2 must already be installed for `ubuntu`; the
workflow loads `~/.nvm/nvm.sh` if present. Keep the application's `.env` on
the server.

The existing PM2 process is assumed to be named `toshcon-server`. If it has a
different name, set the repository Actions **variable** `DEV_PM2_APP` to the
name shown by `pm2 list`. The workflow checks that process exists before
updating the checkout and uses [PM2's restart command](https://pm2.keymetrics.io/docs/usage/process-management/).

## HTTP server

`npm run dev` starts the Express app on validated `PORT` (default `4000`).
`GET /health` returns `{"status":"healthy"}` without querying the database.
`ADMIN_ORIGIN` configures the allowed browser origin for CORS and defaults to
`http://localhost:3000`. Both settings are documented in `.env.example` and
validated alongside `DATABASE_URL` before startup.

`src/app.ts` configures middleware and routes; `src/index.ts` starts the listener.
The health route and controller live in `src/api/v1/modules/health/`.

## Product enquiry APIs

- `POST /api/v1/enquiries` accepts an authenticated customer's `requestId` (UUID),
  `subject`, `message`, optional `phone`, and `items` containing `productId` and
  `quantity`. Each request supports 1–50 distinct products with quantities from
  1 to 100,000. Inactive or missing products and inactive/incomplete users are
  rejected. Customer identity and product snapshots come from the database.
- `GET /api/v1/enquiries` requires the existing platform admin authorization.
  It returns `{ data: [...] }` newest first, including contact details and all
  product quantities. Legacy single-product enquiries are still supported.

- `GET /api/v1/enquiries/analytics?days=30&interval=daily` uses the same admin
  authorization and returns `{ data: { startDate, endDate, timezone, interval,
  total, open, closed, overdue, trend, statuses, customerTypes, products, ageing } }`.
  `days` accepts 30, 60, or 90 (default 30); `interval` accepts daily, weekly,
  or monthly (default daily). Invalid filters return 400. Calendar dates use
  `Asia/Kolkata`, weeks start Monday, and empty trend buckets are zero-filled.
  All counts use enquiry creation dates in the selected inclusive period.
  New/in-progress enquiries are open; resolved/closed are excluded from ageing.
  Top products count distinct enquiries per product, including multi-product
  snapshots and legacy links; quantities never inflate counts. Customer type
  comes from the current linked user, with Unknown for guest/deleted accounts.
  The database aggregates both breakdowns in one statement snapshot; contact
  details and enquiry messages are not returned. Responses are not cached.
  No additional migration is needed beyond the existing enquiry schema.

`npx tsx tests/enquiry-analytics.integration.ts` verifies reporting SQL against
temporary tables in a rolled-back transaction without modifying application
records or applying migrations.

The enquiry and all items save in one transaction. The request UUID prevents
duplicate records when checkout retries. Item names, SKUs and category/type
names are retained after catalog edits or product deletion.

Migration `0005_enquiry_items` adds only the `enquiry_items` table, its foreign
keys and index. Run `npm run db:migrate` against the intended database before
using these APIs. Existing enquiry rows are preserved.

`npx tsx tests/enquiries.integration.ts` checks the generated migration (when
needed), real multi-product persistence, retries and snapshot retention inside
one rollback-only transaction. Test records and any test DDL are rolled back.
`npm test` uses mocked database access and does not apply migrations.

## User and organisation APIs

- `GET /api/v1/users` returns `{ data: [...] }` from `users` with a left-joined
  `organisation` object (null for users without an organisation). Authentication
  provider client identifiers are excluded. Results are newest first.
- `GET /api/v1/organisations` returns `{ data: [...] }` from `organisation`,
  including organisations without users, newest first.

Both list endpoints require a verified Cognito access token whose email is in
the comma-separated `ADMIN_EMAILS` server setting. They send `Cache-Control:
no-store`. Database failures return a generic JSON 500 response.

The same Cognito authentication and `ADMIN_EMAILS` middleware protects every
product, product-category and product-type read/write endpoint, product file
reads, and image/document upload signing. It runs before the feature handlers;
anonymous requests receive 401, and verified non-admin identities receive 403.
The admin panel calls `/api/v1/admin/health` with the same protection. `/health`
remains a public operational probe. Dealer-only GST signing and certificate
routes retain their authenticated dealer/ownership rules.

### Approvals and dealer GST certificates

- `GET /api/v1/auth/admin-session` checks the Cognito identity and admin allowlist.
- `PATCH /api/v1/users/:id/approval` accepts `{ "approved": true }` (or false
  to return to pending). Approval requires an active user with verified email.
- `GET /api/v1/organisations/:id/review` returns the organisation and GST
  certificates submitted by its members.
- `PATCH /api/v1/organisations/:id/approval` accepts `{ "approved": true,
  "certificateIds": ["reviewed-document-uuid"] }`. Dealer organisations require
  at least one certificate. The reviewed IDs must match the current certificates;
  a new submission during review returns 409. Set approved to false to revoke.
- `GET /api/v1/organisations/:id/certificates/:documentId/file` returns a signed
  download URL. All organisation review/approval/file routes are admin-only.
- `POST /api/v1/uploads` accepts `{ "kind": "images" | "documents" | "gst",
  "name": "certificate.pdf", "mimeType": "application/pdf", "size": 1234 }`.
  It returns a five-minute PUT URL, key, and required headers. File bytes upload
  directly from the browser to S3. Images and other documents are limited to 2 MB;
  PDFs are limited to 5 MB. GST supports PDFs and images only and requires a
  verified Cognito token for an active dealer with an active linked organisation.
- `GET /api/v1/users/me/gst-certificates` lists the signed-in dealer's submissions.
- `POST /api/v1/users/me/gst-certificates` accepts `{ "key": "uploaded-key",
  "name": "certificate.pdf" }`. It checks key ownership, S3 object existence,
  content type and size, and attaches it using the existing `user_documents`
  table. Duplicate attachment retries are idempotent. Each new submission resets
  organisation approval to pending in the same transaction.
- `GET /api/v1/users/me/gst-certificates/:id/file` returns a signed download URL
  only for the dealer's own certificate. GST keys cannot use the public product
  file redirect. Signed downloads expire after 15 minutes.

User and organisation approval are separate; pending dealers can sign in and
submit certificates. Approving an organisation also verifies its submitted GST
documents. Rejection is a separate state from pending and inactive.

### Organisation rejection, invitations and email

Apply `src/db/migrations/0003_organisation_workflows.sql` through the normal
Drizzle migration process before deploying this version. It adds organisation
review/delivery fields and invitation expiry/acceptance/revocation fields.
Previously verified organisations stay approved; legacy invitations expire seven
days after original creation. Application startup does not apply migrations.

- `PATCH /api/v1/organisations/:id/rejection` is platform-admin-only and accepts
  `{ "reason": "Upload a clearer GST certificate.", "certificateIds": [] }`.
  The reason must have 5–2000 characters and certificate IDs must match the
  current review snapshot. Rejection leaves the organisation active. A dealer's
  new certificate resets status to pending and clears the rejection/review fields.
- Approval and rejection email the organisation email, falling back to an active
  organisation admin's email. Pending decisions do not send decision emails.
- `POST /api/v1/organisations/:id/notification` is platform-admin-only and retries
  the current unsent notification. Sending starts after the decision commits,
  using a separate row-locked transaction to serialize retries. A recorded send
  is not resent; email failure does not undo the review.
- `GET /api/v1/membership/team` lists the caller's members and invitations.
  Only active admins of approved, active organisations can access it.
- `POST /api/v1/membership/invitations` accepts `{ "email": "member@example.com" }`
  and creates an invitation under the caller's organisation, then sends mail.
- `POST /api/v1/membership/invitations/:id/resend` renews a pending invitation
  for seven days and retries mail, with a one-minute cooldown including failures.
  `DELETE /api/v1/membership/invitations/:id` revokes it. Both enforce admin
  membership and organisation ownership.
- `GET /api/v1/membership/invitations` lists invitations for the authenticated
  Cognito email. Clients cannot supply a different recipient's email.
- `POST /api/v1/membership/invitations/:id/accept` requires that verified email.
  It rejects expired/revoked invitations, unapproved/inactive organisations,
  former inviters without admin access, and accounts in another organisation.
  New users may accept before onboarding. Acceptance assigns member access,
  retains existing identity and loyalty points, and does not automatically
  approve the account or grant platform admin access. Repeated acceptance by the
  same member is idempotent. Invitation writes are limited to 20 per identity
  per 15 minutes.

The client dashboard includes team and received-invitation controls. Invitation
mail links to `/invitations`; after sign-in, onboarding offers pending invitations
before creating a second organisation.

`src/utils/email.ts` provides the SES v2 utility. `email-templates.ts` contains
escaped HTML and plain text for invitations, approval, and rejection. The logo
is embedded as a MIME inline image from `assets/Toshcon.png`, without a public
image dependency. Set these server-only values in `server/.env`:

```dotenv
SES_REGION=ap-south-1
SES_FROM_EMAIL=toshcon@avtechnosys.com
EMAIL_APP_URL=https://your-public-client-domain.example
```

SES reuses `AWS_ACCESS_KEY` and `AWS_SECRET_ACCESS_KEY` from the existing S3
configuration; no separate SES credentials are needed. `SES_REGION` defaults to
`AWS_REGION` when omitted. `EMAIL_APP_URL` is optional and defaults to
`CLIENT_ORIGIN`; it controls the website base URL for invitation and dashboard
buttons in mail. Use the public client domain in production.

The sender must be verified in SES and the same IAM identity must be allowed to
send mail in that region. SES sandbox accounts also require verified recipients.
Delivery failure does not lose invitations or decisions. Responses
include `notification.status` (`sent`, `failed`, `not_configured`, or decision
states `already_sent`/`not_required`). The UI shows failures and offers retry.
`sent` means accepted by SES, not confirmed inbox delivery. Tests, schema
generation, and page reads do not send live email.

Configure the S3 bucket CORS to allow PUT from `CLIENT_ORIGIN` and `ADMIN_ORIGIN`
and the returned headers (`Content-Type`, `Content-Disposition`, `If-None-Match`),
or use `AllowedHeaders: ["*"]`. GST uploads sign `If-None-Match: *` to prevent
overwriting a submitted certificate. The server IAM identity needs access to
read object metadata and sign PUT/GET requests for `organisations/*/gst/*` in
addition to the existing `products/*` prefix. These AWS settings are not changed
by the application code.

The admin uses its own encrypted HttpOnly session cookie. Set `AUTH_SECRET` (at
least 32 random characters) in the admin environment. Its API routes forward
Cognito tokens server-side; tokens are never returned to admin browser code.
Admin sessions last until access-token expiry, at most one hour, then require
sign-in again. Login supports the existing Cognito MFA/password challenges.

## Client authentication

`client-web` uses NextAuth with a Cognito-backed Credentials provider and local sign-in forms. Configure the matching Cognito values in
`.env.example`; full pool, app client authentication-flow, and email-code setup is
in `../client-web/README.md`. `CLIENT_ORIGIN` defaults to port 3001, alongside
`ADMIN_ORIGIN` on port 3000.

`POST /api/v1/auth/signup`, `/confirm`, `/resend`, `/login`, `/forgot-password`,
and `/reset-password` are public and rate limited. `/login` uses Cognito
`USER_PASSWORD_AUTH`; enable `ALLOW_USER_PASSWORD_AUTH` on the app client.
Supported MFA challenges are answered through the same login endpoint.
`POST /api/v1/auth/refresh` uses `GetTokensFromRefreshToken`; `/logout` uses
`RevokeToken`. Refresh tokens are handled by NextAuth server-side, never returned
in the browser session. No hosted UI redirects are used.
`GET /api/v1/auth/me` and `POST /api/v1/auth/onboarding` require a verified Cognito
access token. Token signature, expiry, pool, and client are checked; GetUser
supplies the verified email and name. Request bodies cannot set identity,
loyalty points, membership IDs, or verification flags.

Onboarding accepts normal, dealer, oem, epc, or other. Other requires free text;
dealer/oem/epc require organisation details. User and organisation creation are
one transaction, protected by a subject-scoped advisory lock for idempotence.
The Cognito subject is stored in the existing `authClientId` field (legacy SQL
`auth0_client_id`). No migration is required. Duplicated existing organisation
names or contacts return 409; no automatic membership is granted.

Missing Cognito settings return 503 for authentication operations. Missing
`ADMIN_EMAILS` disables admin access. Health remains available. Passwords and OTPs are never stored.

## Commands

Run these from `server/`:

| Command | Purpose |
| --- | --- |
| `npm run build` | Compile TypeScript into `dist/`. |
| `npm start` | Run the compiled entry point; build first. |
| `npm run dev` | Run the TypeScript entry point and restart on changes. |
| `npm test` | Run Node's test runner with TypeScript support through `tsx`. |
| `npm run migrate` | Apply pending Drizzle migrations to the configured database. |
| `npm run generate` | Generate SQL migrations from the Drizzle schema. |

The existing `db:migrate` and `db:generate` scripts remain available as aliases.
The directory tests cover joined and unlinked users, response serialization, empty
lists, and safe API failures without changing the database.

## Structure

- `src/api/v1/modules/`: feature routes and controllers.
- `src/middlewares/`: Express middleware.
- `src/utils/`: shared utilities.
- `src/validations/`: shared Zod schemas, grouped in `<concern>.schema.ts` files
  and exported through `index.ts`.
- `src/env.ts`: loads `.env`, validates variables with Zod, and exports typed `env`.
- `src/db/index.ts`: shared database connection and `closeDb()` for shutdown.
- `src/db/connection.ts`: shared connection URL and verified TLS options for
  the runtime and Drizzle Kit.
- `certs/`: public Supabase root CA certificate; include it in deployments.
- `src/db/schema/`: table definitions and inferred TypeScript types.
- `src/db/migrations/`: generated SQL migrations and Drizzle metadata.
- `src/db/seed/`: reserved for seed scripts.

## Database setup

Run commands from `server/`:

1. Install dependencies with `npm install`.
2. Paste your Supabase **Transaction pooler** URI into `DATABASE_URL` in `.env`.
   The URI is available in Supabase Dashboard > Connect and uses port `6543`.
   URL-encode special characters in the password. `.env.example` documents the
   required variable; `.env` is ignored by Git.
3. Generate migrations for the current schema with `npm run generate`, review
   the SQL, then apply them with `npm run migrate`.

The runtime uses a shared `pg.Pool` with TLS and at most five connections per
process. The runtime and Drizzle Kit use `sslmode=verify-full` by default and
trust the bundled Supabase CA for Supabase connections. Keep `certs/` alongside
`package.json` in deployments and run commands from the server root. Queries
are unnamed by default for transaction pooling compatibility;
avoid named prepared queries and session-dependent state such as session-level
`SET` or temporary tables across transactions.

For later schema changes, run `npm run db:generate`, review the generated SQL,
then run `npm run db:migrate`. Generating SQL validates `DATABASE_URL` but does
not connect to Supabase. `npm run db:studio` opens the database browser once the
URL is configured.

All application environment variables are defined in the shared Zod schema in
`src/validations/env.schema.ts`. `src/env.ts` imports that schema, loads `.env`,
and exports validated values. Import `{ env }` from `src/env.ts` and use
`env.DATABASE_URL` instead of reading `process.env` directly. Missing, blank,
malformed, or non-PostgreSQL URLs fail validation when the module loads. Add
future variables to the shared schema and `.env.example` so consumers receive
validated, typed values. `.env` itself contains only variable values.

Keep future Zod schemas in `src/validations/` and import them where needed.
`AGENTS.md` records these conventions for future changes.

## Database schema

Table definitions live in `src/db/schema/` and are exported through its
`index.ts`. `enums.ts` holds PostgreSQL enums and `columns.ts` supplies shared
timezone-aware timestamps. Every table has a UUID primary key. These are
starter columns; no seed rows are inserted.

| Table | Sample columns and relationships | Main indexes |
| --- | --- | --- |
| `product_categories` | Name, slug, description, banner image, sort order, active status | Unique slug; name; active status + sort order |
| `product_types` | Category ID, name, slug, description, banner image, sort order, active status | Unique category/slug and ID/category pairs; name; category + active status + sort order |
| `products` | Category ID, type ID, name, slug, SKU, description, banner image, stock quantity, active status | Unique slug and SKU; category; type + category; name; created time |
| `other_user_types` | Editable name, slug, description, active status for users classified as other | Unique slug; name |
| `product_prices` | Product ID, user type enum, decimal price, currency | Unique product/type pair; user type |
| `product_documents` | Product ID, PDF name, link, MIME type, sort order | Product ID + sort order |
| `product_media` | Product ID, image/video type, name, link, alt text, sort order | Product ID + sort order |
| `users` | User type enum, optional other type ID, name, email, phone, company, type verification, total loyalty points | Unique case-insensitive email and unique phone; type + verification; other type; created time |
| `user_notifications` | User ID, title, message, type, link, read flag and time | User + created time; user + read flag + created time |
| `user_documents` | User ID, name, document type, link, verification flag and time | User + document type; verification + created time |
| `user_points_ledger` | User ID, entry type, signed points, balance after entry, description, reference, optional retry key | User + created time; reference; unique user/retry-key pair |
| `enquiries` | Optional user/product IDs, contact details, subject, message, status | User + created time; product + created time; status + created time |
| `newsletter_subscriptions` | Email, subscribed flag, subscription/unsubscription times, status update time | Unique case-insensitive email; subscribed flag + status update time; created time |
| `blogs` | Optional author ID, title, slug, excerpt, content, cover image, publication flag and time | Unique slug; created time; publication flag + publication time; author + created time |
| `careers` | Title, slug, department, location, employment type, description, requirements, experience, application email/link, active status, closing time | Unique slug; active status + created time; department |

### Product categories and types

Each product category can contain many product types. Every product type has
one required `productCategoryId`. Every product has required
`productCategoryId` and `productTypeId` fields. A composite foreign key ensures
that its selected type belongs to its selected category. Type slugs are unique
within their category; category and product slugs are globally unique in their
respective tables. Referenced categories and types cannot be deleted while
their dependent records exist.

### Blogs and careers

Blogs start as unpublished drafts. Application code sets `publishedAt` when
publishing. An optional author references a user; deleting the author preserves
the blog and sets `authorId` to null. Careers contain sample job listing fields,
with `isActive` controlling visibility and optional `closesAt` for the closing
date. Application code must enforce publication and closing-date behavior.

### User types and verification

The shared `user_type` enum contains `normal`, `dealer`, `oem`, `epc`, and
`other`. Both `users.userType` and `product_prices.userType` use this enum
directly. Users default to `normal`; a price must specify its user type.

`other_user_types` holds editable classifications only for users whose
`userType` is `other`. `users.otherUserTypeId` is an optional foreign key to
that table. Application code must clear it for all other enum values; there
are no SQL check constraints enforcing this rule. Product prices have no
other-type column or reference: every user with type `other` uses the product's
single `other` price.

A user's `isVerified` flag applies to their current classification. Application
code must reset verification when changing `userType` or `otherUserTypeId`;
the schema does not do this automatically. User document verification is
tracked independently.

### Pricing and product files

Prices and image/video links are stored only in their separate tables. Each
product/type pair has one price, with its own required currency. Pass decimal
prices as strings (for example `"1250.00"`) to retain precision. Documents and
media use `sortOrder` to control display order.

### Points and subscription history

Ledger types are `earned`, `redeemed`, `refunded`, `expired`, and `adjustment`.
Earned/refunded entries use positive points, redeemed/expired entries use
negative points, and adjustments may use either sign. Application code must
insert a ledger entry and update `users.totalLoyaltyPoints` in one database
transaction, serializing changes for the same user to keep balances correct.
The schema does not implement automatic balance updates or enforce ledger
immutability. Supply a stable `idempotencyKey` when retrying a points operation
to prevent duplicate entries for that user.

Newsletter `updatedAt` tracks any Drizzle update. Application code must set
`statusUpdatedAt` only when the subscription status changes, and maintain
`subscribedAt` / `unsubscribedAt` on subscription changes.

### Foreign keys and constraints

Deleting a product cascades to its prices, documents, and media. Deleting a
user cascades to notifications and documents, while existing points history
prevents deletion of that user. Enquiries retain their contact information if
a linked user or product is deleted, with the corresponding foreign key set to
null. Referenced other user types cannot be deleted while users use them.

Row level security and custom SQL check constraints are absent from the schema.
Primary keys, foreign keys, uniqueness, required columns, and enums remain.
`updatedAt` is refreshed by Drizzle updates; direct SQL updates must set it
explicitly. Ledger entries only have `createdAt` because they represent history.

The composite product-type/category key is a table-level unique constraint so
it exists before the product foreign key is created. Keep generated migration
SQL and its snapshot in sync when reviewing migration changes.

```ts
import { db } from "./db/index.js";
import { products, productPrices, type UserType } from "./db/schema/index.js";

// Assign a price directly to one of the shared enum values.
async function createProduct(
  userType: UserType,
  productCategoryId: string,
  productTypeId: string,
) {
  return db.transaction(async (tx) => {
    const [product] = await tx.insert(products).values({
      productCategoryId,
      productTypeId,
      name: "Example product",
      slug: "example-product",
    }).returning();

    if (!product) throw new Error("Product was not created");

    await tx.insert(productPrices).values({
      productId: product.id,
      userType,
      price: "1250.00",
      currency: "INR",
    });

    return product;
  });
}
```

Use `npm run typecheck` to check types and `npm run build` to compile to `dist/`.
