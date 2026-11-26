# Putting the iPhone app on TestFlight

## Already in the repo

- **App icon**: `AccentQuest/Assets.xcassets/AppIcon.appiconset` (1024 px, no transparency), drawn
  by `scripts/make-icon.swift`. Change the drawing and run it again to update it.
- **Privacy manifest**: `AccentQuest/PrivacyInfo.xcprivacy` (what leaves the phone; no tracking).
- **Export compliance**: `ITSAppUsesNonExemptEncryption = NO` in `Config/Info.plist` (the app only
  uses HTTPS through Apple's own APIs), so App Store Connect doesn't ask on every build.
- **Account deletion in the app** (Settings → Delete account, `DELETE /v1/me`): App Store rule
  5.1.1(v) for apps where people create accounts. It deletes the saved data and the Clerk user.
- **Release builds use the hosted backend** (`AQ_RELEASE_API_BASE_URL`); the debug test hooks
  (`AQ_TEST_TOKEN`, `AQ_API_URL`, `AQ_MIC_FILE`) aren't compiled into them.
- **`scripts/testflight.sh`**: checks the settings, archives with automatic signing, and uploads to
  App Store Connect with a new build number (a UTC timestamp).

## What you need to do (once)

1. **Apple Developer Program** membership (developer.apple.com). Note your **Team ID**
   (Membership details, 10 characters).
2. **A bundle id you own**, e.g. `com.yourcompany.accentquest`. Register it under Certificates,
   Identifiers & Profiles → Identifiers (App IDs). No extra capabilities are needed.
3. **The app record** in App Store Connect → Apps → + → New App: iOS, the name, the bundle id
   from step 2, a SKU of your choice.
4. **The backend on Railway** (see "Deploying" in the main README). The app needs its `https`
   address; the speech stream uses the same address over `wss`.
5. **Clerk for production.** The development instance (`pk_test_…`) is fine for testers on your
   own team. Before inviting outside testers: create the production instance, enable **Native
   applications**, add the iOS app there (Team ID + bundle id), and use its `pk_live_…` key in
   the app and its secret key on Railway. Accounts from the development instance don't carry over.
   If sign-in offers Google or another social login, also turn on **Sign in with Apple** in Clerk
   (App Store rule 4.8).
6. **Local settings**: copy `Config/Local.example.xcconfig` to `Config/Local.xcconfig` (git-ignored)
   and fill in the team, bundle id, backend address and, for Release, the Clerk key.
7. **Signing in for the upload**: either sign in to Xcode with your Apple ID (Xcode → Settings →
   Accounts), or create an App Store Connect API key (Users and Access → Integrations →
   App Store Connect API, role App Manager) and set `ASC_KEY_PATH`, `ASC_KEY_ID` and
   `ASC_ISSUER_ID` before running the script.

## Each build

```bash
apps/ios/scripts/testflight.sh --check   # settings only
apps/ios/scripts/testflight.sh           # archive and upload
```

The build shows up in App Store Connect → TestFlight once Apple has processed it (usually
5–30 minutes).

- **Internal testers** (people on your App Store Connect team, up to 100) can install it right away.
- **External testers** (anyone with an email or a public link, up to 10,000) need a one-time
  Beta App Review. Fill in TestFlight → Test Information: what to test, a feedback email, and a
  **demo account** (Apple asks for one whenever an app needs sign-in).

## App Store Connect questions

**App Privacy** (App Store Connect → the app → App Privacy) should match the privacy manifest:

| Data | Linked to the person | Used for |
| --- | --- | --- |
| Name, email address | Yes | App functionality (the account) |
| User ID | Yes | App functionality |
| Audio data | No: scored and discarded | App functionality |
| Other user content (what was said, as text: conversations, and tutor calls saved with their reports, memory notes and phrases) | Yes: tutor calls are saved to the account (the learner can delete them) | App functionality |
| Other data (scores, levels, check-ups, streaks) | Yes | App functionality |

Tracking: none. A **privacy policy URL** is required; it can be a page on the website.
