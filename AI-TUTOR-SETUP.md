# Private AI Tutor
The public repository contains the disabled default client configuration. In production the Cloudflare Worker authenticates the owner with Firebase Authentication, serves all protected assets only after checking its short-lived signed HttpOnly session, and generates the active tutor config only for authorized requests. Public root and 1-minute routes do not serve AI code.

Deployment prerequisites:
- Firebase AI Logic and Gemini Developer API are enabled on Spark. Register the web app with App Check (score-based reCAPTCHA Enterprise / Fraud Defense) and enforce App Check for AI Logic only. Do not enable paid billing or enforce other Firebase services without testing.
- Upload `private-worker.mjs` as the Worker module; the static assets binding is `ASSETS`; `run_worker_first: true` is mandatory. Use the original production hostname only, and disable preview URLs. Keep existing study asset paths and local-storage keys.
- Bind deployment-specific `OWNER_UID` and `APP_CHECK_SITE_KEY` as environment values and a high-entropy `SESSION_KEY` as a secret_text binding. Do not commit owner credentials or personal identifiers. The configured user must be the verified adult owner and the app must not be shared with minors.
- AI config and scripts are never intentionally cached by the new service worker. On a previously signed-in owner's device, the offline study page remains available without access to the AI service. Online authorization errors never trigger offline fallback.
- The login and session routes use Firebase's account lookup REST endpoint to validate the owner. Signed session cookies expire after one hour; they are renewed on sign-in or during usage. The existing Cloud Sync account and progress storage remain separate.
- Test unauthorized requests, owner login, an actual Gemini response, original card data and cloud progress before considering this verified. Prior Worker version and Git release are rollback points.

AI explanations are untrusted text; a selected built-in card and source page are sent, not the PDF, progress, identity, or custom cards. No formula is rewritten.

## Diagnosing login and AI failures (live-sync-staging)
- **Required Worker setting:** compatibility flag `fetch_redirect_error`. The Worker's compatibility date is 2025-05-01, and before 2026-12-22 `fetch(..., {redirect:'error'})` throws a TypeError without sending the request. Without the flag every login fails with `503 · verify-network`. It was enabled on 2026-12-20 (version 4e869905). Keep it on any redeploy, or move the compatibility date to 2026-12-22 or later.
- The live Worker verifies the Firebase ID token itself (RS256 signature with Google's public keys, issuer, audience, expiry, owner UID, verified email, Google provider). No token is sent to another service. If Google rotates its keys, an unknown key id triggers one refresh.
- `POST /sutro/session` returns 403 only when the token is not the owner's valid Google token. Server-side faults return 503 with an `X-Sutro-Error` code (for example `key-status-500`, `verify-network`, `configuration`). The login page shows that code.
- The login page shows Firebase auth error codes. `auth/unauthorized-domain` means the Worker hostname is missing from Firebase Authentication → Settings → Authorized domains.
- `STUDY_FALLBACK=on` serves `/basic/index.html` to signed-out visitors of `/sutro/`. Those `/basic/` files are only in the deployed Worker assets, not in Git. Recover them before any new asset upload, or the fallback page is lost.
- AI Tutor uses `thinkingLevel: LOW` and `maxOutputTokens: 4096`. Gemini 3.x thinking tokens share the output limit, so the old 1536 cap could return an empty answer. Errors show a short code such as `AI/fetch-error`.

## Session recovery and logout (staging, 21 Dec 2026)
- `sutro/session-recovery.js` (public): one shared, single-flight manager. Basic page: if Firebase is signed in but the Worker cookie expired, it mints a new session, confirms it with `GET /sutro/session-status`, then opens `/sutro/` (at most one automatic redirect per 2 minutes). Failures show a status bar with the code and a retry button; study stays usable.
- Worker: session cookie never outlives the Firebase ID token (`min(1h, token.exp)`); expired token gives 401 (client refreshes once); `POST /sutro/logout` clears the session and sets `__Host-sutro-out` (1 h) so pre-logout tokens and sessions are refused in that browser.
- Logout order: stop recovery → wait for any in-flight mint → server logout → Firebase signOut → tell other tabs (BroadcastChannel). If server logout fails, Firebase stays signed in and an error is shown.
- Residual risk (accepted unless owner decides otherwise): sessions are stateless. A cookie copied off the device stays valid until it expires (max 1 h, never past the token). A mint request sent before logout but processed after it can still set a cookie in a rare cross-tab race.
- Deploy with `npx wrangler deploy` (reads `wrangler.jsonc`: compatibility date, `fetch_redirect_error`, `keep_vars`, assets from `dist/` built by `scripts/build-assets.mjs`).
- Safe rollback: `4e869905` (has the flag). `4e998578` and `49aa5588` lack the flag, so login fails on them.
