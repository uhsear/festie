#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────
# backup-festival-hourly.sh -- hourly dump plus off-site push during a festival
#
# Runs only while the flag file ~/.festie-festival-mode exists; otherwise it
# exits 0 at once. Install the line permanently and toggle with the flag:
#   20 * * * * cd $APP_DIR && bash scripts/backup-festival-hourly.sh >> logs/backup-festival.log 2>&1
# (minute 20 stays clear of the 0 */6 dump and the 01:30 off-site push)
#
# Needs backup-pg.sh and backup-offsite-git.sh from the same checkout: the weekly-file
# fix (one _weekly file per Sunday, so WEEKLY_KEEP does not prune older weeklies), the
# tiered off-site retention (scripts/lib/backup-retention.cjs), exit 75 and
# BACKUP_LOCK_WAIT. All are in the repo now. Deploy the current checkout before you
# create the flag.
#
# Runs backup-pg.sh, then backup-offsite-git.sh, each with BACKUP_LOCK_WAIT=0.
# Exit 75 from either script means another backup holds the lock: this
# wrapper logs a skip and exits 0. It takes no lock of its own, so it
# cannot deadlock the scripts it calls. Any other failure exits with that code.
# ─────────────────────────────────────────────────────────────────────
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
FLAG="$HOME/.festie-festival-mode"

log() { printf '[%s] %s\n' "$(date -Iseconds)" "$*"; }

[ -f "$FLAG" ] || exit 0

final_rc=0
for step in backup-pg.sh backup-offsite-git.sh; do
  BACKUP_LOCK_WAIT=0 bash "$SCRIPT_DIR/$step"
  rc=$?
  if [ "$rc" -eq 75 ]; then
    log "SKIP: $step reports another backup is running (exit 75)"
    exit 0
  fi
  if [ "$rc" -eq 76 ]; then
    # backup-pg.sh: the dump is good, only the avatar archive failed. Still push the dump.
    log "WARNING: $step exited 76 (avatar archive failed); continuing"
    final_rc=76
  elif [ "$rc" -ne 0 ]; then
    log "ERROR: $step exited $rc"
    exit "$rc"
  fi
done
log "Festival hourly backup complete"
exit "$final_rc"
