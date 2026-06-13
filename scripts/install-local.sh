#!/usr/bin/env bash
set -euo pipefail
npm install
npm run build
npm link
printf '\nInstalled. Run setup with: claude-telegram-remote-setup\nStart with: claude-telegram-remote\n'
