# Rohan Racing Master — Android Studio Project

Complete native **Kotlin + Jetpack Compose** Android wrapper (`com.rohanracing.master`) packaging the full offline **Rohan Racing Master** 3D racing game (20 cars, 10 motorcycles, 9 maps, procedural PBR textures, physics, AI, audio, garage customization, and save systems).

## What Is Configured
- **Min SDK**: Android 8.0 (`minSdk 26`)
- **Compile / Target SDK**: Android 15 (`compileSdk 35`, `targetSdk 35`, `buildToolsVersion "35.0.0"`)
- **Toolchain**: Java JDK 17 (`jvmToolchain(17)` + Foojay resolver), Gradle 8.9, AGP 8.7.3, Kotlin 2.0.21 + Compose Compiler plugin
- **Offline Asset Server**: Uses AndroidX `WebViewAssetLoader` (`https://appassets.androidplatform.net/assets/www/index.html`) — runs **100% offline** with zero internet permission, ES modules, WebGL2, WebAudio, `localStorage`, and `IndexedDB` persistence.
- **Asset Bundler**: `node android/prepare-assets.mjs` builds the existing Vite game with `--base=./ --emptyOutDir`, strips external font links from the packaged copy only, and validates the output bundle.
- **Signing Fallback**: Uses custom release keystore when `keystore.properties` or `RELEASE_*` env vars are provided; otherwise falls back automatically to debug signing so `assembleRelease` produces a signed, installable APK out of the box.
- **Runtime Hardening**: `sensorLandscape`, sticky immersive fullscreen, API 28+ display cutout mode (`values-v28`), `FLAG_KEEP_SCREEN_ON`, `largeHeap`, hardware acceleration, back-button pause/exit dialog, and proper `onRenderProcessGone` dead-WebView teardown + fresh remount.

## Option 1: Automatic Cloud APK Build (GitHub Actions — Recommended)
1. Push this project to GitHub (includes `.github/workflows/build-android-apk.yml`).
2. The workflow automatically:
   - Installs Node.js 22 and runs `node android/prepare-assets.mjs`
   - Installs JDK 17, Android SDK 35, Build Tools 35.0.0, and Gradle 8.9
   - Generates the Gradle wrapper (`gradle wrapper --gradle-version 8.9`)
   - Builds the signed release APK (`./gradlew assembleRelease`)
   - Verifies the APK exists and validates its signature with `apksigner verify`
   - Uploads **`RohanRacingMaster-APK`** (`RohanRacingMaster-v1.0.0-release.apk`) as a downloadable artifact
3. Open **Actions → Build Rohan Racing Master APK → Artifacts**, download the APK, and share it via WhatsApp.

## Option 2: Build Locally in Android Studio
1. Extract `RohanRacingMaster-Android.zip` and open the `android/` folder in **Android Studio** (Ladybug or newer).
2. Let Android Studio sync Gradle (it auto-provisions Gradle 8.9, JDK 17, and SDK 35 components).
3. Optional: run `node android/prepare-assets.mjs` from the repo root whenever you update the web game source (a fresh pre-built bundle is already inside `app/src/main/assets/www/`).
4. Run **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or **Generate Signed Bundle / APK** with your own keystore).

## Optional: Custom Release Keystore
Create `android/keystore.properties` (never commit it):
```properties
storeFile=/path/to/your-release.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=YOUR_KEY_ALIAS
keyPassword=YOUR_KEY_PASSWORD
```
(Or set `RELEASE_STORE_FILE`, `RELEASE_STORE_PASSWORD`, `RELEASE_KEY_ALIAS`, and `RELEASE_KEY_PASSWORD` as GitHub Secrets.)
