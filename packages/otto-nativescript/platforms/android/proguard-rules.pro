# Preserve NativeScript pre-boot plugin loaded via reflection in com.tns.Util.runPlugin
-keep class com.getcortexlabs.ota.OtaAndroidPlugin {
    public <init>();
    public boolean execute(android.content.Context);
}

# Preserve JS-accessible native bootstrapper, crypto, and streaming downloader bridges
-keep class com.getcortexlabs.ota.OtaBootstrapper {
    public static java.lang.String getBootInfoJson();
    public static boolean markReady();
    public static java.lang.String getOtaRootPath();
    public static java.lang.String getEmbeddedAppPath();
    public static java.lang.String getEmbeddedConfigJson();
    public static java.lang.String readStateJson();
    public static boolean writeStateJsonAtomic(java.lang.String);
    public static java.lang.String inspectDirectoryJson(java.lang.String);
    public static boolean copyFile(java.lang.String, java.lang.String);
    public static boolean moveDirectoryAtomic(java.lang.String, java.lang.String);
    public static boolean removePath(java.lang.String);
    public static java.lang.String listDirectoriesJson(java.lang.String);
}

-keep class com.getcortexlabs.ota.OtaCrypto {
    public static boolean verifyEd25519(java.lang.String, java.lang.String, java.lang.String);
    public static java.lang.String sha256File(java.lang.String);
}

-keep class com.getcortexlabs.ota.OtaDownloader {
    public static java.lang.String startDownload(java.lang.String, java.lang.String, int, long, com.getcortexlabs.ota.OtaDownloader$DownloadCallback);
    public static void cancelDownload(java.lang.String);
}

-keep interface com.getcortexlabs.ota.OtaDownloader$DownloadCallback {
    public void onComplete(java.lang.String);
}
