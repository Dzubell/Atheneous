# School quiz practice

Static site plus a small Cloudflare Worker (`/api/*`). Quizzes live in Firestore; admins sign in with Clerk.

## Setup

1. **Firebase**: create a project and a Firestore database (production mode). Paste `firestore.rules` into Firestore > Rules and publish.
2. **Service account**: Google Cloud console > IAM > Service accounts. Create one with only the role *Cloud Datastore User*, then create a JSON key. Never commit it.
3. **Clerk**: create an application.
   - Restrict sign-ups (only admins need accounts).
   - Sessions > Customize session token: `{"metadata": "{{user.public_metadata}}"}`
   - For each admin, set public metadata to `{"role": "admin"}`.
4. **Fill in placeholders**:
   - `public/config.js`: Firebase project ID and web API key.
   - `public/admin.html`: Clerk Frontend API URL (twice) and publishable key.
   - `wrangler.jsonc`: project ID, Clerk Frontend API URL, and the site's own origin.
5. **Secret**: `npx wrangler secret put FIREBASE_SERVICE_ACCOUNT` and paste the whole JSON key.
6. **Deploy**: `npm run deploy`, or connect the GitHub repository in Cloudflare (Workers Builds).

For local development, put `FIREBASE_SERVICE_ACCOUNT='<json on one line>'` in `.dev.vars` and run `npm run dev`.

The student page is `/`, the admin page is `/admin`.

## Test

`npm test` covers validation, scoring, admin token checks and the publish flow against an in-memory Firestore.
It does not run `firestore.rules`. After deploying, confirm that reading a draft quiz without signing in returns 403.
