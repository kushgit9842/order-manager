# Order Manager

A workspace for managing orders, customer contact details, catalog items, and payments. The hosted app uses Vercel Functions and an existing Neon PostgreSQL database. Local review uses SQLite on loopback.

## Review locally

Requires Node.js 24 or later. From this folder:

```sh
npm install
npm start
```

Open http://127.0.0.1:4173. For an isolated review database, run `STUDIO_DB_PATH=.data/review.sqlite npm start`. The local preview opens directly and saves records to the selected SQLite file.

An optional `.data/workspace.json` supplies the local branding and starter catalog. The `.data/` directory is ignored by Git. The catalog uses stable IDs to insert each starter item once, so later app edits to names and prices are retained.

The workspace configuration uses this shape:

```json
{
  "brand": "Example Workspace",
  "owner": "Owner",
  "greeting": "Order overview",
  "catalogNotes": [],
  "catalog": [
    { "id": "starter-01", "category": "General", "name": "Sample item", "price": 10000 }
  ]
}
```

Prices use whole paise. Dates use Indian Standard Time. Payments are recorded manually.

## Host a personal preview on Vercel

1. Run `npx vercel login` and `npx vercel link` from this folder. Create or link a personal Vercel project. The [Vercel configuration](vercel.json) serves `public` and routes API requests to the Node.js function.
2. In **Settings → Deployment Protection**, enable **Vercel Authentication** with **Standard Protection** or **All Deployments**. This restricts the preview to authorized Vercel users. The app itself opens directly.
3. In **Settings → Environment Variables**, set `DATABASE_URL` for **Preview** to the same Neon connection string used by the existing deployment. To display the local branding, optionally set `WORKSPACE_PROFILE` for **Preview** to the contents of `.data/workspace.json`.
4. Run `npx vercel` from this folder to deploy the local files as a Preview. Open the URL and verify that Overview and Catalog show the existing records.

The app expects the existing Neon database to contain the `services`, `bookings`, and `payments` tables. Deployment runs no migrations or catalog imports. Opening the app reads existing records. Saving an order, payment, or catalog edit writes to that database.

Firebase sign-in source is saved in `inactive/firebase/` for future use. Vercel uploads exclude this directory and the local workspace configuration.

[Vercel CLI deployments](https://vercel.com/docs/cli/deploy) · [Deployment protection](https://vercel.com/docs/deployment-protection) · [Vercel environment variables](https://vercel.com/docs/environment-variables)

## Verify

Run `npm test` to check order creation, scheduling conflicts, payments, and authentication.
