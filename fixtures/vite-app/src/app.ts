import { createApp } from 'nativescript-vue';
import './app.css';
import { logProof, writeProofFile } from './log';
import App from './App.vue';

logProof('APP_START', { variant: __OTA_APP_VARIANT__ });

if (__OTA_APP_VARIANT__ === 'ota-crash') {
  logProof('CRASH_VARIANT_THROWING_BEFORE_MARK_READY');
  writeProofFile('ota-vite-crash.txt', 'CRASH_VARIANT_THROWING_BEFORE_MARK_READY');
  throw new Error('[OTA-VITE] Intentional top-level startup crash before markReady()');
}

const app = createApp(App);
app.config.errorHandler = (err) => {
  const payload = { message: err instanceof Error ? err.message : String(err) };
  logProof('VUE_ERROR', payload);
  writeProofFile('ota-vite-error.json', payload);
};
app.start();
