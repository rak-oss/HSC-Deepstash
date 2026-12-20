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

## Diagnosing login and AI failures (fix/login-ai-staging)
- Login page now shows the Firebase error code (for example `auth/unauthorized-domain`). That code means the Worker hostname is missing from Firebase Authentication → Settings → Authorized domains.
- `POST /sutro/session` returns 403 only when the signed-in account is not the owner. If Google's account lookup fails for a configuration reason, it returns 502 with an `X-Sutro-Reason` header (for example `lookup-403-API_KEY_HTTP_REFERRER_BLOCKED`), and the Worker logs `sutro-session-refused <reason>`. Tokens are never logged.
- AI Tutor uses `thinkingLevel: LOW` and `maxOutputTokens: 4096`. Gemini 3.x thinking tokens share the output limit, so the old 1536 cap could return an empty answer. Errors show a short code such as `AI/fetch-error`.
