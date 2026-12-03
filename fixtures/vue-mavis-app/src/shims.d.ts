declare const __OTA_APP_VARIANT__: 'embedded' | 'ota-v2' | 'ota-crash';

declare module '*.vue' {
  import type { DefineComponent } from 'nativescript-vue';
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;
  export default component;
}
