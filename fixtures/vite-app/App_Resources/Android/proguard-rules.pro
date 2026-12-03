# Standard NativeScript app keep rules (intentionally does NOT list com.getcortexlabs.ota
# so the plugin's own proguard-rules.pro is exercised under R8 minification).
-keep class com.tns.** { *; }
-keep class org.nativescript.** { *; }
-keep class androidx.** { *; }
-dontwarn com.tns.**
-dontwarn org.nativescript.**
-dontwarn androidx.**
