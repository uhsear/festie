#!/usr/bin/env bash
# Shared by the backup scripts (source it, do not run it): the database password, the GPG passphrase and
# the encrypt and decrypt steps for on-host dumps. The flags are the ones scripts/backup-offsite-git.sh used
# for the off-site copy before on-host dumps were encrypted: symmetric AES256, passphrase on fd 3.
# The passphrase is BACKUP_GPG_PASSPHRASE. Neither secret ever appears on a command line.

# url_password <database URL>: print its decoded password, or nothing when the URL cannot be parsed.
# WHATWG URL parsing handles '@' and ':' in the password; decode percent-escapes.
url_password() {
  DB_URL="$1" node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DB_URL).password))' 2>/dev/null || true
}

# load_pg_password <repo root>: keep PGPASSWORD from the environment, else take it from DATABASE_URL
# (environment, then <repo root>/.env). Exits the calling script when neither gives a password.
load_pg_password() {
  if [ -z "${PGPASSWORD:-}" ]; then
    local db_url="${DATABASE_URL:-}"
    if [ -z "$db_url" ] && [ -f "$1/.env" ]; then
      db_url="$(grep '^DATABASE_URL=' "$1/.env" | head -n1 | cut -d= -f2- || true)"
    fi
    [ -z "$db_url" ] || PGPASSWORD="$(url_password "$db_url")"
  fi
  export PGPASSWORD="${PGPASSWORD:?Could not resolve database password from DATABASE_URL, PGPASSWORD, or .env}"
}

# load_backup_passphrase <repo root>: keep BACKUP_GPG_PASSPHRASE from the environment, else read it from
# <repo root>/.env the way backup-offsite-git.sh does (a sourced file, so quoting behaves the same).
load_backup_passphrase() {
  if [ -z "${BACKUP_GPG_PASSPHRASE:-}" ] && [ -f "$1/.env" ]; then
    BACKUP_GPG_PASSPHRASE="$( (source "$1/.env" 2>/dev/null; printf '%s' "${BACKUP_GPG_PASSPHRASE:-}") )" || true
  fi
  export BACKUP_GPG_PASSPHRASE="${BACKUP_GPG_PASSPHRASE:-}"
}

# backup_encrypt <plain file> <encrypted file>. fd 9 (the backup lock) is closed for gpg so a
# gpg-agent that outlives the run cannot hold the lock.
backup_encrypt() {
  gpg --batch --yes --quiet --pinentry-mode loopback --no-symkey-cache --symmetric --cipher-algo AES256 \
    --passphrase-fd 3 --output "$2" "$1" 3<<<"$BACKUP_GPG_PASSPHRASE" 9>&-
}

# backup_decrypt <encrypted file> <plain file>
backup_decrypt() {
  gpg --batch --yes --quiet --pinentry-mode loopback --no-symkey-cache --passphrase-fd 3 \
    --output "$2" --decrypt "$1" 3<<<"$BACKUP_GPG_PASSPHRASE" 9>&-
}
