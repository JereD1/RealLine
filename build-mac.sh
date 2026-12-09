#!/usr/bin/env bash
# Build RealLine on a Mac. Produces a universal app (Apple Silicon + Intel)
# and a disk image in app/src-tauri/target/universal-apple-darwin/release/bundle/.
set -euo pipefail
cd "$(dirname "$0")/app/src-tauri"

if ! xcode-select -p >/dev/null 2>&1; then
  echo "Installing Apple's command line tools. Run this script again when that finishes."
  xcode-select --install
  exit 1
fi

if ! command -v cargo >/dev/null 2>&1; then
  echo "Rust is not installed. Install it from https://rustup.rs, then run this script again."
  exit 1
fi

rustup target add aarch64-apple-darwin x86_64-apple-darwin

if ! cargo tauri --version >/dev/null 2>&1; then
  cargo install tauri-cli --version "^2" --locked
fi

cargo tauri build --target universal-apple-darwin --bundles app,dmg

BUNDLE="target/universal-apple-darwin/release/bundle"
echo
echo "Done:"
echo "  $(pwd)/$BUNDLE/macos/RealLine.app"
ls "$(pwd)/$BUNDLE"/dmg/*.dmg
