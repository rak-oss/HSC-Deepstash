# Private AI Tutor staging
This branch prepares the AI Tutor but intentionally does NOT activate API calls. No study card, formula, user progress, Firestore rule, or existing production deployment is changed by staging.

Before deployment:
1. Put the entire AI client behind verified adult-only private access (use a single authorized account; a hidden button alone is insufficient). Preserve the existing URL/origin to retain study data. Do not expose the AI client via public preview routes.
2. In Firebase, enable AI Logic on Spark with Gemini Developer API, accept applicable terms, register the web app with App Check using reCAPTCHA Enterprise and enforce App Check **for AI Logic only**. Verify quota and selected model availability. Do not add a Cloud Billing account.
3. Set the allowed owner's verified UID and public App Check site key in deployment-specific configuration, outside the public repo; set enabled=true only once those requirements are verified. The UID check in the UI is defense in depth, not server-side access control.
4. Run a signed-in live test and an unauthorized-access test. Check that the existing local and cloud study functions still work; verify no study data, PDF, custom card, or account identifier is included in AI prompts.
5. If API quota/authentication is unavailable, show a clear error; do not switch to paid service or a different model without approval.
6. Release only after tests pass. The prior Worker deployment and Git commit are rollback points.

The assistant generates a short explanation or example from the selected built-in card text and page number. The source formula and page data are not rewritten; generated content is displayed as untrusted text.
