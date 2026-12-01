#!/usr/bin/env bash
# Captures the Google Play screenshots and the raw preview clips on the CI emulator.
# android-store-shots.yml runs it inside the emulator-runner action, from the repo root, with the
# runner-local backend up and seeded. It talks only to that backend (through 10.0.2.2) and adb.
#
# Env: APK, SHOTS_USERNAME, SHOTS_PASSWORD, SHOTS_TIME_ZONE, SHOTS_DEVICE_CLOCK, SHOTS_DEVICE_FIX,
# SEED_DATABASE_URL.
# Output: shots/NN-name.png (raw 1080x2400 frames, 24-bit), video/beat-N.mp4 (constant 30 fps,
# cut to the beat lengths of video/storyboard.json), video/raw/beat-N.mp4 (as recorded), debug/*.png.
# The status bar shows 9:41 in every frame. The store media plan asks for the true capture time;
# the fixed clock is a deliberate change, so the frames of one run agree with each other.

set -u

: "${APK:?Set APK to the release APK path}"
: "${SHOTS_USERNAME:?Set SHOTS_USERNAME}"
: "${SHOTS_PASSWORD:?Set SHOTS_PASSWORD}"
: "${SHOTS_TIME_ZONE:?Set SHOTS_TIME_ZONE to the zone the seed printed}"
: "${SHOTS_DEVICE_CLOCK:?Set SHOTS_DEVICE_CLOCK to the 9:41 PM clock value the seed printed}"
: "${SHOTS_DEVICE_FIX:?Set SHOTS_DEVICE_FIX to the lng lat position the seed printed}"
: "${SEED_DATABASE_URL:?Set SEED_DATABASE_URL to the runner database}"

ROOT=$PWD
SHOTS=$ROOT/shots
VIDEO=$ROOT/video
RAW_VIDEO=$VIDEO/raw
DEBUG=$ROOT/debug
FLOWS=$ROOT/packages/mobile/.maestro/store-android
mkdir -p "$SHOTS" "$RAW_VIDEO" "$DEBUG"
rc=0

# One clean status bar for every frame: 9:41, full battery, full signal, no notification icons.
demo_bar() {
  adb shell settings put global sysui_demo_allowed 1
  local send="adb shell am broadcast -a com.android.systemui.demo"
  $send -e command enter >/dev/null
  $send -e command clock -e hhmm 0941 >/dev/null
  $send -e command battery -e level 100 -e plugged false -e powersave false >/dev/null
  $send -e command notifications -e visible false >/dev/null
  if [ "${1:-online}" = offline ]; then
    # The offline frame must not show full bars beside the app's offline banner.
    $send -e command network -e wifi hide -e mobile hide -e airplane show >/dev/null
  else
    $send -e command network -e airplane hide -e wifi show -e level 4 -e fully true >/dev/null
    $send -e command network -e mobile show -e datatype none -e level 4 -e fully true >/dev/null
  fi
}

# Every frame and clip starts at 9:41:00 PM festival time, so the status bar clock, the app's own
# clock and its countdowns agree. The value is never ahead of the real time (see the seed script).
freeze_clock() {
  adb shell su 0 date "$SHOTS_DEVICE_CLOCK" >/dev/null || { echo "::error::Could not set the device clock"; rc=1; }
}

# flow <file> [maestro args]: run one flow, with one retry because the hosted emulator stalls at times.
flow() {
  local file=$1 attempt
  shift
  for attempt in 1 2; do
    dismiss_anr
    if MAESTRO_CLI_NO_ANALYTICS=1 maestro test "$@" \
      --test-output-dir="$DEBUG/maestro" --debug-output="$DEBUG/maestro" --flatten-debug-output \
      "$FLOWS/$file"; then
      return 0
    fi
    adb exec-out screencap -p > "$DEBUG/failed-${file%.yaml}-$attempt.png" || true
    if [ "$attempt" = 1 ]; then
      echo "::warning::Maestro $file failed; retrying once after 15 s"
      sleep 15
      dismiss_anr
    fi
  done
  return 1
}

# The hosted emulator sometimes puts a "Pixel Launcher isn't responding" dialog over the app.
# Choose Wait, through adb: the dialog can also stop Maestro's own taps.
dismiss_anr() {
  local top
  top=$(node_top 'Wait')
  [ -z "$top" ] || { echo "Dismissing a not-responding dialog"; adb shell input tap 320 $((top + 30)); sleep 2; }
}

# node_top <pattern>: the top edge, in pixels, of the first node whose text or label matches.
node_top() {
  adb exec-out uiautomator dump /dev/tty 2>/dev/null | tr '>' '\n' \
    | grep -E "(text|content-desc)=\"$1\"" | head -n 1 | sed -E 's/.*bounds="\[[0-9]+,([0-9]+)\].*/\1/'
}

# scroll_to <pattern> <y>: drag the screen until the node's top edge is at y, within 3 pixels.
# The drag is slow, so the list does not fling, and it adds the 21 pixels a drag loses at its start.
# It runs in the left margin: a row keeps its pressed look when a drag ends on it.
scroll_to() {
  local top move from
  for _ in 1 2 3 4 5 6; do
    top=$(node_top "$1")
    [ -n "$top" ] || { sleep 3; top=$(node_top "$1"); }
    [ -n "$top" ] || break
    move=$((top - $2))
    echo "scroll_to $1: top edge at $top, target $2"
    [ "${move#-}" -le 3 ] && return 0
    [ "$move" -gt 700 ] && move=700
    [ "$move" -lt -700 ] && move=-700
    if [ "$move" -gt 0 ]; then from=1600; move=$((move + 21)); else from=800; move=$((move - 21)); fi
    adb shell input swipe 12 "$from" 12 $((from - move)) $((${move#-} * 10))
    sleep 1
  done
  echo "::error::scroll_to: could not put \"$1\" at $2 (last top edge: ${top:-not found})"
  rc=1
  return 1
}

# nudge <pattern> <pixels>: scroll the node up by that many pixels from where it is now.
nudge() {
  local top
  top=$(node_top "$1")
  [ -n "$top" ] || { echo "::error::nudge: \"$1\" is not on the screen"; rc=1; return 1; }
  scroll_to "$1" $((top - $2))
}

# shoot <name> <file> [maestro args]: run the flow, then capture the frame under the clean status bar.
shoot() {
  local name=$1 bar=online
  shift
  # The offline frame sets the clock before it cuts the network: the app times its offline switch,
  # and a clock that jumps back in between stops the switch.
  if [ "$name" = 06-offline ]; then bar=offline; else freeze_clock; fi
  if ! flow "$@"; then
    echo "::error::Shot $name failed: flow $1 did not pass"
    rc=1
    return 1
  fi
  case $name in
    # The tab bar cuts the next card under its time line, not through the digits.
    01-lineup) nudge '10[^"]*11 PM' 18 ;;
    # The festival name and the status chips leave the frame, so the Caught it button of the card
    # under the list is clear of the SOS button, and the frame ends on a whole crew row.
    05-now-next) adb exec-out screencap -p > "$DEBUG/05-now-next-top.png"; scroll_to 'NOW' 310 ;;
    # The expense row moves up, clear of the SOS button, as far as the page scrolls (42 pixels).
    # That cuts the Expenses heading under the tabs; a shorter scroll leaves the SOS button on the row.
    07-expenses) adb exec-out screencap -p > "$DEBUG/07-expenses-top.png"; adb shell input swipe 12 1600 12 1340 2600; sleep 1 ;;
    # The 11 PM hour starts the list, right under the header: no card is cut at the top.
    06-offline) scroll_to '11 PM[^"]*12 AM' 596 ;;
  esac
  demo_bar "$bar"
  sleep 2
  if [ "$name" = 06-offline ]; then
    # The app shows "Syncing" for a moment each time it retries the queued pick. Keep a frame only
    # when the offline banner was up before the capture and after it.
    for _ in $(seq 1 20); do
      if [ -n "$(node_top 'Offline, 1 change waiting')" ]; then
        adb exec-out screencap -p > "$SHOTS/$name.png"
        [ -n "$(node_top 'Offline, 1 change waiting')" ] && return 0
      fi
      sleep 3
    done
    rm -f "$SHOTS/$name.png"
    echo "::error::Shot $name failed: the offline banner did not stay up for a capture"
    rc=1
    return 1
  fi
  adb exec-out screencap -p > "$SHOTS/$name.png"
}

# record <name> <file> [maestro args]: record the screen while the flow runs.
record() {
  local name=$1 pid
  shift
  freeze_clock
  demo_bar
  adb shell screenrecord --bit-rate 20000000 --time-limit 120 "/sdcard/$name.mp4" &
  pid=$!
  sleep 2
  flow "$@" || { echo "::error::Clip $name failed: flow $1 did not pass"; rc=1; }
  sleep 1
  adb shell pkill -INT screenrecord
  wait "$pid"
  sleep 2 # screenrecord writes the moov atom after the signal
  adb pull "/sdcard/$name.mp4" "$RAW_VIDEO/$name.mp4" || { echo "::error::Clip $name was not recorded"; rc=1; }
}

link() { flow link.yaml -e LINK="$1" -e WAIT="$2"; }

# The device stands at the hero's stage, so the app measures the walk to the next set. Sent again
# before each screen that reads it: the app accepts only a recent position.
device_fix() {
  # shellcheck disable=SC2086 # two words on purpose: longitude and latitude
  adb emu geo fix $SHOTS_DEVICE_FIX >/dev/null || { echo "::error::Could not set the device position"; rc=1; }
}

adb install -r "$APK" || exit $?
adb shell pm grant us.festie.app android.permission.ACCESS_FINE_LOCATION || true
adb shell pm grant us.festie.app android.permission.POST_NOTIFICATIONS || true

# Device look: dark theme (the app follows the system), gesture navigation, the festival's time zone
# (so the app prints festival time with no zone label) and a clock the script controls.
adb shell cmd uimode night yes
adb shell settings put secure location_mode 3
device_fix
# The crew's map dots are live positions, which the server drops after two minutes. Post them for
# the whole run.
SHOTS_API_ORIGIN=http://127.0.0.1:4000 node --import tsx/esm scripts/staging/drive-demo-crew.ts > "$ROOT/crew-dots.log" 2>&1 &
dots_pid=$!
adb shell cmd overlay enable com.android.internal.systemui.navbar.gestural || true
adb shell settings put global auto_time 0
adb shell settings put global auto_time_zone 0
adb shell su 0 setprop persist.sys.timezone "$SHOTS_TIME_ZONE" || true
adb shell su 0 cmd alarm set-timezone "$SHOTS_TIME_ZONE" || true
freeze_clock
echo "Device zone: $(adb shell getprop persist.sys.timezone), device time: $(adb shell date)"
sleep 20 # the navigation change restarts the launcher; let it settle
dismiss_anr
demo_bar

if ! flow login.yaml -e SHOTS_USERNAME="$SHOTS_USERNAME" -e SHOTS_PASSWORD="$SHOTS_PASSWORD"; then
  echo "::error::Sign-in failed, so no screen can be captured"
  exit 1
fi

shoot 01-lineup lineup.yaml
shoot 02-clash link.yaml -e LINK=festie://timeline -e WAIT='Ninth Floor Collective.*'
shoot 03-crew-plan link.yaml -e LINK=festie://crew-plan -e WAIT='Meet up.*'
device_fix
shoot 04-map map.yaml # the flow rejects the empty state and the error state
adb logcat -d | grep -iE 'chromium|OfflineMap|WebGL' | tail -n 150 > "$ROOT/logcat-map.txt" || true
device_fix
shoot 05-now-next link.yaml -e LINK=festie://festival-mode -e WAIT='Now & Next.*'
shoot 07-expenses money.yaml
# A spare frame for the leave-at caption: the set screen is the one place the app prints the time.
flow leave-at.yaml && adb exec-out screencap -p > "$DEBUG/05-leave-at.png"
shoot 08-wrap wrap.yaml # the ended festival's Wrap; the flow rejects the error state

# Shot 6 goes last among the stills: it cuts the emulator's network for real.
link festie://cards 'Ninth Floor Collective.*' || rc=1
freeze_clock
adb shell svc wifi disable
adb shell svc data disable
sleep 5
shoot 06-offline offline.yaml
adb shell svc wifi enable
adb shell svc data enable
for _ in $(seq 1 30); do
  adb shell ping -c 1 -W 2 10.0.2.2 >/dev/null 2>&1 && break
  sleep 2
done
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
adb shell am force-stop us.festie.app
link festie://cards 'Set priority for Ninth Floor Collective' || rc=1
record beat-1 beat-1.yaml
link festie://timeline 'Ninth Floor Collective.*' || rc=1
record beat-2 beat-2.yaml
link festie://crew-plan 'Meet up.*' || rc=1
record beat-3 beat-3.yaml
# Beat 4 holds the whole-site map: zoomed in, the dots' pulse counts as movement longer than the
# beat. shortcut: the crew dots stand still around the meeting point, make drive-demo-crew.ts walk
# them there when the storyboard needs moving dots.
device_fix
flow map-open.yaml || rc=1
record beat-4 hold.yaml -e WAIT='.*'
device_fix
link festie://festival-mode 'Now & Next.*' || rc=1
record beat-5 hold.yaml -e WAIT='Now & Next.*'

kill "$dots_pid" 2>/dev/null
echo "Crew position posts:"
tail -n 5 "$ROOT/crew-dots.log"

# Maestro writes the typed password into its logs. Keep only its pictures.
find "$DEBUG" -type f ! -name '*.png' -delete
adb logcat -d ReactNativeJS:V AndroidRuntime:E '*:S' | tail -n 400 > "$DEBUG/logcat-rn.txt" || true
cat "$ROOT/logcat-map.txt" >> "$DEBUG/logcat-rn.txt" || true # the map WebView's console, for a map that did not load

# 24-bit frames of the right size, and constant 30 fps clips cut to their beats. See the script's header.
node scripts/store-media/android-finish.mjs --shots "$SHOTS" --raw-clips "$RAW_VIDEO" --clips "$VIDEO" || rc=1
exit "$rc"
