package com.getcortexlabs.ota;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import android.util.Log;

import androidx.core.content.pm.PackageInfoCompat;

import com.tns.AssetExtractor;
import com.tns.DefaultExtractPolicy;
import com.tns.ExtractPolicy;
import com.tns.FileExtractor;
import com.tns.LogcatLogger;
import com.tns.Logger;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

public final class OtaBootstrapper {
    private static final String TAG = "CortexOta";
    private static final String OTA_DIR_NAME = "ota";
    private static final String STATE_FILE_NAME = "state.json";
    private static final String EMBEDDED_DIR_NAME = "embedded";
    private static final String RELEASES_DIR_NAME = "releases";
    private static final String RUNTIME_CONTRACT_META_KEY = "com.getcortexlabs.ota.runtimeContract";

    private static final Object LOCK = new Object();
    private static File sOtaRoot = null;
    private static JSONObject sLoadedState = null;
    private static JSONObject sCurrentBootInfo = null;

    private OtaBootstrapper() {
    }

    public static String getOtaRootPath() {
        synchronized (LOCK) {
            return sOtaRoot != null ? sOtaRoot.getAbsolutePath() : "";
        }
    }

    public static String getBootInfoJson() {
        synchronized (LOCK) {
            return sCurrentBootInfo != null ? sCurrentBootInfo.toString() : "{}";
        }
    }

    public static boolean markReady() {
        synchronized (LOCK) {
            if (sLoadedState == null || sCurrentBootInfo == null || sOtaRoot == null) {
                return false;
            }

            try {
                String source = sCurrentBootInfo.optString("source", "embedded");
                String currentReleaseId = optNullableString(sCurrentBootInfo, "releaseId");
                JSONObject pending = sLoadedState.optJSONObject("pendingLaunch");

                if ("ota".equals(source) && currentReleaseId != null && pending != null) {
                    String pendingId = optNullableString(pending, "releaseId");
                    if (currentReleaseId.equals(pendingId)) {
                        sLoadedState.put("confirmedReleaseId", currentReleaseId);
                        if (currentReleaseId.equals(optNullableString(sLoadedState, "stagedReleaseId"))) {
                            sLoadedState.put("stagedReleaseId", JSONObject.NULL);
                        }
                        sLoadedState.put("pendingLaunch", JSONObject.NULL);

                        if (!persistState(sOtaRoot, sLoadedState)) {
                            return false;
                        }

                        sCurrentBootInfo.put("pendingConfirmation", false);
                        Log.i(TAG, "Confirmed release " + currentReleaseId + " as ready");
                        return true;
                    }
                }
                return true;
            } catch (JSONException e) {
                Log.e(TAG, "Failed to update state during markReady", e);
                return false;
            }
        }
    }

    static boolean prepareBoot(Context context) throws Exception {
        synchronized (LOCK) {
            File filesDir = context.getFilesDir().getCanonicalFile();
            File otaRoot = new File(filesDir, OTA_DIR_NAME);
            if (!otaRoot.exists() && !otaRoot.mkdirs()) {
                throw new IOException("Unable to create OTA root directory: " + otaRoot);
            }
            sOtaRoot = otaRoot;

            File embeddedRoot = new File(otaRoot, EMBEDDED_DIR_NAME);
            File embeddedAppDir = new File(embeddedRoot, "app");

            ensureApkAssetsExtracted(context, filesDir, embeddedRoot, embeddedAppDir);

            JSONObject binary = readBinaryIdentity(context);
            boolean[] stateChanged = new boolean[] { false };
            JSONObject state = loadOrInitState(otaRoot, binary, stateChanged);

            JSONArray failedIds = state.optJSONArray("failedReleaseIds");
            if (failedIds == null) {
                failedIds = new JSONArray();
                state.put("failedReleaseIds", failedIds);
                stateChanged[0] = true;
            }
            int maxAttempts = Math.max(1, state.optInt("maxLaunchAttempts", 1));

            String selectedSource = "embedded";
            String selectedReleaseId = null;
            File selectedAppDir = embeddedAppDir;
            boolean pendingConfirmation = false;
            int launchAttempts = 0;

            JSONObject pending = state.optJSONObject("pendingLaunch");
            if (pending != null) {
                String pendingId = optNullableString(pending, "releaseId");
                int attempts = pending.optInt("attempts", maxAttempts);
                boolean pendingValid = pendingId != null && isValidReleaseOnDisk(otaRoot, pendingId);

                if (!pendingValid || attempts >= maxAttempts) {
                    if (pendingId != null && !containsString(failedIds, pendingId)) {
                        failedIds.put(pendingId);
                    }
                    if (pendingId != null && pendingId.equals(optNullableString(state, "stagedReleaseId"))) {
                        state.put("stagedReleaseId", JSONObject.NULL);
                    }
                    state.put("pendingLaunch", JSONObject.NULL);

                    String confirmedId = optNullableString(state, "confirmedReleaseId");
                    if (confirmedId != null && isValidReleaseOnDisk(otaRoot, confirmedId)) {
                        selectedSource = "ota";
                        selectedReleaseId = confirmedId;
                        selectedAppDir = releaseAppDir(otaRoot, confirmedId);
                    } else {
                        state.put("confirmedReleaseId", JSONObject.NULL);
                        selectedSource = "embedded";
                        selectedReleaseId = null;
                        selectedAppDir = embeddedAppDir;
                    }

                    if (pendingId != null) {
                        JSONObject recovery = new JSONObject();
                        recovery.put("failedReleaseId", pendingId);
                        recovery.put("recoveredTo", selectedSource);
                        recovery.put("recoveredReleaseId", selectedReleaseId != null ? selectedReleaseId : JSONObject.NULL);
                        recovery.put("attempts", Math.max(1, attempts));
                        recovery.put("recoveredAt", isoNowUtc());
                        state.put("lastRecovery", recovery);
                    }
                    stateChanged[0] = true;
                    Log.w(TAG, "Recovered from unconfirmed release " + pendingId
                            + " (attempts=" + attempts + ") -> " + selectedSource
                            + " (" + (selectedReleaseId != null ? selectedReleaseId : "embedded") + ")");
                } else {
                    int nextAttempt = attempts + 1;
                    pending.put("attempts", nextAttempt);
                    pending.put("startedAt", isoNowUtc());
                    state.put("pendingLaunch", pending);
                    stateChanged[0] = true;

                    selectedSource = "ota";
                    selectedReleaseId = pendingId;
                    selectedAppDir = releaseAppDir(otaRoot, pendingId);
                    pendingConfirmation = true;
                    launchAttempts = nextAttempt;
                    Log.i(TAG, "Retrying pending candidate " + pendingId
                            + " (attempt " + nextAttempt + "/" + maxAttempts + ")");
                }
            } else {
                String stagedId = optNullableString(state, "stagedReleaseId");
                String confirmedId = optNullableString(state, "confirmedReleaseId");

                if (stagedId != null && !containsString(failedIds, stagedId) && isValidReleaseOnDisk(otaRoot, stagedId)) {
                    JSONObject newPending = new JSONObject();
                    newPending.put("releaseId", stagedId);
                    newPending.put("attempts", 1);
                    newPending.put("startedAt", isoNowUtc());
                    state.put("pendingLaunch", newPending);
                    stateChanged[0] = true;

                    selectedSource = "ota";
                    selectedReleaseId = stagedId;
                    selectedAppDir = releaseAppDir(otaRoot, stagedId);
                    pendingConfirmation = true;
                    launchAttempts = 1;
                    Log.i(TAG, "Launching staged candidate " + stagedId + " (attempt 1/" + maxAttempts + ")");
                } else {
                    if (stagedId != null) {
                        state.put("stagedReleaseId", JSONObject.NULL);
                        stateChanged[0] = true;
                    }

                    if (confirmedId != null && isValidReleaseOnDisk(otaRoot, confirmedId)) {
                        selectedSource = "ota";
                        selectedReleaseId = confirmedId;
                        selectedAppDir = releaseAppDir(otaRoot, confirmedId);
                        Log.i(TAG, "Launching confirmed release " + confirmedId);
                    } else {
                        if (confirmedId != null) {
                            state.put("confirmedReleaseId", JSONObject.NULL);
                            stateChanged[0] = true;
                        }
                        selectedSource = "embedded";
                        selectedReleaseId = null;
                        selectedAppDir = embeddedAppDir;
                        Log.i(TAG, "Launching embedded bundle");
                    }
                }
            }

            if (stateChanged[0]) {
                persistState(otaRoot, state);
            }

            // Atomically point files/app symlink at the chosen immutable app directory.
            switchActiveAppSymlink(filesDir, selectedAppDir);

            sLoadedState = state;
            JSONObject bootInfo = new JSONObject();
            bootInfo.put("source", selectedSource);
            bootInfo.put("releaseId", selectedReleaseId != null ? selectedReleaseId : JSONObject.NULL);
            bootInfo.put("bundlePath", selectedAppDir.getCanonicalPath());
            bootInfo.put("binaryVersion", binary.getString("binaryVersion"));
            bootInfo.put("targetBuild", binary.getString("targetBuild"));
            bootInfo.put("runtimeContract", binary.getString("runtimeContract"));
            bootInfo.put("pendingConfirmation", pendingConfirmation);
            bootInfo.put("launchAttempts", launchAttempts);
            Object lastRecovery = state.opt("lastRecovery");
            bootInfo.put("lastRecovery", lastRecovery != null ? lastRecovery : JSONObject.NULL);
            sCurrentBootInfo = bootInfo;

            return true;
        }
    }

    private static void ensureApkAssetsExtracted(
            Context context,
            File filesDir,
            File embeddedRoot,
            File embeddedAppDir
    ) throws IOException {
        Logger logger = new LogcatLogger(context);
        DefaultExtractPolicy defaultPolicy = new DefaultExtractPolicy(logger);
        boolean thumbChanged = defaultPolicy.shouldExtract(context);

        boolean internalMissing = !new File(filesDir, "internal").exists();
        boolean metadataMissing = !new File(filesDir, "metadata").exists();
        boolean embeddedMissing = !new File(embeddedAppDir, "package.json").exists();

        if (!thumbChanged && !internalMissing && !metadataMissing && !embeddedMissing) {
            return;
        }

        if (!embeddedRoot.exists() && !embeddedRoot.mkdirs()) {
            throw new IOException("Unable to create embedded root directory: " + embeddedRoot);
        }

        ExtractPolicy forcePolicy = new ExtractPolicy() {
            @Override
            public boolean shouldExtract(Context ctx) {
                return true;
            }

            @Override
            public boolean forceOverwrite() {
                return true;
            }

            @Override
            public FileExtractor extractor() {
                return null;
            }
        };

        AssetExtractor extractor = new AssetExtractor(null, logger);
        String filesSep = filesDir.getPath() + File.separator;
        String embeddedSep = embeddedRoot.getPath() + File.separator;

        if (thumbChanged || internalMissing) {
            extractor.extractAssets(context, "internal", filesSep, forcePolicy, true);
        }
        if (thumbChanged || metadataMissing) {
            extractor.extractAssets(context, "metadata", filesSep, forcePolicy, false);
        }
        if (thumbChanged || embeddedMissing) {
            extractor.extractAssets(context, "app", embeddedSep, forcePolicy, true);
        }

        defaultPolicy.setAssetsThumb(context);
        Log.i(TAG, "Extracted APK assets (thumbChanged=" + thumbChanged
                + ", embeddedDir=" + embeddedAppDir.getAbsolutePath() + ")");
    }

    private static void switchActiveAppSymlink(File filesDir, File targetAppDir)
            throws IOException, ErrnoException {
        File appLink = new File(filesDir, "app");
        String targetCanonical = targetAppDir.getCanonicalPath();

        // If files/app already exists as a real directory (for example, upgrading from an app
        // installed before OTA was added), remove it before installing the atomic symlink.
        try {
            StructStat stat = Os.lstat(appLink.getPath());
            if (!OsConstants.S_ISLNK(stat.st_mode)) {
                File legacyDir = new File(filesDir, ".app.legacy." + System.currentTimeMillis());
                if (!appLink.renameTo(legacyDir)) {
                    deleteRecursively(appLink);
                } else {
                    deleteRecursively(legacyDir);
                }
            } else {
                String existingTarget = Os.readlink(appLink.getPath());
                if (targetCanonical.equals(existingTarget)) {
                    return;
                }
            }
        } catch (ErrnoException e) {
            if (e.errno != OsConstants.ENOENT) {
                throw e;
            }
        }

        File tmpLink = new File(filesDir, ".app.ota.tmp." + System.nanoTime());
        if (tmpLink.exists()) {
            tmpLink.delete();
        }
        Os.symlink(targetCanonical, tmpLink.getPath());
        Os.rename(tmpLink.getPath(), appLink.getPath());
    }

    private static JSONObject readBinaryIdentity(Context context) throws JSONException {
        String binaryVersion = "0.0.0";
        String targetBuild = "0";
        String runtimeContract = "unconfigured";

        try {
            PackageManager pm = context.getPackageManager();
            PackageInfo pkgInfo = pm.getPackageInfo(context.getPackageName(), 0);
            if (pkgInfo.versionName != null && !pkgInfo.versionName.isEmpty()) {
                binaryVersion = pkgInfo.versionName;
            }
            targetBuild = String.valueOf(PackageInfoCompat.getLongVersionCode(pkgInfo));

            ApplicationInfo appInfo = pm.getApplicationInfo(
                    context.getPackageName(), PackageManager.GET_META_DATA);
            Bundle meta = appInfo.metaData;
            if (meta != null) {
                String val = meta.getString(RUNTIME_CONTRACT_META_KEY);
                if (val != null && !val.isEmpty()) {
                    runtimeContract = val;
                }
            }
        } catch (PackageManager.NameNotFoundException e) {
            Log.w(TAG, "Unable to read package info", e);
        }

        JSONObject binary = new JSONObject();
        binary.put("binaryVersion", binaryVersion);
        binary.put("targetBuild", targetBuild);
        binary.put("runtimeContract", runtimeContract);
        return binary;
    }

    private static JSONObject defaultState(JSONObject binary) throws JSONException {
        JSONObject state = new JSONObject();
        state.put("schemaVersion", 1);
        state.put("binary", new JSONObject(binary.toString()));
        state.put("confirmedReleaseId", JSONObject.NULL);
        state.put("stagedReleaseId", JSONObject.NULL);
        state.put("pendingLaunch", JSONObject.NULL);
        state.put("maxLaunchAttempts", 1);
        state.put("lastDirectiveSeq", 0);
        state.put("failedReleaseIds", new JSONArray());
        state.put("lastRecovery", JSONObject.NULL);
        return state;
    }

    private static JSONObject loadOrInitState(
            File otaRoot,
            JSONObject binary,
            boolean[] didChange
    ) throws JSONException {
        File stateFile = new File(otaRoot, STATE_FILE_NAME);
        if (!stateFile.exists()) {
            didChange[0] = true;
            return defaultState(binary);
        }

        try {
            String raw = readTextFile(stateFile);
            JSONObject state = new JSONObject(raw);
            if (state.optInt("schemaVersion", -1) != 1) {
                didChange[0] = true;
                return defaultState(binary);
            }

            JSONObject storedBinary = state.optJSONObject("binary");
            String storedBuild = storedBinary != null ? storedBinary.optString("targetBuild", "") : "";
            String storedContract = storedBinary != null ? storedBinary.optString("runtimeContract", "") : "";

            if (!storedBuild.equals(binary.getString("targetBuild"))
                    || !storedContract.equals(binary.getString("runtimeContract"))) {
                Log.i(TAG, "Store binary identity changed (" + storedBuild + "/" + storedContract
                        + " -> " + binary.getString("targetBuild") + "/" + binary.getString("runtimeContract")
                        + "); resetting OTA baseline");
                didChange[0] = true;
                return defaultState(binary);
            }

            return state;
        } catch (Exception e) {
            Log.w(TAG, "Corrupt state.json; resetting to embedded baseline", e);
            didChange[0] = true;
            return defaultState(binary);
        }
    }

    private static boolean persistState(File otaRoot, JSONObject state) {
        File stateFile = new File(otaRoot, STATE_FILE_NAME);
        File tmpFile = new File(otaRoot, STATE_FILE_NAME + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmpFile, false)) {
            fos.write(state.toString().getBytes(StandardCharsets.UTF_8));
            fos.flush();
            fos.getFD().sync();
        } catch (IOException e) {
            Log.e(TAG, "Failed to write temp state.json", e);
            return false;
        }

        if (!tmpFile.renameTo(stateFile)) {
            try {
                Os.rename(tmpFile.getPath(), stateFile.getPath());
            } catch (ErrnoException e) {
                Log.e(TAG, "Failed to atomically rename state.json.tmp", e);
                return false;
            }
        }
        return true;
    }

    private static File releaseAppDir(File otaRoot, String releaseId) {
        return new File(new File(new File(otaRoot, RELEASES_DIR_NAME), releaseId), "app");
    }

    private static boolean isSafeReleaseId(String value) {
        if (value == null || value.isEmpty() || value.length() > 128 || value.charAt(0) == '.') {
            return false;
        }
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            boolean ok = (c >= 'A' && c <= 'Z')
                    || (c >= 'a' && c <= 'z')
                    || (c >= '0' && c <= '9')
                    || c == '.' || c == '_' || c == '-';
            if (!ok) {
                return false;
            }
        }
        return true;
    }

    private static boolean isValidReleaseOnDisk(File otaRoot, String releaseId) {
        if (!isSafeReleaseId(releaseId)) {
            return false;
        }
        File appDir = releaseAppDir(otaRoot, releaseId);
        File pkgFile = new File(appDir, "package.json");
        if (!appDir.isDirectory() || !pkgFile.isFile()) {
            return false;
        }
        try {
            JSONObject pkg = new JSONObject(readTextFile(pkgFile));
            String mainRel = pkg.optString("main", "");
            if (mainRel.isEmpty() || mainRel.startsWith("/") || mainRel.contains("..") || mainRel.contains("\\")) {
                return false;
            }
            return new File(appDir, mainRel).isFile()
                    || new File(appDir, mainRel + ".mjs").isFile()
                    || new File(appDir, mainRel + ".js").isFile();
        } catch (Exception e) {
            return false;
        }
    }

    private static String optNullableString(JSONObject obj, String key) {
        if (obj == null || obj.isNull(key)) {
            return null;
        }
        String value = obj.optString(key, "");
        return value.isEmpty() ? null : value;
    }

    private static boolean containsString(JSONArray array, String target) {
        for (int i = 0; i < array.length(); i++) {
            if (target.equals(array.optString(i, null))) {
                return true;
            }
        }
        return false;
    }

    private static String readTextFile(File file) throws IOException {
        try (FileInputStream fis = new FileInputStream(file);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = fis.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }

    private static void deleteRecursively(File file) {
        if (file == null || !file.exists()) {
            return;
        }
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }
        file.delete();
    }

    private static String isoNowUtc() {
        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        return fmt.format(new Date());
    }
}
