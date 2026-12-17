# Activate hosted government ID checks
Roomistry's optional Didit-backed integration is implemented but disabled until the owner creates and configures a provider account. The academic guided demo uses fictional results only; it never accepts government document images or numbers.

## 1. Provider account and sandbox
1. Open the official Didit Business Console at https://business.didit.me/ and create a Roomistry application in Sandbox. Do not select billing or a paid plan without reviewing costs and eligibility.
2. Review document coverage for India, permissions, retention/deletion choices, privacy policy, consent, biometric processing and government-ID requirements. A scan check does not prove an official government registry check. Enable only document types that the provider actually supports for your account and intended use. In particular, confirm any restrictions for Aadhaar and PAN; start with an eligible passport or driving licence workflow rather than assuming Aadhaar/PAN eligibility.
3. In Workflows, create and publish a hosted ID-verification workflow including date-of-birth extraction, active liveness and face matching. Configure the workflow to accept the intended document and issuing country. Create a distinct workflow for each type you want Roomistry to offer. Keep a record of its workflow ID.
4. Under Developers > API keys, create a sandbox key that can create user verification sessions and read their decisions.
5. Under Developers > Webhooks, create a v3 webhook for the eventual published Roomistry URL followed by `/api/webhooks/didit`. Subscribe to `status.updated` and `data.updated`. The URL must be reachable over HTTPS and serve the new Worker version; the older live Site does not include this route. Copy the endpoint signing secret to the host's server-side secret manager. The endpoint verifies Didit's exact-body X-Signature and X-Timestamp, rather than its deprecated envelope-only signature.

## 2. Server configuration
Set these values in the deployment provider's secure server environment, NOT the front end, chat, public repository or example file.

| Variable | Value |
|---|---|
| DIDIT_ENABLE | true once ready |
| DIDIT_MODE | sandbox |
| DIDIT_API_KEY | Sandbox API key |
| DIDIT_WEBHOOK_SECRET | Matching endpoint signing secret |
| ROOMISTRY_VERIFICATION_SECRET | Cryptographically random secret of at least 32 characters, kept stable for DOB fingerprints |
| DIDIT_WORKFLOW_PASSPORT | Published sandbox workflow ID for eligible passports |

Other configured method variables are listed in `.env.example`; leave unsupported types blank. A new secret invalidates existing DOB fingerprints, so plan re-verification when rotating it. No document scan or provider raw decision is stored by Roomistry. The hosted provider receives documents and has its own data retention policy.

## 3. Sandbox checks
After configuring all values and publishing, test with provider-approved fictional/test data only. Create a test account, verify its email, provide an adult DOB and choose the enabled method. Complete the hosted test flow and click Refresh verification in Roomistry. A successful response should read as a sandbox check, not a real verified badge. Inspect the Didit webhook delivery log and confirm that the app returns HTTP 2xx; test events not attached to a Roomistry session are safely ignored. Test declined, expired, DOB mismatch and missing liveness situations as well. Automated mocked tests are included, but actual provider API delivery and payload formats remain unverified until this step.

## 4. Live activation (optional after a successful sandbox)
Live checks use real sensitive data and may cost money. Obtain appropriate consent, confirm lawful document eligibility and retention rules with the provider and review applicable privacy/privacy notice obligations before enabling verification. Create and publish new workflows in Live, create a separate live API key and live webhook endpoint/secret, review billing and account eligibility, and update the secret manager to the actual live settings. Never reuse sandbox IDs or keys in live mode. Only a signed provider approval with explicit `environment: live`, plus an authenticated matching decision with approved document/DOB, age 18+, approved face match and liveness, may show a real badge. A forged client flag or redirect alone cannot prove identity. A provider status change or data edit can remove the badge; a fresh signed approval and decision are required if verification must be restored. Deletion in Roomistry removes its local session status, not the provider's own retained data.

If the provider does not support compliant verification for your use, leave that method disabled. The app is designed to work with unverified accounts and labels them honestly; the age gate is self-declared unless an ID check succeeds. Identity verification is not a guarantee of someone's safety or character.

Official references:
- https://help.didit.me/getting-started/sandbox-and-testing
- https://help.didit.me/integration/webhooks-basics
- https://didit.me/blog/verify-didit-webhook-signatures/
- https://docs.didit.me/reference/create-session
