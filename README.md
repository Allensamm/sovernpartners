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

Run the full Next.js server with Node 22.13 or later and a persistent local disk. Set SOVERN_DATA_DIR to a private, durable directory outside public/. The default is ./data. Run a single server instance against this database and back up the SQLite database using SQLite backup tooling. Use HTTPS in production. Set NEXT_PUBLIC_SITE_URL to the public origin. The static Sites export contains the interface only and requires the recruitment API on the same origin for live use.

Create the first administrator from the server directory. In zsh, enter the password at the hidden prompt (12–256 characters).

```sh
read -rs 'SOVERN_ADMIN_PASSWORD?Admin password: '
export SOVERN_ADMIN_PASSWORD
node scripts/create-admin.mjs admin@your-domain.example
unset SOVERN_ADMIN_PASSWORD
```

Open /admin to sign in. The supplied Symetra and LPL listings start as unpublished drafts. Review the text, requirements and stage names before publishing. Pasting additional roles creates separate drafts. Applicants use /jobs and /dashboard. Submissions support text and document links. Account resets invalidate existing candidate sessions. Share replacement passwords privately after confirming the candidate’s identity. Activity measurement is optional in the footer. Departures are best-effort browser events.
