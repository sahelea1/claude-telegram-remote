# Changelog

## 0.2.0 (2026-06-13)

- Initial public release.
- Telegram bot frontend for Claude Agent SDK sessions.
- Interactive setup with token verification and auto-detection.
- Multi-turn session continuity via `session_id` + SDK `resume`.
- Persistent local state in `.claude-telegram-remote/state.json`.
- Dynamic slash-command sync from Claude into Telegram bot commands.
- Direct slash pass-through and inline command picker.
- Thinking/activity spinner, token/cost accounting.
- Subagent/task visibility.
- Optional plugin loading via `CLAUDE_PLUGIN_DIRS`.
- Hard allowlist for Telegram user IDs and optional single-chat pinning.
- `doctor` command for runtime diagnostics.
- Claude Code plugin shape (`.claude-plugin/plugin.json` + skill).
