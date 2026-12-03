import '@nativescript/core/globals';

const ctx = self as unknown as {
  onmessage: ((event: { data: { ping?: string } }) => void) | null;
  postMessage: (data: unknown) => void;
};

ctx.onmessage = (event) => {
  const variant = event.data?.ping ?? 'unknown';
  ctx.postMessage({
    marker: `vite-worker:${variant}`,
    variant,
    echo: event.data,
  });
};
