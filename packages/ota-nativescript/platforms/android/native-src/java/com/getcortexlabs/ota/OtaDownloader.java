package com.getcortexlabs.ota;

import android.os.Handler;
import android.os.Looper;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public final class OtaDownloader {
    public interface DownloadCallback {
        void onComplete(String errorJson);
    }

    private static final ExecutorService EXECUTOR = Executors.newCachedThreadPool();
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final ConcurrentHashMap<String, AtomicBoolean> CANCEL_FLAGS = new ConcurrentHashMap<>();

    private OtaDownloader() {
    }

    public static String startDownload(
            final String urlString,
            final String destinationPath,
            final int timeoutMs,
            final long maxBytes,
            final DownloadCallback callback
    ) {
        final String taskId = UUID.randomUUID().toString();
        final AtomicBoolean cancelled = new AtomicBoolean(false);
        CANCEL_FLAGS.put(taskId, cancelled);

        EXECUTOR.execute(() -> {
            HttpURLConnection conn = null;
            File dstFile = new File(destinationPath);
            boolean succeeded = false;
            String errorJson = "";

            try {
                File parent = dstFile.getParentFile();
                if (parent != null && !parent.exists() && !parent.mkdirs()) {
                    throw new IOException("Unable to create parent directory");
                }

                URL url = new URL(urlString);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setInstanceFollowRedirects(true);
                conn.setUseCaches(false);
                int effectiveTimeout = Math.max(1000, timeoutMs);
                conn.setConnectTimeout(effectiveTimeout);
                conn.setReadTimeout(effectiveTimeout);

                int status = conn.getResponseCode();
                if (status < 200 || status >= 300) {
                    errorJson = "{\"code\":\"DOWNLOAD_FAILED\",\"message\":\"HTTP " + status + "\"}";
                } else {
                    long contentLength = conn.getContentLengthLong();
                    if (maxBytes > 0 && contentLength > maxBytes) {
                        errorJson = "{\"code\":\"SIZE_MISMATCH\",\"message\":\"Content-Length exceeds maxBytes\"}";
                    } else {
                        try (InputStream in = conn.getInputStream();
                             FileOutputStream out = new FileOutputStream(dstFile, false)) {
                            byte[] buf = new byte[32768];
                            long total = 0;
                            int n;
                            while ((n = in.read(buf)) != -1) {
                                if (cancelled.get()) {
                                    errorJson = "{\"code\":\"DOWNLOAD_ABORTED\",\"message\":\"Download cancelled\"}";
                                    break;
                                }
                                total += n;
                                if (maxBytes > 0 && total > maxBytes) {
                                    errorJson = "{\"code\":\"SIZE_MISMATCH\",\"message\":\"Downloaded file exceeds maxBytes\"}";
                                    break;
                                }
                                out.write(buf, 0, n);
                            }
                            if (errorJson.isEmpty()) {
                                out.flush();
                                out.getFD().sync();
                                succeeded = true;
                            }
                        }
                    }
                }
            } catch (Exception e) {
                String code = cancelled.get() ? "DOWNLOAD_ABORTED" : "DOWNLOAD_FAILED";
                String msg = e.getMessage() != null ? e.getMessage().replace("\"", "'") : e.getClass().getSimpleName();
                errorJson = "{\"code\":\"" + code + "\",\"message\":\"" + msg + "\"}";
            } finally {
                CANCEL_FLAGS.remove(taskId);
                if (conn != null) {
                    conn.disconnect();
                }
                if (!succeeded && dstFile.exists()) {
                    dstFile.delete();
                }
            }

            final String finalResult = errorJson;
            MAIN_HANDLER.post(() -> {
                if (callback != null) {
                    callback.onComplete(finalResult);
                }
            });
        });

        return taskId;
    }

    public static void cancelDownload(String taskId) {
        if (taskId == null) {
            return;
        }
        AtomicBoolean flag = CANCEL_FLAGS.get(taskId);
        if (flag != null) {
            flag.set(true);
        }
    }
}
