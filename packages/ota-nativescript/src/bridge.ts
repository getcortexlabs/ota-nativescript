import type { BootSource, RecoveryInfo } from '@getcortexlabs/ota-protocol';

export interface NativeBootInfo {
  source: BootSource;
  releaseId: string | null;
  bundlePath: string;
  binaryVersion: string;
  targetBuild: string;
  runtimeContract: string;
  pendingConfirmation: boolean;
  launchAttempts: number;
  lastRecovery: RecoveryInfo | null;
}

declare const globalThis: {
  CortexOtaBootstrapper?: {
    getBootInfoJson(): string;
    markReady(): boolean;
  };
  com?: {
    getcortexlabs?: {
      ota?: {
        OtaBootstrapper?: {
          getBootInfoJson(): string;
          markReady(): boolean;
        };
      };
    };
  };
};

function getNativeBridge(): { getBootInfoJson(): string; markReady(): boolean } | undefined {
  if (typeof globalThis.CortexOtaBootstrapper?.getBootInfoJson === 'function') {
    return globalThis.CortexOtaBootstrapper;
  }
  const androidBridge = globalThis.com?.getcortexlabs?.ota?.OtaBootstrapper;
  if (typeof androidBridge?.getBootInfoJson === 'function') {
    return androidBridge;
  }
  return undefined;
}

export function getBootInfo(): NativeBootInfo | null {
  const bridge = getNativeBridge();
  if (!bridge) {
    return null;
  }
  const raw = bridge.getBootInfoJson();
  return JSON.parse(raw) as NativeBootInfo;
}

export function markReady(): boolean {
  const bridge = getNativeBridge();
  if (!bridge) {
    return false;
  }
  return Boolean(bridge.markReady());
}
