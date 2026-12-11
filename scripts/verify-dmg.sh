#!/usr/bin/env bash
set -euo pipefail

image=${1:?Usage: verify-dmg.sh image.dmg expected-version}
expected=${2:?Expected application version is required}
hdiutil verify "$image"
mount_dir=$(mktemp -d "${TMPDIR:-/tmp}/skills-manager-dmg.XXXXXX")
mounted=false
cleanup() {
  if [ "$mounted" = true ]; then
    hdiutil detach "$mount_dir" -quiet
  fi
  rmdir "$mount_dir"
}
trap cleanup EXIT
hdiutil attach "$image" -readonly -nobrowse -mountpoint "$mount_dir" -quiet
mounted=true
app="$mount_dir/skills-manager.app"
codesign --verify --deep --strict "$app"
version=$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$app/Contents/Info.plist")
if [ "$version" != "$expected" ]; then
  echo "Expected $expected, found $version in $image" >&2
  exit 1
fi
test -L "$mount_dir/Applications"
test "$(readlink "$mount_dir/Applications")" = /Applications
printf 'Verified DMG, app signature, version %s and Applications link.\n' "$version"
