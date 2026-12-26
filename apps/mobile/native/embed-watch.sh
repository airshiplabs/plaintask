#!/bin/sh
set -eu

case "$PLATFORM_NAME" in
  iphonesimulator) sdk=watchsimulator ;;
  iphoneos) sdk=watchos ;;
  *) echo "error: the watch app has no SDK to go with $PLATFORM_NAME" >&2; exit 1 ;;
esac

out="$TARGET_TEMP_DIR/watch"
env -i PATH="$PATH" HOME="$HOME" DEVELOPER_DIR="$DEVELOPER_DIR" \
  xcodebuild build -quiet -allowProvisioningUpdates -project "$PROJECT_FILE_PATH" -target PlaintaskWatch -sdk "$sdk" \
  -configuration "$CONFIGURATION" SYMROOT="$out" OBJROOT="$out/obj" DEVELOPMENT_TEAM="${DEVELOPMENT_TEAM:-}" \
  CODE_SIGNING_ALLOWED="${CODE_SIGNING_ALLOWED:-YES}"

watch="$TARGET_BUILD_DIR/$CONTENTS_FOLDER_PATH/Watch"
rm -rf "$watch"
mkdir -p "$watch"
ditto "$out/$CONFIGURATION-$sdk/Plaintask Watch.app" "$watch/Plaintask Watch.app"
