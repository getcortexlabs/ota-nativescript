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
import java.io.InputStream;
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
    private static final String STAGING_DIR_NAME = "staging";
    private static final String EMBEDDED_CONFIG_ASSET = "cortex_ota_config.json";
    private static final String RUNTIME_CONTRACT_META_KEY = "com.getcortexlabs.ota.runtimeContract";

    private static final Object LOCK = new Object();
    private static File sOtaRoot = null;
    private static JSONObject sLoadedState = null;
    private static JSONObject sCurrentBootInfo = null;
    private static String sEmbeddedConfigJson = "";

    private OtaBootstrapper() {
    }

    public static String getOtaRootPath() {
        synchronized (LOCK) {
            return sOtaRoot != null ? sOtaRoot.getAbsolutePath() : "";
        }
    }

    public static String getEmbeddedAppPath() {
        synchronized (LOCK) {
            if (sOtaRoot == null) {
                return "";
            }
            return new File(new File(sOtaRoot, EMBEDDED_DIR_NAME), "app").getAbsolutePath();
        }
    }

    public static String getEmbeddedConfigJson() {
        synchronized (LOCK) {
            return sEmbeddedConfigJson != null ? sEmbeddedConfigJson : "";
        }
    }

    public static String getBootInfoJson() {
        synchronized (LOCK) {
            return sCurrentBootInfo != null ? sCurrentBootInfo.toString() : "{}";
        }
    }

    public static String readStateJson() {
        synchronized (LOCK) {
            if (sOtaRoot == null) {
                return "";
            }
            File stateFile = new File(sOtaRoot, STATE_FILE_NAME);
            if (!stateFile.exists()) {
                return "";
            }
            try {
                return readTextFile(stateFile);
            } catch (IOException e) {
                return "";
            }
        }
    }

    public static boolean writeStateJsonAtomic(String json) {
        synchronized (LOCK) {
            if (sOtaRoot == null || json == null) {
                return false;
            }
            try {
                JSONObject parsed = new JSONObject(json);
                if (persistState(sOtaRoot, parsed)) {
                    sLoadedState = parsed;
                    return true;
                }
                return false;
            } catch (JSONException e) {
                Log.e(TAG, "Invalid state JSON passed to writeStateJsonAtomic", e);
                return false;
            }
        }
    }

    public static String inspectDirectoryJson(String dirPath) {
        JSONObject result = new JSONObject();
        JSONArray files = new JSONArray();
        try {
            if (dirPath != null && !dirPath.isEmpty()) {
                File root = new File(dirPath);
                if (root.exists() && root.isDirectory()) {
                    collectDirectoryEntries(root, "", files);
                }
            }
            result.put("files", files);
        } catch (JSONException ignored) {
        }
        return result.toString();
    }

    private static void collectDirectoryEntries(File dir, String relPrefix, JSONArray out) throws JSONException {
        File[] children = dir.listFiles();
        if (children == null) {
            return;
        }
        for (File child : children) {
            String rel = relPrefix.isEmpty() ? child.getName() : relPrefix + "/" + child.getName();
            boolean isSymlink = false;
            long size = 0;
            boolean isDir = false;
            try {
                StructStat stat = Os.lstat(child.getPath());
                isSymlink = OsConstants.S_ISLNK(stat.st_mode);
                isDir = OsConstants.S_ISDIR(stat.st_mode);
                size = stat.st_size;
            } catch (ErrnoException e) {
                continue;
            }

            if (isSymlink) {
                JSONObject item = new JSONObject();
                item.put("path", rel);
                item.put("size", 0);
                item.put("isSymlink", true);
                out.put(item);
            } else if (isDir) {
                collectDirectoryEntries(child, rel, out);
            } else {
                JSONObject item = new JSONObject();
                item.put("path", rel);
                item.put("size", size);
                item.put("isSymlink", false);
                out.put(item);
            }
        }
    }

    public static boolean copyFile(String srcPath, String dstPath) {
        if (srcPath == null || srcPath.isEmpty() || dstPath == null || dstPath.isEmpty()) {
            return false;
        }
        try {
            StructStat stat = Os.lstat(srcPath);
            if (OsConstants.S_ISLNK(stat.st_mode) || !OsConstants.S_ISREG(stat.st_mode)) {
                return false;
            }
        } catch (ErrnoException e) {
            return false;
        }

        File src = new File(srcPath);
        File dst = new File(dstPath);
        File parent = dst.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            return false;
        }
        if (dst.exists()) {
            deleteRecursively(dst);
        }

        try (FileInputStream fis = new FileInputStream(src);
             FileOutputStream fos = new FileOutputStream(dst, false)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = fis.read(buf)) != -1) {
                fos.write(buf, 0, n);
            }
            fos.flush();
            return true;
        } catch (IOException e) {
            Log.w(TAG, "Failed to copy local candidate " + srcPath + " -> " + dstPath, e);
            dst.delete();
            return false;
        }
    }

    public static boolean moveDirectoryAtomic(String srcPath, String dstPath) {
        if (srcPath == null || dstPath == null) {
            return false;
        }
        File src = new File(srcPath);
        File dst = new File(dstPath);
        if (!src.exists()) {
            return false;
        }
        File parent = dst.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            return false;
        }
        if (dst.exists()) {
            deleteRecursively(dst);
        }
        if (src.renameTo(dst)) {
            return true;
        }
        try {
            Os.rename(src.getPath(), dst.getPath());
            return true;
        } catch (ErrnoException e) {
            Log.e(TAG, "Failed to move directory " + srcPath + " -> " + dstPath, e);
            return false;
        }
    }

    public static boolean removePath(String path) {
        if (path == null || path.isEmpty()) {
            return true;
        }
        deleteRecursively(new File(path));
        return !new File(path).exists();
    }

    public static String listDirectoriesJson(String dirPath) {
        JSONArray names = new JSONArray();
        if (dirPath != null && !dirPath.isEmpty()) {
            File dir = new File(dirPath);
            File[] children = dir.listFiles();
            if (children != null) {
                for (File child : children) {
                    if (child.isDirectory()) {
                        names.put(child.getName());
                    }
                }
            }
        }
        return names.toString();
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
            sEmbeddedConfigJson = readEmbeddedConfigAsset(context);

            File embeddedRoot = new File(otaRoot, EMBEDDED_DIR_NAME);
            File embeddedAppDir = new File(embeddedRoot, "app");

            ensureApkAssetsExtracted(context, filesDir, embeddedRoot, embeddedAppDir);

            JSONObject embeddedConfig = parseEmbeddedConfig(sEmbeddedConfigJson);
            JSONObject binary = readBinaryIdentity(context, embeddedConfig);
            int defaultMaxAttempts = Math.max(
                    1,
                    embeddedConfig != null ? embeddedConfig.optInt("maxLaunchAttempts", 1) : 1
            );

            boolean[] stateChanged = new boolean[] { false };
            boolean[] binaryUpgraded = new boolean[] { false };
            JSONObject state = loadOrInitState(otaRoot, binary, defaultMaxAttempts, stateChanged, binaryUpgraded);

            if (binaryUpgraded[0]) {
                cleanupPriorBinaryDirectories(otaRoot);
            }

            JSONArray failedIds = state.optJSONArray("failedReleaseIds");
            if (failedIds == null) {
                failedIds = new JSONArray();
                state.put("failedReleaseIds", failedIds);
                stateChanged[0] = true;
            }
            int maxAttempts = Math.max(1, state.optInt("maxLaunchAttempts", defaultMaxAttempts));

            String selectedSource = "embedded";
            String selectedReleaseId = null;
            File selectedAppDir = embeddedAppDir;
            boolean pendingConfirmation = false;
            int launchAttempts = 0;

            if (state.optBoolean("stagedRollbackToEmbedded", false)) {
                state.put("stagedRollbackToEmbedded", false);
                state.put("confirmedReleaseId", JSONObject.NULL);
                state.put("stagedReleaseId", JSONObject.NULL);
                state.put("pendingLaunch", JSONObject.NULL);
                stateChanged[0] = true;
                Log.i(TAG, "Applying server-directed rollback to embedded bundle");
            } else {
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
            }

            if (stateChanged[0]) {
                persistState(otaRoot, state);
            }

            // Atomically point files/app symlink at the chosen immutable app directory.
            switchActiveAppSymlink(filesDir, selectedAppDir);

            boolean v8SnapshotDetected = detectEmbeddedV8Snapshot(context, embeddedAppDir);
            if (v8SnapshotDetected) {
                Log.w(TAG, "Detected embedded V8 heap snapshot artifact (libsnapshot.so/TNSSnapshot.blob) "
                        + "alongside OTA bootstrapper. V8 heap snapshots bake JS module state into the binary "
                        + "and are incompatible with OTA bundles; rebuild Android without V8 heap snapshots "
                        + "(use android.codeCache: true on NativeScript 9.x instead).");
            }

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
            bootInfo.put("v8SnapshotDetected", v8SnapshotDetected);
            sCurrentBootInfo = bootInfo;

            return true;
        }
    }

    private static boolean detectEmbeddedV8Snapshot(Context context, File embeddedAppDir) {
        try {
            ApplicationInfo appInfo = context.getApplicationInfo();
            if (appInfo != null && appInfo.nativeLibraryDir != null && !appInfo.nativeLibraryDir.isEmpty()) {
                File nativeLibDir = new File(appInfo.nativeLibraryDir);
                if (new File(nativeLibDir, "libsnapshot.so").exists()
                        || new File(nativeLibDir, "libTNSSnapshot.so").exists()) {
                    return true;
                }
            }
        } catch (Exception ignored) {
        }
        return new File(embeddedAppDir, "snapshot.blob").exists()
                || new File(embeddedAppDir, "TNSSnapshot.blob").exists();
    }

    private static String readEmbeddedConfigAsset(Context context) {
        try (InputStream is = context.getAssets().open(EMBEDDED_CONFIG_ASSET);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            return out.toString(StandardCharsets.UTF_8.name());
        } catch (IOException e) {
            return "";
        }
    }

    private static JSONObject parseEmbeddedConfig(String raw) {
        if (raw == null || raw.isEmpty()) {
            return null;
        }
        try {
            return new JSONObject(raw);
        } catch (JSONException e) {
            return null;
        }
    }

    private static void cleanupPriorBinaryDirectories(File otaRoot) {
        deleteRecursively(new File(otaRoot, RELEASES_DIR_NAME));
        deleteRecursively(new File(otaRoot, STAGING_DIR_NAME));
        Log.i(TAG, "Cleaned up obsolete OTA directories after store binary upgrade");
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

    private static JSONObject readBinaryIdentity(Context context, JSONObject embeddedConfig) throws JSONException {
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

            String fromCfg = embeddedConfig != null ? embeddedConfig.optString("runtimeContract", "") : "";
            if (!fromCfg.isEmpty()) {
                runtimeContract = fromCfg;
            } else {
                ApplicationInfo appInfo = pm.getApplicationInfo(
                        context.getPackageName(), PackageManager.GET_META_DATA);
                Bundle meta = appInfo.metaData;
                if (meta != null) {
                    String val = meta.getString(RUNTIME_CONTRACT_META_KEY);
                    if (val != null && !val.isEmpty()) {
                        runtimeContract = val;
                    }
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

    private static JSONObject defaultState(JSONObject binary, int maxLaunchAttempts) throws JSONException {
        JSONObject state = new JSONObject();
        state.put("schemaVersion", 1);
        state.put("binary", new JSONObject(binary.toString()));
        state.put("confirmedReleaseId", JSONObject.NULL);
        state.put("stagedReleaseId", JSONObject.NULL);
        state.put("stagedRollbackToEmbedded", false);
        state.put("pendingLaunch", JSONObject.NULL);
        state.put("maxLaunchAttempts", Math.max(1, maxLaunchAttempts));
        state.put("lastDirectiveSeq", 0);
        state.put("failedReleaseIds", new JSONArray());
        state.put("lastRecovery", JSONObject.NULL);
        return state;
    }

    private static JSONObject loadOrInitState(
            File otaRoot,
            JSONObject binary,
            int defaultMaxAttempts,
            boolean[] didChange,
            boolean[] didUpgrade
    ) throws JSONException {
        File stateFile = new File(otaRoot, STATE_FILE_NAME);
        if (!stateFile.exists()) {
            didChange[0] = true;
            return defaultState(binary, defaultMaxAttempts);
        }

        try {
            String raw = readTextFile(stateFile);
            JSONObject state = new JSONObject(raw);
            if (state.optInt("schemaVersion", -1) != 1) {
                didChange[0] = true;
                return defaultState(binary, defaultMaxAttempts);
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
                didUpgrade[0] = true;
                return defaultState(binary, defaultMaxAttempts);
            }

            return state;
        } catch (Exception e) {
            Log.w(TAG, "Corrupt state.json; resetting to embedded baseline", e);
            didChange[0] = true;
            return defaultState(binary, defaultMaxAttempts);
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
            while (mainRel.startsWith("./")) {
                mainRel = mainRel.substring(2);
            }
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
        try {
            StructStat stat = Os.lstat(file.getPath());
            if (!OsConstants.S_ISLNK(stat.st_mode) && OsConstants.S_ISDIR(stat.st_mode)) {
                File[] children = file.listFiles();
                if (children != null) {
                    for (File child : children) {
                        deleteRecursively(child);
                    }
                }
            }
        } catch (ErrnoException ignored) {
        }
        file.delete();
    }

    private static String isoNowUtc() {
        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        return fmt.format(new Date());
    }
}
