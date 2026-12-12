# Release builds shrink the app's code. Keep RealLine's Android plugin as it is: Tauri finds
# its commands by name, and chat pages call RealLineBridge.invoke by name.
-keep class app.realline.desktop.** { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
