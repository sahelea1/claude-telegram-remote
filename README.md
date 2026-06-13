# Claude Telegram Remote

A production-shaped Telegram remote-control bridge for Claude Code sessions.

It does **not** screen-scrape an existing terminal TUI. It uses the Claude Agent SDK stream, which is the reliable way to observe session metadata, text, tool activity, subagent task events, slash commands, plugin/skill/agent inventory, and token/cost usage.

## What this gives you

- Telegram bot frontend for a Claude Code / Claude Agent SDK session.
- Interactive setup: asks for the Telegram bot token, waits for `/start`, auto-detects user ID and chat ID, then writes `.env`.
- Multi-turn session continuity through captured `session_id` + SDK `resume`.
- Persistent local state in `.claude-telegram-remote/state.json`, so session ID, command list, usage totals and metadata survive restarts.
- Dynamic slash-command sync from Claude's `system/init.slash_commands` into Telegram bot commands.
- Direct slash pass-through: typing `/compact`, `/effort high`, `/plugin:skill-name` etc. is forwarded to Claude.
- Safe Telegram aliases for commands that cannot be represented as Telegram bot commands.
- Inline command picker via `/commands`.
- Thinking/activity spinner, first-token and writing/tool status updates.
- Requests summarized thinking via `thinking: { type: "adaptive", display: "summarized" }` when supported.
- Subagent/task visibility through `task_started`, `task_progress`, `task_notification` and forwarded subagent text.
- Token/cost accounting from assistant `usage`, result `total_cost_usd`, and subtask usage events.
- Optional plugin loading through `CLAUDE_PLUGIN_DIRS`.
- Hard allowlist for Telegram user IDs and optional single-chat pinning.
- Guard against accidental `bypassPermissions` unless explicitly enabled.
- `doctor` command/script for quick runtime checks.

## Requirements

- Node.js 20+
- A Telegram bot token from `@BotFather`
- Claude authentication or environment compatible with the Claude Agent SDK

The SDK package may bundle a Claude Code binary for supported platforms. If your package manager skips optional dependencies or you want to force an installed binary, set `CLAUDE_PATH=/path/to/claude`.

## Fast install

```bash
unzip claude-telegram-remote.zip
cd claude-telegram-remote
npm install
npm run setup
npm run build
npm run doctor
npm start
```

During setup:

1. Paste your token from `@BotFather`.
2. The setup script verifies the token.
3. Send `/start` to the bot in Telegram.
4. The script detects `user_id` and `chat_id` via Telegram `getUpdates`.
5. It writes `.env` with `TELEGRAM_BOT_TOKEN`, `ALLOWED_TELEGRAM_USER_IDS`, `TELEGRAM_CHAT_ID`, and Claude settings.

## Minimal `.env`

```bash
TELEGRAM_BOT_TOKEN=123456:replace_me
ALLOWED_TELEGRAM_USER_IDS=123456789
TELEGRAM_CHAT_ID=123456789
CLAUDE_PROJECT_DIR=/path/to/your/project
CLAUDE_PERMISSION_MODE=default
CLAUDE_MAX_TURNS=30
CLAUDE_EFFORT=medium
```

## Commands in Telegram

- `/status` — shows cwd, current session ID, model, permission mode, queue, tokens, known plugins/agents/tools.
- `/commands` — shows the current Claude slash-command list and inline buttons.
- `/new` — drops the tracked SDK `session_id`; the next prompt starts a new Claude session.
- `/cancel` — clears local queued prompts. Already-running SDK calls cannot be force-stopped from Telegram in this version.
- `/doctor` — shows bot/chat/project/plugin diagnostics.
- `/help` — short help.

Any other text is sent to Claude. Any real Claude slash command can be typed directly and is passed through.

## Plugin loading

To expose slash commands, skills and subagents from local plugins in the bridge session:

```bash
CLAUDE_PLUGIN_DIRS=/path/to/plugin1,/path/to/plugin2
```

The path should point to each plugin root directory. The bridge also uses Claude setting sources `user`, `project`, and `local`.

## Running as a service

Copy the repo to `/opt/claude-telegram-remote`, run setup/build there, then adapt the example unit:

```bash
sudo cp systemd/claude-telegram-remote.service.example /etc/systemd/system/claude-telegram-remote.service
sudo systemctl daemon-reload
sudo systemctl enable --now claude-telegram-remote
journalctl -u claude-telegram-remote -f
```

## Claude Code plugin shape

This repository is also shaped as a Claude Code plugin:

```text
.claude-plugin/plugin.json
skills/telegram-remote/SKILL.md
```

Load it locally while developing:

```bash
claude --plugin-dir .
```

Then invoke `/telegram-remote` for setup reminders. The actual Telegram bridge must still run as a separate Node process because long polling is a daemon-style service.

## Security notes

Do not run this as an unauthenticated public bot. Telegram becomes a remote execution surface for your Claude Code environment.

Recommended defaults:

```bash
CLAUDE_PERMISSION_MODE=default
CLAUDE_ALLOW_DANGEROUSLY_SKIP_PERMISSIONS=0
```

Only use `bypassPermissions` in an isolated VM/container and set:

```bash
CLAUDE_PERMISSION_MODE=bypassPermissions
CLAUDE_ALLOW_DANGEROUSLY_SKIP_PERMISSIONS=1
```

## Message modes

```bash
MESSAGE_MODE=compact   # fewer tool/input details
MESSAGE_MODE=balanced  # default
MESSAGE_MODE=verbose   # emits more raw result/debug blocks
```

## Known limits

- Telegram cannot display arbitrary dynamic slash autocomplete exactly like Claude Code's terminal UI. The bridge syncs Telegram bot command aliases and offers `/commands` inline buttons, while direct Claude slash commands still work.
- This is an SDK-fronted Claude Code session, not a live mirror of an already-open terminal TUI. A true PTY/tmux mirror would need a separate capture layer and would lose structured SDK events such as `slash_commands`, subagent progress and token usage.
- Thinking content depends on model support and policy. The bridge requests summarized thinking, not hidden/private chain-of-thought.
- Telegram callback data is limited, so inline command buttons use numeric indexes and the live registry instead of embedding full slash commands.
