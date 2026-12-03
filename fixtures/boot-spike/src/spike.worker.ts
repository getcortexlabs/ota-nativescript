import '@nativescript/core/globals';

declare const __OTA_SPIKE_VARIANT__: string;

const ctx = self as unknown as {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage: (data: unknown) => void;
};

ctx.onmessage = (event) => {
  ctx.postMessage({
    marker: `worker:${__OTA_SPIKE_VARIANT__}`,
    echo: event.data,
  });
};
