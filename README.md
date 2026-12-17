# Roomistry

**Find your people. Then find home.**  
Roomistry is an AI-powered flatmate-matching and shared-living web application that helps adults find compatible roommates based on lifestyle, daily habits, budget, location, personal boundaries, and shared interests.

---

## Live Deployment

- **Live Web Application (Vercel):** _Deployment link will be updated upon Vercel publication_
- **Public GitHub Repository:** https://github.com/Molly-Arora02/Roomistry-

---

## Product Overview

Conventional property portals focus on rooms, rent, and square footage, while treating flatmates as an afterthought. In shared housing, however, day-to-day compatibility—sleep schedules, cleanliness standards, guest rules, smoking/dietary habits, financial punctuality, and communication style—determines whether a living arrangement succeeds.

Roomistry takes a **people-first, property-second** approach:
- **18+ Adult Onboarding & Account Gate:** Email/password authentication with verified email enforcement via Firebase Authentication, plus strict 18+ date-of-birth validation (`dob` and current city are kept private and never exposed to other members).
- **Nine-Stage Guided Onboarding:** Account setup, age/basic details, optional government-ID check interface (clearly distinguishing simulation/sandbox from live verification), housing intent (`Looking together`, `Have a room`, `Relocating`), three lifestyle questionnaire sections (16 dimensions with two-way preferences and non-negotiable dealbreakers), living autobiography & interests, and final review with opt-in discoverability.
- **Guided Demo Workspace:** Explicitly labeled, browser-local walkthrough with fictional profiles and sample interactions, allowing reviewers to explore the entire UX without creating a live account.
- **Explainable AI Compatibility Matching:** Weighted reciprocal preference scoring combined with TF-IDF + cosine similarity over hobbies and autobiographies, surfacing per-dimension breakdowns and tailored conversation prompts.
- **Mutual Likes & Private Messaging:** Two-sided consent before chat or calls unlock.
- **Browser Voice/Video Calling (WebRTC):** Phone-number-free calling with same-origin signaling (`offer`/`answer`), mute/camera toggles, decline/timeout handling, and optional server-issued TURN relay credentials (no media recording).
- **Flatmate Swap & Replacement Vacancies:** Post and search room openings or flatmate replacement requests.
- **Living Reviews & Saved Homes:** Bilateral shared-living confirmation (`living` -> `ended`) required before reviews unlock (reviews stay hidden until both parties submit), plus a private account-scoped shortlist of external property links.
- **Safety Controls:** Blocking (removes discovery access, disables chat/calls/vacancies between users) and user reporting.

---

## Problem Statement

Urban students and young professionals relocating for university or work frequently end up in incompatible shared flats because existing rental marketplaces optimize for property inventory rather than interpersonal compatibility. Unaligned expectations around hygiene, visitors, noise, chores, and rent splitting lead to frequent mid-lease conflicts and sudden flatmate churn. Roomistry helps adults evaluate compatibility *before* committing to a home, discuss potential friction points openly, and find compatible replacement flatmates when living plans change.

---

## Target Audience & Business Model

- **Target Audience:** Adult students (18+) and early-to-mid-career professionals in urban hubs looking for compatible flatmates, a vacant room in an existing shared flat, or a replacement flatmate.
- **Proposed Future Business Model (Unmonetized Prototype):**
  - **Freemium Matching:** Core onboarding, compatibility scoring, mutual likes, and messaging remain free for verified adult members.
  - **Optional Premium Discovery:** Boosted visibility, advanced multi-city filters, or expanded compatibility insights.
  - **Authorized Partner Referrals:** Opt-in referrals to verified co-living operators, furniture/appliance rentals, or rental-agreement providers. *(Monetization and payments are not implemented in this academic prototype.)*

---

## Startup Inspiration & Funding Reference

- **Existing Startup Inspiration:** **HooLiv (India)**
  - On **7 August 2026**, HooLiv announced a **₹24 crore pre-Series A** funding round led by **Negen Capital** (within the 17 June – 17 December 2026 assignment window).
  - HooLiv addresses student housing through purpose-built managed accommodation, including maintenance, security, and community amenities for students at universities and coaching hubs.
  - **How Roomistry differs:** Rather than operating managed physical inventory like HooLiv, Roomistry is an independent, people-first flatmate-matching marketplace designed for adult students and professionals who want to choose compatible roommates first and then select housing together or fill an existing vacancy.
- **Verified References:**
  - Funding announcement (7 August 2026): [HooLiv secures ₹24 crore pre-Series A funding to expand student co-living across India](https://hooliv.com/in-the-media/hooliv-secures-%E2%82%B924-crore-pre-series-a-funding-to-expand-student-co-living-across-india/)
  - Product & target audience coverage: [Student co-living platform HooLiv raises Rs 24 crore in funding led by Negen Capital](https://hooliv.com/in-the-media/student-co-living-platform-hooliv-raises-rs-24-crore-in-funding-led-by-negen-capital/)

---

## Related Open-Source Technology & Licenses

- **[WebRTC Official JavaScript Samples](https://github.com/webrtc/samples)** — **BSD-3-Clause License**. Referenced conceptually for browser media capture (`getUserMedia`) and `RTCPeerConnection` peer negotiation used in Roomistry's phone-number-free voice/video calling (`ui/rtc.js`). Roomistry's signaling and UI are implemented independently without wholesale code copying.
- **Core Open Technologies:** Standard Web Platform APIs (HTML5, CSS3, ES2022+ JavaScript, Web Crypto API, WebRTC), Node.js 22+, Google Firebase Authentication & Cloud Firestore REST APIs, TF-IDF & Cosine Similarity NLP, and SQLite (`node:sqlite` for local/D1 contract tests).

---

## Application Screenshots

| Discover & Compatibility Scoring (Desktop) | Private Messaging (Desktop) |
| :---: | :---: |
| ![Discover and Compatibility Scoring](docs/screenshots/discover-desktop.png) | ![Private Messaging](docs/screenshots/messages-desktop.png) |

| Profile & Lifestyle Preferences (Desktop) | Government ID Verification Card (Desktop) |
| :---: | :---: |
| ![Profile and Lifestyle Preferences](docs/screenshots/profile-desktop.png) | ![Government ID Verification Card](docs/screenshots/kyc-card-desktop.png) |

| 4-Step Edit Habits Wizard (Desktop) | Mobile Responsive View (390×844) |
| :---: | :---: |
| ![Edit Habits Wizard](docs/screenshots/edit-habits-wizard.png) | ![Discover Mobile View](docs/screenshots/discover-mobile.png) |

---

## Technology Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | Vanilla HTML5, CSS3 (responsive desktop + mobile layouts), ES2022+ JavaScript (`ui/index.html`, `ui/index.css`, `ui/index.js`, `ui/rtc.js`) |
| **Backend / API** | Node.js 22+ Web-Standard Fetch router adapted for **Vercel Serverless Functions** (`api/index.js`) and **Cloudflare Workers** (`worker/index.js`, `worker/firebase.js`, `worker/firebase-routes.js`) |
| **Authentication** | **Firebase Authentication** (Email/Password REST API, email verification gate, password reset, token refresh, `HttpOnly; Secure; SameSite=Lax` `__Host-` session cookies) |
| **Database** | **Cloud Firestore** (Server-only REST API with deny-by-default client rules `firestore.rules` and composite index `firestore.indexes.json`) — plus legacy/optional Cloudflare D1 SQLite migrations in `drizzle/` |
| **AI / NLP** | Custom client/shared explainable compatibility engine using weighted two-way habit matching + TF-IDF cosine similarity with semantic synonym normalization |
| **Real-Time Media** | WebRTC (`RTCPeerConnection`) with server-mediated SDP signaling and optional Cloudflare Realtime TURN relay integration |
| **KYC Readiness** | Verification-ready hosted adapter for Didit v3 (`DIDIT_ENABLE=false` by default; no real documents collected in prototype) |

---

## System Architecture

```text
Browser (ui/)
  ├── Static Assets served via Vercel CDN (public/)
  │     └── index.html, app.css, app.js, rtc.js, portraits
  └── Same-Origin API Calls (/api/*) with HttpOnly __Host- Cookies + Origin Check
        │
        ▼
Vercel Serverless Function (api/index.js -> worker/index.js + worker/firebase*.js)
  ├── Firebase Auth REST (identitytoolkit.googleapis.com / securetoken.googleapis.com)
  │     └── Validates ID token, emailVerified flag, project aud/iss/sub
  ├── Cloud Firestore REST (firestore.googleapis.com)
  │     ├── Authenticated via server-only Service Account RS256 JWT OAuth
  │     ├── Direct browser access blocked by deny-all firestore.rules
  │     └── Collections (roomistry_*): profiles, swipes, messages, household,
  │           reviews, vacancies, saved_homes, blocks, reports, calls,
  │           identity_verifications, turn_grants
  └── Optional Integrations (Disabled by Default)
        ├── Didit Hosted KYC (/v3/session, /api/webhooks/didit)
        └── Cloudflare Realtime TURN Ephemeral ICE Credentials (/api/call/ice)
```

**Security & Privacy Boundaries:**
- Service-account private keys, API tokens, and verification secrets live exclusively in server-side environment variables (never in `ui/` or GitHub).
- Session tokens are stored in `HttpOnly; Secure; SameSite=Lax` `__Host-` cookies, not `localStorage`.
- `publicProfile()` strips private fields (`dob`, `currentCity`, `discoverable`, `consent`) before returning profiles to other members.
- Mutual-like and block checks are enforced server-side on every message, call, household status, and review endpoint.

---

## AI Implementation & Compatibility Scoring

Roomistry's matching engine (`calc(a, b)` in `ui/index.js`) is an **explainable hybrid recommender** (deterministic weighted preference scoring + classical NLP), not an opaque LLM score:
1. **Location & Budget:** Evaluates city/locality match (weight 18) and monthly rent range overlap (weight 15). Non-matching cities or non-overlapping budgets flag a conflict.
2. **16 Reciprocal Lifestyle Dimensions:** Evaluates both `A`'s habit vs `B`'s stated preference and `B`'s habit vs `A`'s stated preference across sleep, cleanliness, diet, pets, social style, overnight guests, parties, smoking, alcohol, work routine, chores, conflict resolution, groceries, noise, rent punctuality, and bill splitting.
3. **Strict Dealbreaker Cap:** If either person marks a conflicting preference as non-negotiable (`strict`), the overall compatibility score is **capped at 49%** and the conflict is surfaced in the compatibility report.
4. **TF-IDF + Cosine Similarity (NLP Interests):** Tokenizes each member's biography and interests, removes stop words, maps related terms through a domain synonym dictionary (`semanticGroups`, e.g., *books/reading/literature*, *gym/fitness/hiking*, *cook/baking/kitchen*), computes TF-IDF vectors against the candidate corpus, and scores cosine similarity (weight 10).
5. **Explainability & Conversation Prompts:** Returns per-dimension progress meters, top shared strengths, and conversation starters derived from lower-scoring dimensions.

---

## Installation Instructions

Requires **Node.js 22+** and **bash**. No third-party `npm` runtime dependencies are required.

```sh
# 1. Clone the repository
git clone https://github.com/Molly-Arora02/Roomistry-.git
cd Roomistry-

# 2. Build the Cloudflare Worker bundle, Vercel static public/ output, and serverless handler
npm run build

# 3. Run all automated build, validation, API, onboarding, verification, Firebase contract, and Vercel adapter tests
npm test

# 4. Run the local preview server (http://localhost:3000)
npm run dev
```

---

## Environment-Variable Setup

Copy `.env.example` to `.env.local` for local testing, or configure these variables in **Vercel Project Settings -> Environment Variables** (never commit `.env` or service-account JSON files):

| Variable | Required for Production | Description |
| --- | --- | --- |
| `ROOMISTRY_BACKEND` | Yes | Set to `firebase` for Vercel + Firebase Auth + Firestore (`d1` and `firebase-d1` are for Cloudflare D1 deployments). |
| `FIREBASE_PROJECT_ID` | Yes | Firebase project ID (`roomistry-5b6d3`). |
| `FIREBASE_WEB_API_KEY` | Yes | Web app `apiKey` from Firebase Console -> Project settings -> Your apps. |
| `FIREBASE_CLIENT_EMAIL` | Yes | Dedicated least-privilege service account email (`@roomistry-5b6d3.iam.gserviceaccount.com` with `Cloud Datastore User`). |
| `FIREBASE_PRIVATE_KEY` | Yes | Private key PEM from the dedicated service-account JSON (kept server-side only). |
| `DIDIT_ENABLE` | No (default `false`) | Set to `true` only when a verified Didit KYC workflow & webhook secret are configured. |
| `DIDIT_MODE` | No | `sandbox` or `live`. Sandbox approvals never grant live verified badges. |
| `DIDIT_API_KEY` | No | Didit server API key. |
| `DIDIT_WEBHOOK_SECRET` | No | Didit v3 exact-body webhook signing secret. |
| `ROOMISTRY_VERIFICATION_SECRET` | No | >=32-char random HMAC secret for birth-date fingerprints. |
| `DIDIT_WORKFLOW_*` | No | Published Didit workflow IDs (`AADHAAR`, `PAN`, `PASSPORT`, `DRIVING`, `VOTER`, `OTHER`). |
| `ROOMISTRY_TURN_ENABLE` | No (default `false`) | Set to `true` to mint ephemeral Cloudflare TURN ICE credentials. |
| `TURN_KEY_ID` / `TURN_KEY_API_TOKEN` | No | Cloudflare Realtime TURN credentials (server-side only). |

See [FIREBASE_SETUP.md](FIREBASE_SETUP.md), [KYC_SETUP.md](KYC_SETUP.md), and [CALL_SETUP.md](CALL_SETUP.md) for detailed provider setup guides.

---

## Future Scope

- Production activation of hosted KYC verification (Didit live workflows after legal/compliance review) and phone verification.
- Managed TURN relay provisioning for reliable cross-network WebRTC audio/video calls.
- Pagination, geolocation radius search, and vector indexing for large-scale candidate discovery.
- Moderation queue and appeals tooling for user reports and bilateral reviews.
- Real-time push/email notifications for mutual matches, messages, and vacancy updates.

---

## Honest Limitations of the Prototype

- **Government ID Verification:** The Aadhaar, PAN, Passport, Driving Licence, Voter ID, and Other ID interface is verification-ready (`DIDIT_ENABLE=false` by default). In this prototype, demo checks are explicitly fictional simulations and **do not** verify real identity documents or issue genuine verified badges.
- **Voice & Video Calls (WebRTC):** Peer-to-peer signaling is implemented and tested, and a STUN fallback is configured, but without a paid/configured TURN relay, media connections across strict NATs or mobile carrier networks may fail. Calls are not guaranteed until verified across two real devices on separate networks.
- **Discovery Scale:** Firestore discovery currently evaluates up to 500 opted-in candidates per request and performs compatibility ranking in the client/session context.
- **Safety & Legal Disclaimers:** Compatibility scores are statistical estimates, not guarantees of safety or compatibility. Roomistry does not perform background checks, verify rental properties, or execute lease agreements.
- **Email Rate Limits:** Verification and password-reset emails rely on Firebase Authentication's built-in hosted email delivery and standard quota limits.

---

## License

Original project code. No third-party application code was copied.
