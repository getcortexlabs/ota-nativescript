import { defineConfig, mergeConfig, type UserConfig } from 'vite';
import { vueConfig } from '@nativescript/vite/vue';

export default defineConfig(({ mode }): UserConfig => {
  const variant = process.env.OTA_APP_VARIANT ?? 'embedded';
  const defines = {
    __OTA_APP_VARIANT__: JSON.stringify(variant),
  };

  return mergeConfig(vueConfig({ mode }), {
    define: defines,
    worker: {
      rollupOptions: {},
    },
  });
});
