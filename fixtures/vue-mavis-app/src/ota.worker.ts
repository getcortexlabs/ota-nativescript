import '@nativescript/core/globals';

declare const __OTA_APP_VARIANT__: string;

const ctx = self as unknown as {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage: (data: unknown) => void;
};

ctx.onmessage = (event) => {
  ctx.postMessage({
    marker: `worker:${__OTA_APP_VARIANT__}`,
    variant: __OTA_APP_VARIANT__,
    echo: event.data,
  });
};
