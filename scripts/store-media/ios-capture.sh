#!/usr/bin/env bash
# Captures the App Store screenshots and the raw App Preview clips on the CI simulator.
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
  for attempt in 1 2; do
    if MAESTRO_CLI_NO_ANALYTICS=1 maestro --device "$UDID" test "$@" \
      --test-output-dir="$DEBUG/maestro" --debug-output="$DEBUG/maestro" --flatten-debug-output \
      "$FLOWS/$file"; then
      return 0
    fi
    xcrun simctl io "$UDID" screenshot "$DEBUG/failed-$(basename "${file%.yaml}")-$attempt.png" >/dev/null 2>&1 || true
    [ "$attempt" = 1 ] && { echo "::warning::Maestro $file failed; retrying once after 15 s"; sleep 15; }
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

backend_up() {
  for _ in $(seq 1 100); do curl -fsS http://127.0.0.1:4000/api/ready >/dev/null 2>&1 && return 0; sleep 3; done
  echo "::error::The backend did not come back after the offline frame"
  rc=1
}

xcrun simctl privacy "$UDID" grant location us.festie.app || true
device_fix
# The crew's map dots are live positions, which the server drops after two minutes. Post them for
# the whole run.
SHOTS_API_ORIGIN=http://127.0.0.1:4000 node --import tsx/esm scripts/staging/drive-demo-crew.ts > "$ROOT/crew-dots.log" 2>&1 &
dots_pid=$!

if ! flow store-shots-login.yaml -e SHOTS_USERNAME="$SHOTS_USERNAME" -e SHOTS_PASSWORD="$SHOTS_PASSWORD"; then
  echo "::error::Sign-in failed, so no screen can be captured"
  exit 1
fi

wait_s=$((SHOTS_CAPTURE_EPOCH - $(date +%s)))
echo "Waiting ${wait_s} s for the 9:41 PM capture slot"
[ "$wait_s" -gt 0 ] && sleep "$wait_s"

shoot 01-lineup store-android/lineup.yaml
shoot 02-clash store-shot-timeline.yaml
shoot 03-crew-plan store-shot-link.yaml -e LINK=festie://crew-plan -e 'WAIT=Meet up.*'
device_fix
# The whole-site map, as in preview beat 4. Zooming the live map takes Maestro minutes per step on
# the simulator, and the zoomed frame lost the stage labels.
shoot 04-map store-android/map-open.yaml # the flow rejects the error state
device_fix
shoot 05-leave-at store-android/leave-at.yaml
shoot 07-expenses store-android/money.yaml
shoot 08-wrap store-android/wrap.yaml # the ended festival's Wrap; the flow rejects the error state

# Shot 6 goes last among the stills: the backend stops, so the app's next request fails as it does
# with no network, and the app queues the pick behind its offline banner.
link festie://cards 'Ninth Floor Collective.*' || rc=1
backend_pid=$(lsof -ti tcp:4000 -sTCP:LISTEN | head -n 1)
kill "$backend_pid"
shoot 06-offline store-android/offline.yaml
DATABASE_URL="$SEED_DATABASE_URL" REDIS_URL=redis://localhost:6379 PORT=4000 \
  RATE_LIMIT_MAX=100000 PROFILE_RATE_LIMIT_MAX=100000 OVERLAP_RATE_LIMIT_MAX=100000 nohup npm start >> "$ROOT/backend-restart.log" 2>&1 &
backend_up
link festie://cards 'Ninth Floor Collective.*' || rc=1
sleep 10 # lets the queued pick sync before the clips start

# Preview clips. Beats 1 and 2 show the two Must taps, so the two clash picks are removed first.
psql "$SEED_DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL' || rc=1
UPDATE festival_profiles
   SET picks_json = picks_json - 'demo-moonlit-orchard-ninth-floor-collective' - 'demo-moonlit-orchard-cobalt-pantry', updated_at = now()
 WHERE id = 'demo-profile-shots';
DELETE FROM festival_profile_picks
 WHERE profile_id = 'demo-profile-shots'
   AND set_id IN ('demo-moonlit-orchard-ninth-floor-collective', 'demo-moonlit-orchard-cobalt-pantry');
SQL
xcrun simctl terminate "$UDID" us.festie.app || true
link festie://cards 'Set priority for Ninth Floor Collective' || rc=1
record beat-1 store-android/beat-1.yaml
flow store-shot-timeline.yaml || rc=1
record beat-2 store-android/beat-2.yaml
link festie://crew-plan 'Meet up.*' || rc=1
record beat-3 store-android/beat-3.yaml
device_fix
flow store-android/map-open.yaml || rc=1
record beat-4 store-android/hold.yaml -e WAIT='.*'
device_fix
# The set link can take a minute to open, so it opens before the recording starts.
link festie://set/demo-moonlit-orchard-ninth-floor-collective 'Your pick' || rc=1
record beat-5 store-android/beat-5.yaml

kill "$dots_pid" 2>/dev/null
echo "Crew position posts:"
tail -n 5 "$ROOT/crew-dots.log"

# Maestro writes the typed password into its logs. Keep only its pictures.
find "$DEBUG" -type f ! -name '*.png' -delete
exit "$rc"
