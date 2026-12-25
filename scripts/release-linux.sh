#!/usr/bin/env bash
#
# Build the Linux packages (.AppImage + .deb), sign them for the in-app updater,
# and merge the Linux entries into the SAME release the macOS build created.
#
# Linux is a follower, like Windows (see docs/RELEASE.md): it never bumps the
# version, never creates a release and never edits the release notes.
#
# Usage:
#   bash scripts/release-linux.sh            # build + sign + merge the manifest locally
#   bash scripts/release-linux.sh --publish  # also upload into the existing release
#
# Build on the oldest distro you want to support: the packages need at least the
# glibc of the machine that built them.
#
set -euo pipefail

die() { echo "error: $*" >&2; exit 1; }

PUBLISH=false
for arg in "$@"; do
  case "$arg" in
    --publish) PUBLISH=true ;;
    *) echo "unknown arg: $arg (supported: --publish)" >&2; exit 2 ;;
  esac
done

[[ "$(uname -s)" == Linux ]] || die "run this on Linux."
cd "$(dirname "${BASH_SOURCE[0]}")/.."

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

# --- Checks that would otherwise only fail after a full build ----------------
# The OAuth creds are compiled in (src-tauri/src/state/mod.rs); without them the
# app builds fine but can't reach Google.
[[ -n "${GOOGLE_CLIENT_ID:-}" && -n "${GOOGLE_CLIENT_SECRET:-}" ]] ||
  die "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not set (see .env.example)."
[[ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]] ||
  die "TAURI_SIGNING_PRIVATE_KEY is not set. It must be the SAME updater key as macOS and Windows."
# Set even when empty: with it unset, the build stops to ask for a password.
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"

VERSION=$(node -p "require('./src-tauri/tauri.conf.json').version")
TAG="v${VERSION}"
MANIFEST="updater/latest.json"
# At another version, merging would start a fresh manifest and drop the macOS and
# Windows entries from the live endpoint.
[[ "$(node -p "require('./${MANIFEST}').version")" == "$VERSION" ]] ||
  die "$MANIFEST is not at v$VERSION. Release macOS first, then git pull."
if [[ "$PUBLISH" == true ]]; then
  gh release view "$TAG" >/dev/null || die "release $TAG not found. Release macOS first."
fi

case "$(uname -m)" in
  x86_64) ARCH=x86_64 DEB_ARCH=amd64 APPIMAGE_ARCH=amd64 ;;
  aarch64) ARCH=aarch64 DEB_ARCH=arm64 APPIMAGE_ARCH=aarch64 ;;
  *) die "unsupported architecture: $(uname -m)" ;;
esac

# --- Build -------------------------------------------------------------------
echo "==> Building Stepwise $VERSION for linux-$ARCH"
npx tauri build --bundles appimage,deb

RELEASE_DIR="${CARGO_TARGET_DIR:-src-tauri/target}/release"
APPIMAGE="$RELEASE_DIR/bundle/appimage/Stepwise_${VERSION}_${APPIMAGE_ARCH}.AppImage"
DEB="$RELEASE_DIR/bundle/deb/Stepwise_${VERSION}_${DEB_ARCH}.deb"
for f in "$APPIMAGE" "$DEB"; do
  [[ -f "$f" ]] || die "expected $f, but the build didn't produce it."
  [[ -f "$f.sig" ]] || die "$f was not signed."
done
# cargo can reuse a compile from before the creds were set.
grep -qaF "$GOOGLE_CLIENT_ID" "$RELEASE_DIR/stepwise" ||
  die "the build has no GOOGLE_CLIENT_ID in it. Run (cd src-tauri && cargo clean -p stepwise), then retry."

# --- Merge into the shared manifest ------------------------------------------
# The updater asks for linux-<arch>-<how it was installed> first, then
# linux-<arch>. A .deb install can't apply an AppImage, so each gets an entry.
REPO=$(gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null || echo "dennisrongo/step-wise")
merge() { # <platform key> <package>
  node scripts/merge-manifest.mjs --manifest "$MANIFEST" --version "$VERSION" \
    --platforms "$1" --sig-file "$2.sig" \
    --url "https://github.com/${REPO}/releases/download/${TAG}/$(basename "$2")"
}
merge "linux-$ARCH" "$APPIMAGE"
merge "linux-$ARCH-deb" "$DEB"

echo
echo "==> Built and signed:"
ls -1 "$APPIMAGE" "$DEB"
echo "    Commit + push $MANIFEST so it matches what is published."

# --- Publish (opt-in) --------------------------------------------------------
if [[ "$PUBLISH" == true ]]; then
  echo "==> Uploading into release $TAG (notes left untouched)"
  gh release upload "$TAG" --clobber \
    "$APPIMAGE" "$APPIMAGE.sig" "$DEB" "$DEB.sig" "$MANIFEST"
else
  echo "Not published. Re-run with --publish to upload into release $TAG."
fi
