# Preserve NativeScript pre-boot plugin loaded via reflection in com.tns.Util.runPlugin
-keep class com.getcortexlabs.ota.OtaAndroidPlugin {
    public <init>();
    public boolean execute(android.content.Context);
}

# Preserve JS-accessible native bootstrapper bridge methods
-keep class com.getcortexlabs.ota.OtaBootstrapper {
    public static java.lang.String getBootInfoJson();
    public static boolean markReady();
    public static java.lang.String getOtaRootPath();
}
