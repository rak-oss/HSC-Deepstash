// Fail closed. Activate only after the private-access, Firebase AI Logic,
// App Check and free-tier operator checks in AI-TUTOR-SETUP.md have passed.
// Do not commit API keys, authentication tokens or personal identifiers.
export const tutorConfig = Object.freeze({
  enabled:false,
  origin:'https://hsc-deepstash.emonfatineshrak.workers.dev',
  ownerUid:'',
  appCheckSiteKey:'',
  model:'gemini-3.8-flash'
});
