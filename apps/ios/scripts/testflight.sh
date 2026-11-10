#!/usr/bin/env bash
# Build the app for the App Store and upload it to App Store Connect (TestFlight).
#
#   apps/ios/scripts/testflight.sh           check the settings, archive, upload
#   apps/ios/scripts/testflight.sh --check   only check the settings
#
# Settings come from Config/Local.xcconfig (copy Local.example.xcconfig; see TESTFLIGHT.md).
# Signing and upload use the Apple ID signed in to Xcode (Settings → Accounts), or an
# App Store Connect API key: set ASC_KEY_PATH (the .p8 file), ASC_KEY_ID and ASC_ISSUER_ID.
# Each upload needs a new build number: a UTC timestamp, or set BUILD_NUMBER.
set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT=AccentQuest.xcodeproj
ARCHIVE=build/AccentQuest.xcarchive
BUILD_NUMBER=${BUILD_NUMBER:-$(date -u +%Y%m%d%H%M)}
FLAGS=(-skipPackagePluginValidation -skipMacroValidation)

SETTINGS=$(xcodebuild -project "$PROJECT" -target AccentQuest -configuration Release -showBuildSettings "${FLAGS[@]}" 2>/dev/null)
setting() { grep -E "^ +$1 = " <<<"$SETTINGS" | head -1 | sed -E 's/^[^=]+= ?//' || true; }
TEAM=$(setting DEVELOPMENT_TEAM)
BUNDLE=$(setting PRODUCT_BUNDLE_IDENTIFIER)
API=$(setting AQ_API_BASE_URL)
CLERK=$(setting AQ_CLERK_PUBLISHABLE_KEY)
VERSION=$(setting MARKETING_VERSION)

echo "Accent Quest $VERSION ($BUILD_NUMBER)"
echo "  bundle id: $BUNDLE"
echo "  team:      ${TEAM:-(not set)}"
echo "  server:    ${API:-(not set)}"

problems=()
[[ $TEAM =~ ^[A-Z0-9]{10}$ ]] || problems+=("Set AQ_DEVELOPMENT_TEAM (your 10-character team id) in Config/Local.xcconfig.")
[[ $API == https://* ]] || problems+=("Set AQ_RELEASE_API_BASE_URL to the hosted backend's https address in Config/Local.xcconfig.")
[[ $CLERK == pk_* ]] || problems+=("No Clerk publishable key for Release: set AQ_CLERK_PUBLISHABLE_KEY[config=Release] in Config/Local.xcconfig.")
if [[ $CLERK == pk_test_* ]]; then
  echo "  note:      Release uses a Clerk development key (pk_test_). Use the production instance's pk_live_ key before inviting outside testers."
fi
if (( ${#problems[@]} > 0 )); then
  printf '  ✗ %s\n' "${problems[@]}"
  exit 1
fi
echo "  ✓ settings look right"
[[ ${1:-} == --check ]] && exit 0

AUTH=()
if [[ -n ${ASC_KEY_PATH:-} ]]; then
  AUTH=(-authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "${ASC_KEY_ID:?set ASC_KEY_ID}" -authenticationKeyIssuerID "${ASC_ISSUER_ID:?set ASC_ISSUER_ID}")
fi

rm -rf "$ARCHIVE" build/export
xcodebuild -project "$PROJECT" -scheme AccentQuest -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE" "${FLAGS[@]}" -allowProvisioningUpdates ${AUTH[@]+"${AUTH[@]}"} \
  CURRENT_PROJECT_VERSION="$BUILD_NUMBER" archive
xcodebuild -exportArchive -archivePath "$ARCHIVE" -exportOptionsPlist scripts/ExportOptions.plist \
  -exportPath build/export -allowProvisioningUpdates ${AUTH[@]+"${AUTH[@]}"}

echo
echo "Uploaded $VERSION ($BUILD_NUMBER). It shows up in App Store Connect → TestFlight once Apple has processed it (usually 5–30 minutes)."
