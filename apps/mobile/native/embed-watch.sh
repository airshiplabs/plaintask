#!/bin/sh
set -eu

case "$PLATFORM_NAME" in
  iphonesimulator) sdk=watchsimulator ;;
  iphoneos) sdk=watchos ;;
  *) echo "error: the watch app has no SDK to go with $PLATFORM_NAME" >&2; exit 1 ;;
esac

# Tauri signs the nested bundles at export when archiving without a signing identity.
if [ "${CODE_SIGNING_ALLOWED:-YES}" = NO ]; then
  set -- CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" CODE_SIGN_ENTITLEMENTS="" PROVISIONING_PROFILE_REQUIRED=NO
else
  set -- -allowProvisioningUpdates
fi

out="$TARGET_TEMP_DIR/watch"
env -i PATH="$PATH" HOME="$HOME" DEVELOPER_DIR="$DEVELOPER_DIR" \
  xcodebuild build -quiet "$@" -project "$PROJECT_FILE_PATH" -target PlaintaskWatch -sdk "$sdk" \
  -configuration "$CONFIGURATION" SYMROOT="$out" OBJROOT="$out/obj" DEVELOPMENT_TEAM="${DEVELOPMENT_TEAM:-}"

watch="$TARGET_BUILD_DIR/$CONTENTS_FOLDER_PATH/Watch"
rm -rf "$watch"
mkdir -p "$watch"
ditto "$out/$CONFIGURATION-$sdk/Plaintask Watch.app" "$watch/Plaintask Watch.app"
