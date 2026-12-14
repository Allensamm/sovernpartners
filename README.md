# Sovern Partners

A responsive, people-focused website for executive search and leadership advisory, built with Next.js and React.

## Run locally

```sh
npm ci
npm run dev
```

## Check the site

```sh
npm run lint
npm run build
```

See [CONTENT_GUIDE.md](CONTENT_GUIDE.md) for editable content locations, sample biographies, contact-form behaviour, image sources and private preview instructions.

All existing public page URLs are retained. The redesigned contact, candidate and concern forms prepare email drafts; they do not store or submit personal information to a backend.

## Recruitment CMS

### Supabase and Vercel setup

1. In the intended Supabase project, open **Connect → Transaction pooler** and copy the Postgres URI. Insert the database password, URL-encoding special characters. Use a database role that can create and own the private `recruitment` schema.
2. In the Sovern Partners Vercel project, set the following **Production** environment variables. Use a separate Supabase database for previews or local testing.

   | Variable | Value |
   | --- | --- |
   | `SUPABASE_DB_URL` | Supabase transaction pooler URI. The app also accepts the Supabase Vercel integration’s `POSTGRES_URL`. |
   | `SOVERN_ADMIN_EMAIL` | Your initial CMS administrator’s email. |
   | `SOVERN_ADMIN_PASSWORD` | Your initial CMS administrator’s password, 12–256 characters. |

3. Redeploy, then open `/admin`. On the first recruitment request, the server creates the schema and two unpublished example listings. When both admin variables are present it provisions the administrator once. Sign in with the email and password you set. After successful sign-in you can remove the two bootstrap variables and redeploy. Keep the database URL configured.

The CMS stores its own password hashes and sessions in Supabase Postgres. Registration continues to use email and password without a verification email. Keep the recruitment schema private and the database URL server-side. Existing SQLite files are left on disk. If an earlier installation contains real applicants, transfer those records before switching it over.

For local development, place the variables in the ignored `.env.local` file. To intentionally create another administrator or reset an administrator password, supply `SOVERN_ADMIN_PASSWORD` in a private shell environment and run:

```sh
node --env-file=.env.local scripts/create-admin.mjs admin@your-domain.example
```

Open /admin to sign in. The supplied Symetra and LPL listings start as unpublished drafts. Review the text, requirements and stage names before publishing. Pasting additional roles creates separate drafts. Applicants use /jobs and /dashboard. Submissions support text, document links, and multiple private documents and images per application (up to 4 MB per submission). Account resets invalidate existing candidate sessions. Share replacement passwords privately after confirming the candidate’s identity. Activity measurement is optional in the footer. Departures are best-effort browser events.
