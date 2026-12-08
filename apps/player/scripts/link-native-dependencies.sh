#!/usr/bin/env bash
set -euo pipefail

# Native template build files expect these packages in the app's node_modules.
# Hoisted installs place them at workspace root; retain any app-local versions.
cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
workspace="$(pwd)"
for dependency in react-native react-native-macos @react-native/codegen @react-native/gradle-plugin; do
  local_package="$workspace/apps/player/node_modules/$dependency"
  if [[ ! -e "$local_package" ]]; then
    hoisted_package="$workspace/node_modules/$dependency"
    [[ -d "$hoisted_package" ]] || { echo "Missing native package: $dependency" >&2; exit 1; }
    mkdir -p "$(dirname "$local_package")"
    ln -s "$hoisted_package" "$local_package"
  fi
done
