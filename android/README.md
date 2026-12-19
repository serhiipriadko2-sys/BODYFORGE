# BODYFORGE Android Health Connect field candidate

This isolated native wrapper is based on the existing local field QA WebView source.
Application ID: ru.bodyforge.healthqa (separate from the earlier fieldqa APK and web storage).
Only Android 14+ with a working system Health Connect service offers the native action.
Older Android/browser retains the manual disclosure. No new runtime dependencies.
The native Activity reads today's aggregate only with READ_STEPS permission; no raw records, background,
history, write access, server transfer, JS bridge or health persistence. The native number is cleared
when leaving the foreground. The OS permission is user controlled. The settings action permits revoke.
The user-agent is only a web UI presentation hint. A native action requires the bundled origin, exact
route, main frame, user gesture, GET and no redirect. Untrusted pages cannot receive a count.
Existing camera permission flow and packaged local assets are preserved. WebView debugging disabled.

Build (default debug/sideload): from BODYFORGE root, run
`powershell -ExecutionPolicy Bypass -File android/build-field.ps1` with the installed Android Studio
JDK/SDK; outputs only in `.bodyforge-qa`. The default uses the Android SDK debug signature for sideload
test only, not a store release or Firebase deploy. Do not install over another package or erase browser data.

## Play release (intentional)
The manifest targets Android 16/API 36. A Play build uses the explicit `-Release` switch and a local
production keystore; it does not use the debug keystore. From the BODYFORGE root:

```powershell
powershell -ExecutionPolicy Bypass -File android/build-field.ps1 -Release `
  -Keystore 'C:\secure\bodyforge-release.keystore' -KeyAlias 'your-release-alias'
```

`BODYFORGE_RELEASE_KEYSTORE` and `BODYFORGE_RELEASE_KEY_ALIAS` can supply the first two values instead.
Set `BODYFORGE_RELEASE_STORE_PASSWORD` and `BODYFORGE_RELEASE_KEY_PASSWORD` in the local PowerShell
process through your secret manager. The script passes them to `apksigner` as `env:` references; never
commit them, put them in CI logs, or write them to the repository. The script verifies the signature and
ZIP alignment but does not upload to Play. Keep the release keystore and its backup secure: updates must
use the same application ID and signing certificate. Complete physical Android permission,
Health Connect, camera/WebView, accessibility, privacy and Play review before submission.

## Live steps (test.3)
On the visible Camera screen, including before fighter creation, the native bar shows Health Connect's daily total (foreground 60-second reads) and an independent foreground step-detector session count. No addition or cross-source dedup guess. ACTIVITY_RECOGNITION is requested only from explicit native settings; no background counting or health values in JS/storage. Debug sideload updates from r2 require the same test app id/signature. A Play release uses the release certificate above and cannot overwrite a differently signed debug installation. Physical sensor and native layout still require device QA.

## Source-only release checks
The release runner requires a local JDK 17+ via JAVA_HOME. It compiles and runs the two pure Java step policies and the embedded screen-probe tests without an Android SDK or APK. Use node qa/native-policy-gate.mjs for a standalone policy check. A pass does not certify native layout, actual step accuracy, permission dialogs or a packaged Android release.
