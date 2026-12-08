# Order Manager

A private workspace for managing orders, customer contact details, catalog items, and payments. The responsive browser app uses native JavaScript and CSS. Its API runs on Cloudflare Workers with D1. The local version runs the same API and initial SQL schema using Node's built-in SQLite.

## Run locally

Requires Node.js 24 or later. From this folder:

```sh
npm start
```

Open http://127.0.0.1:4173. The local server binds to loopback and stores data in `.data/studio.sqlite`. Review with sample names on your own computer. The local database starts with an empty catalog and no orders. Add an item in Catalog to create your first order. Local records and the deployed database are independent.

Order dates use Indian Standard Time. Money is stored in whole paise. Dashboard order totals use the scheduled date, and collections use the date each payment was received. The monthly balance covers that month's orders. Cancelled orders remain in total orders, recorded payments remain in collections, and cancelled balances are excluded from the amount to collect. Each order supports a deposit and a final payment, both editable from the booking details. Online and cash are payment record types. The app does not initiate transfers.

## Deploy under your Cloudflare account

1. Sign into your Cloudflare account using `npx wrangler login`. Choose the Workers Free plan and make a D1 database with `npx wrangler d1 create order-manager`. Put the returned database ID in `wrangler.toml`.
2. Apply the initial migration with `npx wrangler d1 migrations apply order-manager --remote`. Deploy with `npx wrangler deploy`. At this stage the API denies access because the owner and Access settings are empty.
3. In Cloudflare Zero Trust, enable one-time PIN sign-in. Protect the Worker's production URL with Cloudflare Access and create an Allow policy for the owner's exact email address. Remove any broader Allow rules and keep preview URLs off.
4. In `wrangler.toml`, set `ACCESS_TEAM_DOMAIN` to the Zero Trust team hostname (such as `your-team.cloudflareaccess.com`), `ACCESS_AUD` to the Access application's audience tag, and `OWNER_EMAIL` to her approved email. Deploy again with `npx wrangler deploy`.
5. Verify the generated HTTPS link from a phone. Confirm a logged-out window prompts for sign-in, an unapproved address cannot get in, and an approved session can create and reopen a sample order. Use real customer data once this check passes.

[Worker access setup](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) · [One-time PIN login](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/) · [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/)

## Backup and recovery

D1 Time Travel provides seven days of point-in-time recovery on the free plan. To retain an independent copy, export the D1 database to SQL and keep the export in private storage controlled by the owner.

```sh
npx wrangler d1 export order-manager --remote --output=orders-backup.sql
```

To verify an export, create a separate empty D1 database named `order-manager-restore-check`. Import the export into that database and compare its record counts with the source.

```sh
npx wrangler d1 execute order-manager-restore-check --remote --file=orders-backup.sql
npx wrangler d1 execute order-manager-restore-check --remote --command="SELECT (SELECT COUNT(*) FROM bookings) AS bookings, (SELECT COUNT(*) FROM payments) AS payments, (SELECT COUNT(*) FROM services) AS services;"
```

For an incident, export the current live database before restoring and verify balances and the order calendar after recovery.

[D1 export and import](https://developers.cloudflare.com/d1/best-practices/import-export-data/) · [Point-in-time recovery](https://developers.cloudflare.com/d1/reference/time-travel/)

## Verify

Run `npm test` to exercise the booking, conflict, payment, and catalog API against SQLite.
