# Versioning Rule (Mandatory)

Every single code or UI change to `Kynovue+` (`android-phone/`) **must** bump both:
- `versionCode` (+1 integer)
- `versionName` (semver patch/minor bump, e.g., `1.0.0` → `1.0.1` → `1.0.2`)

in `android-phone/app/build.gradle.kts`.

The app's Settings screen reads `BuildConfig.VERSION_NAME` directly so the displayed version always matches the installed APK.
