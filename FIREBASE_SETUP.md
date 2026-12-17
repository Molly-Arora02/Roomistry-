# Connect Roomistry to Firebase
Roomistry supports three explicit backend modes. The current public Site still uses the legacy Cloudflare D1 mode. We recommend **Firebase Authentication + Cloudflare D1** for the production update. This uses the existing database and does not need a Google service-account private key. Full Firebase Authentication + Cloud Firestore remains an optional mode.

The dedicated project `roomistry-5b6d3` is provisioned: Email/Password Authentication is enabled, the default Standard Firestore database is in Delhi (asia-south2) with deny-by-default rules, the message index is enabled and the web app is registered. The hosting runtime has the project ID and web API key staged. Google Cloud IAM access was blocked, so the recommended mode avoids service-account credentials entirely. The new mode is coded and tested locally against mocked Firebase endpoints and real local SQLite; production activation and real-account testing are pending.

## Recommended mode: Firebase Auth + existing D1

| Runtime setting | Value |
| --- | --- |
| ROOMISTRY_BACKEND | `firebase-d1` |
| FIREBASE_PROJECT_ID | `roomistry-5b6d3` |
| FIREBASE_WEB_API_KEY | Registered web application's API key |
| DB | Existing D1 database binding |

These are all the Firebase settings needed in this mode. The Worker verifies sessions with Google and checks that the token issuer, audience and subject belong to the configured Firebase project. All Roomistry records persist in D1. Apply every ordered SQL migration through `0005_account_namespaces.sql` before enabling it. A project-specific opaque account ID and namespace isolate new Firebase records from legacy platform accounts. No data is deleted or silently linked by email.

After explicit owner approval, publish the tested build and set the backend to `firebase-d1`; then follow the production verification checklist below. Keep the previous mode live until that approval. No private key, Firestore IAM grant or extra billing is required by this mode. The Firestore database remains provisioned but unused. Run `npm test` to reproduce local results.

## Optional full Firestore mode

The steps below describe the separate `firebase` mode for a future migration if desired. Service-account setup and the local connection checker are **not required** for the recommended hybrid mode.

## 1. Create your Firebase project
1. Open https://console.firebase.google.com/ and choose **Create a project**.
2. Name it Roomistry. The actual **Project ID** may have a generated suffix. Google Analytics is optional for this project.
3. Open Project settings > General > Your apps. Register a Web app to obtain the Firebase web configuration. Record the **projectId** and **apiKey**; the browser bundle doesn't need them because requests go through Roomistry's server.

## 2. Turn on Firebase Authentication
1. Open Authentication > Get started > Sign-in method.
2. Enable **Email/Password**. Save. Do not enable anonymous auth for Roomistry.
3. Review Authentication settings and email templates; require a password policy and keep email enumeration protection enabled where available. Verification and password reset emails use Firebase's hosted action handlers. Configure the application domain as needed for email links. Use a test email address you control to test verification and password reset; no real ID documents are needed.
4. Firebase login confirms control of an email address. It does not verify age or government identity.

## 3. Create Cloud Firestore (optional full mode only)
Choose a **Standard edition**, `(default)` Firestore database in a suitable location (select carefully; it cannot simply be changed later). Start in **production mode**, not public test mode. Roomistry does not expose direct Firestore access to browsers.

For this new dedicated Firebase project, deploy the provided deny-by-default rules and message index. From the extracted source folder, using the official Firebase CLI:
```sh
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules,firestore:indexes --project YOUR_ACTUAL_PROJECT_ID
```
Or publish the contents of `firestore.rules` in Firebase Console > Firestore > Rules, and create the composite index:
- Collection ID: `roomistry_messages`
- Query scope: Collection
- Fields: `pair` ascending, `created_at` descending

Wait until the index is enabled. The rules intentionally deny all browser direct reads/writes, including signed-in users. Server requests use IAM permissions instead of bypassing the server's authorization. Do not apply these rules to an unrelated project.

## 4. Set up least-privilege service-account access (optional full mode only)
In the Google Cloud console for the **same new Firebase project**, use IAM & Admin > Service Accounts. Create a dedicated account for Roomistry's Firestore backend, with **Cloud Datastore User** (`roles/datastore.user`), which permits database reads/writes. Do not grant Owner or Editor. If your organization allows key creation, generate a JSON key for that account using its Keys tab. This private key is a credential; do not post it in chat, email, GitHub, screenshots or client-side code.

Use the hosting service's server-side secret manager for these values:

| Key | Value |
| --- | --- |
| FIREBASE_PROJECT_ID | Actual Firebase project ID |
| FIREBASE_WEB_API_KEY | Web app config `apiKey` |
| FIREBASE_CLIENT_EMAIL | Service account JSON `client_email` |
| FIREBASE_PRIVATE_KEY | Service account JSON `private_key` |
| ROOMISTRY_BACKEND | `firebase` |

The adapter accepts a PEM private key with actual line breaks or escaped `\\n`. Never commit a service account JSON or environment file. In Sites, use its native production runtime secret configuration (mark the private key secret; preferably protect all credentials) and redeploy. For a different host, configure the equivalent secure runtime environment. If key generation is prohibited, use a supported identity federation/service account token approach instead; this adapter currently supports private-key-based OAuth only.

**Set ROOMISTRY_BACKEND to firebase only after the database, index, email provider, and all credentials are ready.** Leaving it unset or set to `d1` retains the current backend; an incompletely configured explicit Firebase mode reports the configuration error instead of silently writing to D1.

## 5. Check the live Firestore connection locally (optional full mode only)
This check can be run on your own Mac/PC even when the shared browser cannot open Google Cloud. It does not send a secret to ChatGPT or modify the current hosted deployment.

1. In your own Google Cloud console, confirm the dedicated service account is in the **roomistry-5b6d3** project and has the **Cloud Datastore User** role, not Owner/Editor. Open that account's **Keys > Add key > Create new key > JSON** if a key is not already created and your project policy allows it. Keep the downloaded file outside the extracted source directory and private. Do not upload it to chat or GitHub.
2. Install Node.js 22+ if needed. Extract the Roomistry source archive, open your terminal in the extracted `roomistry` folder and run:
   ```sh
   npm run firebase:check
   ```
3. When prompted, enter the local JSON file path, confirm the project ID is `roomistry-5b6d3`, and paste the web API key from Firebase > Project settings > General > Roomistry Web > configuration. The key file is read directly from your computer; there is no new copy, log or credential in the source checkout. The web API key is not the service-account private key.
4. The checker tests the web authentication endpoint with an intentionally invalid ID token, obtains a short-lived OAuth service-account token, then creates, reads and deletes one synthetic record in `roomistry_connection_checks`. It verifies database access, not end-to-end sign-in. It never reads existing user documents. If cleanup fails, it identifies the exact synthetic document to remove. Send only the PASS/FAIL result (never screenshots containing credentials).
5. After a PASS, optionally answer `y` to start Roomistry locally at http://localhost:3000 with Firebase credentials kept in the running process. The server binds only to loopback, not your network. Sign up with a test email you control, verify that email, and test the onboarding with fictional details; check the Firebase Auth and Firestore consoles. Stop the local app with Ctrl+C.

This local checker has passed automated mocked HTTP tests. It has not been run against your actual Google account/key. It does not automatically install production secrets, activate the hosted Firebase backend, or publish the project.

## 6. Verify the production integration
Open the published site in a top-level browser tab, use Create account, sign up with a test email, confirm the email link, click I verified my email, and complete the nine-step adult onboarding. Check Firebase Console Authentication for that user, then D1 for the matching opaque profile record (or Firestore's `roomistry_profiles` collection only in full Firestore mode). Use two different verified test accounts to publish discoverable profiles, like each other, send a message, test a vacancy, save a home, and block one account. Sign out and sign in again. Confirm that a blocked profile cannot communicate or view protected information, and saved homes only appear for their owners. The app's Delete my data option removes Roomistry records; it does not remove the separate Firebase email/password login from Authentication. Remove test records from the dedicated project when appropriate.

## Architecture and boundaries
- The browser talks to the Roomistry Worker only. Server-side REST calls use the Firebase Auth web API. In recommended hybrid mode the Worker reads/writes D1 directly through parameterized SQL; in optional full Firestore mode it uses Firestore REST with short-lived OAuth tokens signed by the dedicated service account.
- Firebase ID and refresh tokens are in Secure, HttpOnly, same-site cookies, not JavaScript localStorage. Firebase validates the ID token and verified email at the server before allowing real account operations.
- In full Firestore mode, live collections are prefixed `roomistry_`: profiles, swipes, blocks, messages, reviews, household, vacancies, saved_homes, reports, calls, identity_verifications, turn_grants. Only safe public profile projections go to other users; private birthdates, private KYC references, and saved homes are never returned to other accounts.
- Firebase mode is a separate account/data namespace. Existing D1 accounts are **not** automatically migrated or identity-linked by email; keep D1 until you explicitly plan and verify the migration. Switching back to D1 retains its existing records. Existing device-local saved homes remain with guided demo rather than being silently uploaded.
- See [KYC_SETUP.md](KYC_SETUP.md) for the separately configured government-ID provider and [CALL_SETUP.md](CALL_SETUP.md) for call relay setup; demo checks are never real checks. Never upload real Aadhaar/PAN/passport scans to the demo or to Firestore.
- The included contract suite simulates Firebase HTTP responses; it verifies app behavior without an actual project. A real, two-account smoke test is required after configuration. Firewall/hosting access to Google APIs, cookie behavior on the published host, quotas and emails must be confirmed. Firebase quotas and billing may vary; keep an eye on consumption. Firestore discovery currently considers up to 500 opted-in candidates per request; production-scale ranking and pagination are a future improvement.

## Official references
- https://firebase.google.com/docs/auth/web/password-auth
- https://firebase.google.com/docs/reference/rest/auth
- https://firebase.google.com/docs/firestore/use-rest-api
- https://firebase.google.com/docs/firestore/manage-databases
- https://firebase.google.com/docs/rules/manage-deploy
- https://firebase.google.com/docs/reference/firestore/indexes
- https://cloud.google.com/firestore/docs/security/iam
