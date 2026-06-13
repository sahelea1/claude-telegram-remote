import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';

export type PermissionMode = 'default' | 'acceptEdits' | 'bypassPermissions' | 'plan' | 'dontAsk' | 'auto';
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export type MessageMode = 'compact' | 'balanced' | 'verbose';

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable ${name}. Run: npm run setup`);
  return value;
}

function optionalNumber(name: string): number | undefined {
  const value = process.env[name]?.trim();
  if (!value) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
}

function optionalInt(name: string): number | undefined {
  const n = optionalNumber(name);
  if (n == null) return undefined;
  if (!Number.isInteger(n)) throw new Error(`${name} must be an integer`);
  return n;
}

function splitList(value: string | undefined): string[] {
  return (value ?? '').split(',').map((x) => x.trim()).filter(Boolean);
}

function parseIdSet(name: string, requiredField: boolean): Set<number> {
  const raw = requiredField ? required(name) : process.env[name]?.trim() || '';
  const ids = raw.split(',').map((x) => x.trim()).filter(Boolean).map(Number);
  if (requiredField && !ids.length) throw new Error(`${name} must not be empty`);
  if (ids.some((x) => !Number.isSafeInteger(x))) throw new Error(`${name} must be a comma-separated list of numeric Telegram IDs`);
  return new Set(ids);
}

const projectDir = path.resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd());
if (!fs.existsSync(projectDir)) throw new Error(`CLAUDE_PROJECT_DIR does not exist: ${projectDir}`);

const permissionMode = (process.env.CLAUDE_PERMISSION_MODE?.trim() || 'default') as PermissionMode;
const allowDangerouslySkipPermissions = /^(1|true|yes)$/i.test(process.env.CLAUDE_ALLOW_DANGEROUSLY_SKIP_PERMISSIONS || '');
if (permissionMode === 'bypassPermissions' && !allowDangerouslySkipPermissions) {
  throw new Error('Refusing CLAUDE_PERMISSION_MODE=bypassPermissions without CLAUDE_ALLOW_DANGEROUSLY_SKIP_PERMISSIONS=1');
}

export const config = {
  telegramToken: required('TELEGRAM_BOT_TOKEN'),
  allowedUserIds: parseIdSet('ALLOWED_TELEGRAM_USER_IDS', true),
  primaryChatId: optionalInt('TELEGRAM_CHAT_ID'),
  projectDir,
  model: process.env.CLAUDE_MODEL?.trim() || undefined,
  permissionMode,
  maxTurns: optionalInt('CLAUDE_MAX_TURNS') ?? 30,
  maxBudgetUsd: optionalNumber('CLAUDE_MAX_BUDGET_USD'),
  effort: (process.env.CLAUDE_EFFORT?.trim() || 'medium') as Effort,
  pluginDirs: splitList(process.env.CLAUDE_PLUGIN_DIRS).map((p) => path.resolve(projectDir, p)),
  claudePath: process.env.CLAUDE_PATH?.trim() || undefined,
  allowDangerouslySkipPermissions,
  stateDir: path.resolve(projectDir, process.env.STATE_DIR || '.claude-telegram-remote'),
  messageMode: (process.env.MESSAGE_MODE?.trim() || 'balanced') as MessageMode,
  statusEditIntervalMs: optionalInt('STATUS_EDIT_INTERVAL_MS') ?? 1200,
  sendQueueDelayMs: optionalInt('SEND_QUEUE_DELAY_MS') ?? 250,
};
