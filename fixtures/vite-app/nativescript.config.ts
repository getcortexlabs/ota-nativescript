import { NativeScriptConfig } from '@nativescript/core';

export default {
  id: 'com.getcortexlabs.otavite',
  appPath: 'src',
  appResourcesPath: 'App_Resources',
  bundler: 'vite',
  bundlerConfigPath: 'vite.config.ts',
  android: {
    v8Flags: '--expose_gc',
    markingMode: 'none',
    codeCache: true,
  },
} as NativeScriptConfig;
