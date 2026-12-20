import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {tutorConfig} from './ai-tutor-config.js';
import {activationReady} from './tutor-core.js';
export const app=initializeApp({
  apiKey:'AIzaSyDNVzJRImiJOyHxbojd9ZvOOCMPVCd13FA',
  authDomain:'hsc-deepstash.firebaseapp.com',
  projectId:'hsc-deepstash',
  storageBucket:'hsc-deepstash.firebasestorage.app',
  messagingSenderId:'1066762144279',
  appId:'1:1066762144279:web:0c12b0ccb3a3da06e8ea52'
});
// App Check must be initialized before auth/Firestore/AI modules access the app.
// Disabled staging configuration never loads reCAPTCHA.
export let appCheck=null;
if(activationReady(tutorConfig,location.origin)){
  try{
    const {initializeAppCheck,ReCaptchaEnterpriseProvider}=await import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app-check.js');
    appCheck=initializeAppCheck(app,{
      provider:new ReCaptchaEnterpriseProvider(tutorConfig.appCheckSiteKey),
      isTokenAutoRefreshEnabled:true
    });
  }catch{
    // Existing local study and sync must still work if AI setup fails.
  }
}
