# Keep WebView JavaScript interfaces and AndroidX WebKit classes intact
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class androidx.webkit.** { *; }
