# Keep JS bridge methods exposed to WebView
-keepclassmembers class uk.regioelectrica.app.MainActivity$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
