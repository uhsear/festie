#!/usr/bin/env bash
# Brag capture (branch chore/brag-capture-ios only): records short clips, no store screenshots.
# Copied from ios-capture.sh; the helpers above the clip list are unchanged.
# ios-store-shots.yml runs it from the repo root, with the runner-local backend up and seeded by
# seed-store-shots-android.ts (the seed is platform-neutral). It talks only to that backend and simctl.
#
# Env: UDID, SHOTS_USERNAME, SHOTS_PASSWORD, SHOTS_CAPTURE_EPOCH, SHOTS_DEVICE_FIX, SEED_DATABASE_URL.
# Output: shots/NN-name.png (raw 1320x2868 frames), video/raw/beat-N.mp4 (as recorded), debug/*.png.
#
# A simulator cannot set its own clock: it runs on the host clock. So the seed plans the capture for
# a 9:41 PM festival-time slot in the near future (SHOTS_CAPTURE_EPOCH), the workflow moves the host
# into the festival's time zone, and this script waits for the slot after sign-in. The frames are
# then taken from 9:41 PM on, under a 9:41 status bar, as on Android.

set -u

: "${UDID:?Set UDID to the booted simulator}"
: "${SHOTS_USERNAME:?Set SHOTS_USERNAME}"
: "${SHOTS_PASSWORD:?Set SHOTS_PASSWORD}"
: "${SHOTS_CAPTURE_EPOCH:?Set SHOTS_CAPTURE_EPOCH to the capture slot the seed planned, in Unix seconds}"
: "${SHOTS_DEVICE_FIX:?Set SHOTS_DEVICE_FIX to the lng lat position the seed printed}"
: "${SEED_DATABASE_URL:?Set SEED_DATABASE_URL to the runner database}"

ROOT=$PWD
SHOTS=$ROOT/shots
RAW_VIDEO=$ROOT/video/raw
DEBUG=$ROOT/debug
FLOWS=$ROOT/packages/mobile/.maestro
mkdir -p "$SHOTS" "$RAW_VIDEO" "$DEBUG"
rc=0

# One clean status bar for every frame: 9:41, full battery, full signal.
status_bar() {
  local net=(--wifiMode active --wifiBars 3 --cellularMode active --cellularBars 4 --dataNetwork wifi)
  # The offline frame must not show full bars beside the app's offline banner.
  [ "${1:-online}" = offline ] && net=(--wifiMode failed --wifiBars 0 --cellularMode notSupported --dataNetwork hide)
  xcrun simctl status_bar "$UDID" override --time 9:41 --batteryState charged --batteryLevel 100 --operatorName '' "${net[@]}"
}

# flow <file> [maestro args]: run one flow, with one retry: the first flow on a cold runner can time out.
flow() {
  local file=$1 attempt
  shift
  for attempt in 1 2 3; do
    if MAESTRO_CLI_NO_ANALYTICS=1 maestro --device "$UDID" test "$@" \
      --test-output-dir="$DEBUG/maestro" --debug-output="$DEBUG/maestro" --flatten-debug-output \
      "$FLOWS/$file"; then
      return 0
    fi
    xcrun simctl io "$UDID" screenshot "$DEBUG/failed-$(basename "${file%.yaml}")-$attempt.png" >/dev/null 2>&1 || true
    [ "$attempt" != 3 ] && {
      echo "::warning::Maestro $file failed (attempt $attempt); restarting the driver and retrying after 20 s"
      # Run 1 hit "iOS driver not ready in time", then a dead launch: stop the half-started runner.
      xcrun simctl terminate "$UDID" dev.mobile.maestro-driver-iosUITests.xctrunner >/dev/null 2>&1 || true
      pkill -f maestro-driver >/dev/null 2>&1 || true
      sleep 20
    }
  done
  return 1
}

link() { flow store-shot-link.yaml -e LINK="$1" -e WAIT="$2"; }

# The device stands at the hero's stage, so the app measures the walk to the next set. Sent again
# before each screen that reads it: the app accepts only a recent position.
device_fix() {
  local lng=${SHOTS_DEVICE_FIX% *} lat=${SHOTS_DEVICE_FIX#* }
  xcrun simctl location "$UDID" set "$lat,$lng" || { echo "::error::Could not set the device position"; rc=1; }
}

# shoot <name> <file> [maestro args]: run the flow, then capture the frame under the clean status bar.
shoot() {
  local name=$1 bar=online
  shift
  [ "$name" = 06-offline ] && bar=offline
  if ! flow "$@"; then
    echo "::error::Shot $name failed: flow $1 did not pass"
    rc=1
    return 1
  fi
  status_bar "$bar"
  sleep 2
  xcrun simctl io "$UDID" screenshot "$SHOTS/$name.png" || { echo "::error::Shot $name was not saved"; rc=1; }
}

# record <name> <file> [maestro args]: record the screen while the flow runs.
record() {
  local name=$1 pid
  shift
  status_bar
  xcrun simctl io "$UDID" recordVideo --codec h264 --force "$RAW_VIDEO/$name.mp4" &
  pid=$!
  sleep 2
  flow "$@" || { echo "::error::Clip $name failed: flow $1 did not pass"; rc=1; }
  sleep 1
  kill -INT "$pid"
  wait "$pid" || true
  [ -s "$RAW_VIDEO/$name.mp4" ] || { echo "::error::Clip $name was not recorded"; rc=1; }
}

xcrun simctl privacy "$UDID" grant location us.festie.app || true
device_fix
SHOTS_API_ORIGIN=http://127.0.0.1:4000 node --import tsx/esm scripts/staging/drive-demo-crew.ts > "$ROOT/crew-dots.log" 2>&1 &
dots_pid=$!

# Warm the app once outside Maestro so a slow first launch does not eat the driver's window.
xcrun simctl launch "$UDID" us.festie.app >/dev/null 2>&1 || true
sleep 20
xcrun simctl terminate "$UDID" us.festie.app >/dev/null 2>&1 || true

if ! flow store-shots-login.yaml -e SHOTS_USERNAME="$SHOTS_USERNAME" -e SHOTS_PASSWORD="$SHOTS_PASSWORD"; then
  echo "::error::Sign-in failed, so no screen can be captured"
  exit 1
fi

flow brag/dismiss-banner.yaml || true

wait_s=$((SHOTS_CAPTURE_EPOCH - $(date +%s)))
echo "Waiting ${wait_s} s for the 9:41 PM capture slot"
[ "$wait_s" -gt 0 ] && sleep "$wait_s"

# E: lineup scroll (changes nothing).
if link festie://cards 'Ninth Floor Collective.*'; then record e-lineup brag/lineup-scroll.yaml; else rc=1; fi
# B: crew plan.
if link festie://crew-plan 'Meet up.*'; then record b-crew brag/crew-scroll.yaml; else rc=1; fi
# A: the clash card, then Keep one. Both clash picks are Must in the seed.
if flow brag/clash-ready.yaml; then record a-clash brag/clash-keep.yaml; else rc=1; fi
# C: the map with the spread crew dots, then a new meeting pin.
device_fix
if flow store-android/map-open.yaml; then
  # Maestro's hold flow waited 10 minutes on the live map, so record this one with a plain sleep.
  status_bar
  xcrun simctl io "$UDID" recordVideo --codec h264 --force "$RAW_VIDEO/c-map.mp4" &
  map_pid=$!
  sleep 12
  kill -INT "$map_pid"; wait "$map_pid" || true
  record c-pin brag/map-pin.yaml
else
  rc=1
fi
xcrun simctl io "$UDID" screenshot "$DEBUG/end.png" >/dev/null 2>&1 || true

kill "$dots_pid" 2>/dev/null
echo "Crew position posts:"
tail -n 5 "$ROOT/crew-dots.log"

# Maestro writes the typed password into its logs. Keep only its pictures.
find "$DEBUG" -type f ! -name '*.png' -delete
exit "$rc"
