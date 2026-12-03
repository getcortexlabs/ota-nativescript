import { onMounted, onUnmounted, ref } from 'vue';
import { createWebRuntime, type WebRuntime } from '@rafaelaugusto/jolt/web';

/**
 * Mounts an isolated Jolt Web runtime for each VitePress island.
 * Safe during VitePress SSR — browser APIs only run inside onMounted.
 * Respects OS prefers-reduced-motion automatically via reducedMotion: 'user'.
 */
export function useMotion(setup: (runtime: WebRuntime) => void | (() => void)) {
  const ready = ref(false);
  let runtime: WebRuntime | undefined;
  let cleanup: (() => void) | void;

  onMounted(() => {
    try {
      runtime = createWebRuntime(document, {
        reducedMotion: 'user',
      });
      cleanup = setup(runtime);
      ready.value = true;
    } catch (error) {
      runtime?.dispose();
      runtime = undefined;
      console.error('[ota-nativescript docs] Jolt motion setup failed:', error);
    }
  });

  onUnmounted(() => {
    cleanup?.();
    runtime?.dispose();
    runtime = undefined;
  });

  return {
    ready,
    getRuntime: () => runtime,
  };
}
