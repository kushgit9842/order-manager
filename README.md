# Order Manager

A private workspace for managing orders, customer contact details, catalog items, and payments. The online version uses Netlify Functions, Neon PostgreSQL, and Firebase Google sign-in. The local version uses Node's built-in SQLite.

## Run locally

Requires Node.js 24 or later. From this folder, run:

```sh
npm start
```

Open http://127.0.0.1:4173. The server listens on loopback and saves data in `.data/studio.sqlite`. Add a catalog item to create a new order. Order dates use Indian Standard Time and amounts are stored in whole paise. Payments are recorded manually.

## Deploy on Netlify Free

1. Create a **Neon Free** project. Open its **SQL Editor**, choose the intended production branch and database, and run [the schema](migrations/0001_studio.sql) once in an empty database. Under **Connect**, copy the pooled PostgreSQL connection string.
2. Create a **Firebase Spark** project. Register a **Web** app in Project settings and enable **Google** under **Authentication → Sign-in method**.
3. In Netlify, select **Add new project → Import an existing project → GitHub** and select the repository. Use branch `main` and the repository root. The checked-in [Netlify configuration](netlify.toml) sets the publish directory to `public` and the functions directory to `netlify/functions`. Leave the build command empty.
4. Add the following variables in the deploy setup if it offers them. Otherwise, deploy once, add the variables under **Project configuration → Environment variables**, then redeploy. Make the variables available to **Functions** at runtime.

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | Pooled connection string from Neon **Connect**. Keep this out of the repository. |
   | `OWNER_EMAIL` | Exact Google account email authorized to access the workspace. |
   | `FIREBASE_WEB_CONFIG` | Firebase's web app configuration as JSON with these four keys. Take the values from **Project settings → Your apps**. |

   Example JSON structure for `FIREBASE_WEB_CONFIG`:

   ```json
   {"apiKey":"YOUR_WEB_API_KEY","authDomain":"YOUR_PROJECT.firebaseapp.com","projectId":"YOUR_PROJECT","appId":"YOUR_WEB_APP_ID"}
   ```

5. In Firebase, open **Authentication → Settings → Authorized domains** and add the final Netlify hostname, such as `order-manager-example.netlify.app`. Use the hostname alone. Use the provided Netlify URL on the Free plan.
6. Open the HTTPS link with the approved Google account. Create a sample catalog item and order, then reopen the order on a second device. Try an unapproved account and verify that it has no access to order data.

The SQLite database is local to your computer. The deployed PostgreSQL database starts empty. Import existing records explicitly if you want them online.

[Netlify project import](https://docs.netlify.com/manage/projects/add-new-project/) · [Netlify environment variables](https://docs.netlify.com/build/functions/environment-variables/) · [Neon console](https://neon.com/docs/get-started/signing-up) · [Firebase Google sign-in](https://firebase.google.com/docs/auth/web/google-signin)

## Verify

Run `npm test` to exercise order creation, conflicts, payments, and authorization against the local implementation.
