---
name: telegram-remote
description: Start or configure the Claude Telegram Remote bridge for observing and controlling Claude Code sessions from Telegram.
user-invocable: true
---

# Telegram Remote Bridge

Use this skill when the user wants to expose a Claude Code / Claude Agent SDK session through Telegram.

The bridge is implemented by the package command `claude-telegram-remote`. It runs a Telegram bot and a Claude Agent SDK session in the selected project directory. It forwards assistant text, thinking summaries, tool-use progress, subagent task events, token/cost usage, and slash-command metadata to Telegram.

Recommended local setup:

```bash
npm install
npm run setup
npm run build
npm run doctor
npm start
```

Security checklist before launch:

1. Set `ALLOWED_TELEGRAM_USER_IDS`; never run the bot open to all Telegram users.
2. Prefer setting `TELEGRAM_CHAT_ID` to pin the bot to one private chat or group.
3. Keep `CLAUDE_PERMISSION_MODE=default` or `acceptEdits` unless you fully trust the chat and host.
4. Only use `bypassPermissions` together with `CLAUDE_ALLOW_DANGEROUSLY_SKIP_PERMISSIONS=1` in isolated VMs/containers.
5. Run inside the project directory whose Claude settings/plugins/subagents should be visible.
6. Use `/status` and `/doctor` in Telegram to verify cwd, session id, commands, plugins, and model.
