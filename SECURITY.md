# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in claude-telegram-remote, please report it privately by emailing the maintainer. Do not open a public issue.

## Security Model

This bridge exposes a Claude Code session through Telegram. Treat it as a remote execution surface.

### Required Safeguards

1. **Always set `ALLOWED_TELEGRAM_USER_IDS`** — never run the bot open to all Telegram users.
2. **Pin `TELEGRAM_CHAT_ID`** to a single private chat or group.
3. **Keep `CLAUDE_PERMISSION_MODE=default`** or `acceptEdits` unless you fully trust the chat and host.
4. **Only use `bypassPermissions`** together with `CLAUDE_ALLOW_DANGEROUSLY_SKIP_PERMISSIONS=1` in isolated VMs/containers.

### Environment Variables

Never commit `.env` files. The `.env.example` file documents required variables without real values.

### Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 0.2.x   | Yes (current)      |
