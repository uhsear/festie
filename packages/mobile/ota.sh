#!/usr/bin/env bash
set -euo pipefail

# Publish a JS-only OTA update from packages/mobile, refusing to publish an iOS
# update that hides sign-in.
#
# app.config.js bakes extra.appleSignIn and extra.googleSignIn into the update
# manifest from FESTIE_APPLE_SIGNIN and GOOGLE_IOS_URL_SCHEME. If either is unset
# in the shell that runs `eas update`, the OTA turns Apple or Google sign-in off on
# builds that have it. --check verifies the shell values. --environment also loads
# the EAS variables of that environment. The Expo docs do not say which side wins
# when both set the same name, so keep these two flags out of the EAS environment
# or confirm the winner with a staging publish before relying on either.
#
# FESTIE_LIVE_ACTIVITY works the same way: app.config.js bakes extra.liveActivity into the manifest.
# Set it to 1 when the installed native build was made with FESTIE_LIVE_ACTIVITY=1, else 0. An unset
# or different value turns the iOS Live Activity off (or on without its extension) for that build,
# so the check fails unless the value is explicitly 0 or 1. It cannot read the build's value: the
# caller must pass the one the build used.
#
# Usage:
#   bash ota.sh --check                                  check the flags only (dry run)
#   bash ota.sh [--platform ios|android|all] [--environment production|preview|development] <branch> "<update message>"
#                                                        check the flags, then publish
#
# --platform defaults to all. --environment defaults from the branch, matching
# eas.json: production -> production; staging and preview -> preview. Any other
# branch needs an explicit --environment. check_flags runs for every platform.
#
# mobile-ota.yml runs `bash ota.sh --check` before it publishes, then derives the
# same environment itself and calls `eas update` directly.

check_flags() {
  local missing=0
  if [ "${FESTIE_APPLE_SIGNIN:-}" != "1" ]; then
    echo "ERROR: FESTIE_APPLE_SIGNIN is not 1 -- this OTA would hide Apple sign-in. Export FESTIE_APPLE_SIGNIN=1." >&2
    missing=1
  fi
  if [ -z "${GOOGLE_IOS_URL_SCHEME:-}" ]; then
    echo "ERROR: GOOGLE_IOS_URL_SCHEME is empty -- this OTA would hide Google sign-in. Export the reversed iOS client ID (the value the iOS build used)." >&2
    missing=1
  fi
  case "${FESTIE_LIVE_ACTIVITY:-}" in
    0|1) ;;
    *)
      echo "ERROR: FESTIE_LIVE_ACTIVITY is '${FESTIE_LIVE_ACTIVITY:-}', not 0 or 1 -- this OTA would change the Live Activity flag. Export the value the native build used (1 if it had the widget extension, else 0)." >&2
      missing=1
      ;;
  esac
  return "$missing"
}

usage='Usage: bash ota.sh --check | bash ota.sh [--platform ios|android|all] [--environment production|preview|development] <branch> "<message>"'

if [ "${1:-}" = "--check" ]; then
  check_flags
  echo "OK: sign-in and Live Activity flags are set"
  exit 0
fi

platform=all
environment=
while [ $# -gt 0 ]; do
  case "$1" in
    --platform) platform="${2:-}"; shift 2 || { echo "$usage" >&2; exit 2; } ;;
    --environment) environment="${2:-}"; shift 2 || { echo "$usage" >&2; exit 2; } ;;
    *) break ;;
  esac
done

case "$platform" in
  ios|android|all) ;;
  *) echo "ERROR: --platform must be ios, android or all (got '$platform')." >&2; exit 2 ;;
esac

branch="${1:-}"
message="${2:-}"
if [ -z "$branch" ] || [ -z "$message" ]; then
  echo "$usage" >&2
  exit 2
fi

if [ -z "$environment" ]; then
  case "$branch" in
    production) environment=production ;;
    staging|preview) environment=preview ;;
    *) echo "ERROR: no default environment for branch '$branch'. Pass --environment production|preview|development." >&2; exit 2 ;;
  esac
fi
case "$environment" in
  production|preview|development) ;;
  *) echo "ERROR: --environment must be production, preview or development (got '$environment')." >&2; exit 2 ;;
esac

check_flags
exec npx eas-cli update --branch "$branch" --message "$message" --platform "$platform" --environment "$environment" --non-interactive
