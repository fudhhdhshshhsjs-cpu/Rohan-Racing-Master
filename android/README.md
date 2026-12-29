# Rohan Racing Master — Android Studio Project

Complete native **Kotlin + Jetpack Compose** Android wrapper (`com.rohanracing.master`) packaging the full offline **Rohan Racing Master** 3D racing game (20 cars, 10 motorcycles, 9 maps, procedural PBR textures, physics, AI, audio, garage customization, and save systems).

## What Is Included
- **Min SDK**: Android 8.0 (`minSdk 26`)
- **Target / Compile SDK**: Android 15 (`compileSdk 35`, `targetSdk 35`)
- **Offline Asset Server**: Uses AndroidX `WebViewAssetLoader` (`https://appassets.androidplatform.net/assets/www/index.html`) — runs **100% offline** with zero internet permission, full ES module support, WebGL2, WebAudio, `localStorage`, and `IndexedDB` persistence.
- **Immersive Landscape Gameplay**: `sensorLandscape`, sticky immersive fullscreen, cutout support (API 28+), `FLAG_KEEP_SCREEN_ON`, hardware acceleration, `largeHeap`, back-button pause/exit dialog, and GPU renderer crash recovery.
- **Pre-built Game Assets**: Complete production Vite bundle is already included inside `app/src/main/assets/www/`.
- **Custom Adaptive Icon & Splash Screen**: Vector launcher icon and AndroidX SplashScreen matching the `#090C11` + `#F59E0B` racing theme.

## Option 1: Build the APK in Android Studio (Local)
1. Extract `RohanRacingMaster-Android.zip` and open the `android/` folder in **Android Studio** (Ladybug or newer recommended).
2. Let Gradle sync (Android Studio downloads Gradle 8.9 and dependencies automatically).
3. Click **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or run **Build → Generate Signed Bundle / APK** for a custom Play Store keystore).
4. The installable APK is generated at:
   - `app/build/outputs/apk/debug/app-debug.apk` (or `app/build/outputs/apk/release/app-release.apk`)
5. Share the `.apk` directly to any Android 8.0+ phone via WhatsApp and tap to install (enable "Install unknown apps" when prompted).

## Option 2: Build the APK Automatically via GitHub Actions (No PC Required)
1. Push this repository to GitHub (the root `.github/workflows/build-android-apk.yml` workflow is already included).
2. Open the **Actions** tab → **Build Rohan Racing Master APK** → download the **RohanRacingMaster-APK** artifact ZIP.
3. Extract the `.apk` and share it on WhatsApp.

## Optional: Custom Release Keystore
By default, `assembleRelease` falls back to debug signing so it immediately produces an installable APK. To sign with your own keystore for distribution or Google Play, create `android/keystore.properties`:
```properties
storeFile=/path/to/your-release.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=YOUR_KEY_ALIAS
keyPassword=YOUR_KEY_PASSWORD
```
(Or pass `RELEASE_STORE_FILE`, `RELEASE_STORE_PASSWORD`, `RELEASE_KEY_ALIAS`, and `RELEASE_KEY_PASSWORD` as environment variables in CI.)
