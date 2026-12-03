import { NativeScriptConfig } from '@nativescript/core';

export default {
  id: 'com.getcortexlabs.otavuemavis',
  appPath: 'src',
  appResourcesPath: 'App_Resources',
  android: {
    v8Flags: '--expose_gc',
    markingMode: 'none',
    codeCache: false,
  },
} as NativeScriptConfig;
