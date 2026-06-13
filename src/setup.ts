#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const rl = readline.createInterface({ input, output });

async function ask(q: string, def = ''): Promise<string> {
  const suffix = def ? ` [${def}]` : '';
  const value = (await rl.question(`${q}${suffix}: `)).trim();
  return value || def;
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url);
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${text}`);
  return JSON.parse(text);
}

async function postJson(url: string, body: unknown): Promise<any> {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${text}`);
  return JSON.parse(text);
}

async function discoverChat(token: string): Promise<{ userId: number; chatId: number; username?: string }> {
  await getJson(`https://api.telegram.org/bot${token}/deleteWebhook?drop_pending_updates=true`);
  const me = await getJson(`https://api.telegram.org/bot${token}/getMe`);
  const botName = me.result?.username ? `@${me.result.username}` : 'your bot';
  console.log(`\nNow open Telegram and send /start to ${botName}.`);
  console.log('Waiting for the next incoming update...');
  let offset = 0;
  const started = Date.now();
  while (Date.now() - started < 180_000) {
    const data = await getJson(`https://api.telegram.org/bot${token}/getUpdates?timeout=25&offset=${offset}`);
    for (const update of data.result ?? []) {
      offset = Math.max(offset, Number(update.update_id) + 1);
      const msg = update.message ?? update.edited_message ?? update.callback_query?.message;
      const from = update.message?.from ?? update.callback_query?.from;
      if (msg?.chat?.id && from?.id) {
        await postJson(`https://api.telegram.org/bot${token}/sendMessage`, {
          chat_id: msg.chat.id,
          text: `Setup detected this chat. user_id=${from.id} chat_id=${msg.chat.id}`,
        }).catch(() => undefined);
        return { userId: Number(from.id), chatId: Number(msg.chat.id), username: from.username };
      }
    }
  }
  throw new Error('Timed out waiting for Telegram message. Re-run npm run setup and send /start again.');
}

function shellEscapeEnv(value: string): string {
  if (/^[A-Za-z0-9_.,:/@+=-]*$/.test(value)) return value;
  return JSON.stringify(value);
}

try {
  console.log('Claude Telegram Remote interactive setup\n');
  const token = await ask('Telegram bot token from @BotFather');
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) throw new Error('This does not look like a Telegram bot token.');
  const me = await getJson(`https://api.telegram.org/bot${token}/getMe`);
  if (!me.ok) throw new Error('Telegram token check failed.');
  console.log(`Token OK for @${me.result.username}`);

  const detected = await discoverChat(token);
  console.log(`Detected Telegram user_id=${detected.userId} chat_id=${detected.chatId}${detected.username ? ` username=@${detected.username}` : ''}`);

  const projectDir = path.resolve(await ask('Claude project directory', process.cwd()));
  if (!fs.existsSync(projectDir)) throw new Error(`Project directory does not exist: ${projectDir}`);
  const permission = await ask('Claude permission mode', 'default');
  const maxTurns = await ask('Claude max turns', '30');
  const effort = await ask('Claude effort', 'medium');
  const pluginDirs = await ask('Optional CLAUDE_PLUGIN_DIRS comma-separated', '');
  const claudePath = await ask('Optional CLAUDE_PATH', '');

  const lines = [
    `TELEGRAM_BOT_TOKEN=${shellEscapeEnv(token)}`,
    `ALLOWED_TELEGRAM_USER_IDS=${detected.userId}`,
    `TELEGRAM_CHAT_ID=${detected.chatId}`,
    `CLAUDE_PROJECT_DIR=${shellEscapeEnv(projectDir)}`,
    `CLAUDE_MODEL=`,
    `CLAUDE_PERMISSION_MODE=${shellEscapeEnv(permission)}`,
    `CLAUDE_MAX_TURNS=${shellEscapeEnv(maxTurns)}`,
    `CLAUDE_MAX_BUDGET_USD=`,
    `CLAUDE_EFFORT=${shellEscapeEnv(effort)}`,
    `CLAUDE_PLUGIN_DIRS=${shellEscapeEnv(pluginDirs)}`,
    `CLAUDE_PATH=${shellEscapeEnv(claudePath)}`,
    `STATE_DIR=.claude-telegram-remote`,
    `MESSAGE_MODE=balanced`,
    `STATUS_EDIT_INTERVAL_MS=1200`,
    `SEND_QUEUE_DELAY_MS=250`,
    `CLAUDE_ALLOW_DANGEROUSLY_SKIP_PERMISSIONS=0`,
  ];
  const envPath = path.resolve('.env');
  if (fs.existsSync(envPath)) fs.copyFileSync(envPath, `${envPath}.bak-${Date.now()}`);
  fs.writeFileSync(envPath, lines.join('\n') + '\n', { mode: 0o600 });
  console.log(`\nWrote ${envPath}`);
  console.log('Next: npm install && npm run build && npm run doctor && npm start');
} finally {
  rl.close();
}
