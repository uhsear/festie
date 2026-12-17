#!/bin/bash
# Copyright (c) 2026 Asir Khan. All rights reserved.
# All Rights Reserved. See the LICENSE file.

# Cron Job Installation for Festie
# Prints crontab entries for health monitoring and error tracking
# Usage: bash scripts/setup-crons.sh

set -e

echo "📋 Festie Cron Job Setup"
echo "══════════════════════════════════════════════════════════════════"

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Verify cron scripts exist
if [ ! -f "$script_dir/scripts/error-rate-alert.cjs" ]; then
  echo "❌ Error: scripts/error-rate-alert.cjs not found"
  echo "   Please create this script to track error rates"
  exit 1
fi

echo ""
echo "Recommended Crontab Entries:"
echo "──────────────────────────────────────────────────────────────────"
echo ""
echo "# Health check every 5 minutes (alerts via webhook, auto-restarts after 3 fails). Not on the live crontab yet."
echo "*/5 * * * * cd $script_dir && bash scripts/health-check.sh >> logs/health-check.log 2>&1"
echo ""
echo "# Error rate alert every 5 minutes (error rate, memory, disk and /api/ready). Add the healthcheck ping from scripts/backup-cron.example."
echo "*/5 * * * * cd $script_dir && node scripts/error-rate-alert.cjs >> logs/alert.log 2>&1"
echo ""
echo "# Backup and maintenance entries: see scripts/backup-cron.example"
echo "# Deploys are manual and guarded. No cron job deploys."
echo ""
echo "──────────────────────────────────────────────────────────────────"
echo ""
echo "Installation Steps:"
echo ""
echo "1. Open your crontab editor:"
echo "   crontab -e"
echo ""
echo "2. Add the cron entries above to your crontab"
echo ""
echo "3. Create logs directory if it doesn't exist:"
echo "   mkdir -p $script_dir/logs"
echo ""
echo "4. Verify installation:"
echo "   crontab -l  # should show your new entries"
echo ""
echo "5. Monitor cron logs:"
echo "   tail -f $script_dir/logs/health-check.log"
echo "   tail -f $script_dir/logs/alert.log"
echo ""
echo "──────────────────────────────────────────────────────────────────"
echo ""
echo "🔍 Health Check (scripts/health-check.sh)"
echo "   Checks:"
echo "   • /api/health responsiveness"
echo "   • Webhook alert and PM2 restart after 3 consecutive failures"
echo ""
echo "⚠️  Error Rate Alert (scripts/error-rate-alert.cjs)"
echo "   Checks:"
echo "   • Error lines in the PM2 error log over 5 minutes (ALERT_THRESHOLD, default 10)"
echo "   • Memory per instance (ALERT_MEMORY_MB, default 600) and free disk"
echo "   • /api/ready (Redis)"
echo "   • Sends alerts through ALERT_WEBHOOK_URL"
echo ""
echo "Notes:"
echo "  • All scripts use env variables: DATABASE_URL, REDIS_URL, ALERT_WEBHOOK_URL"
echo "  • Create .env file with these variables for cron to work properly"
echo "  • Ensure cron user has permission to: restart PM2, read .env, write logs"
echo "  • Log rotation: install logrotate.d/festie.conf (see its header); PM2 logs use pm2-logrotate"
echo ""
