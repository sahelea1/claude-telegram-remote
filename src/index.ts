#!/usr/bin/env node
import { Telegraf, Markup } from 'telegraf';
import { message } from 'telegraf/filters';
import { config } from './config.js';
import { TelegramRenderer } from './telegram-renderer.js';
import { CommandRegistry } from './command-sync.js';
import { ClaudeSession } from './claude-session.js';
import { StateStore } from './state.js';
import { htmlEscape, truncate } from './util.js';

const bot = new Telegraf(config.telegramToken);
const registry = new CommandRegistry(bot);
const store = new StateStore();
const sessions = new Map<number, ClaudeSession>();

function isAllowed(ctx: any): boolean {
  const userId = ctx.from?.id;
  const chatId = ctx.chat?.id;
  if (typeof userId !== 'number' || !config.allowedUserIds.has(userId)) return false;
  if (config.primaryChatId != null && chatId !== config.primaryChatId) return false;
  return true;
}

function getSession(chatId: number): ClaudeSession {
  let s = sessions.get(chatId);
  if (!s) {
    const renderer = new TelegramRenderer(bot, chatId);
    s = new ClaudeSession(chatId, renderer, registry, store);
    sessions.set(chatId, s);
  }
  return s;
}

bot.catch((err, ctx) => {
  console.error('Unhandled bot error', err);
  if (ctx.chat?.id) void ctx.replyWithHTML(`❌ <b>Bot error</b>\n<pre>${htmlEscape(err instanceof Error ? err.message : String(err))}</pre>`).catch(() => undefined);
});

bot.use(async (ctx, next) => {
  if (!isAllowed(ctx)) {
    console.warn(`Denied Telegram user=${ctx.from?.id} username=${ctx.from?.username ?? ''} chat=${ctx.chat?.id}`);
    if (ctx.chat?.id) await ctx.reply('Denied. This Claude bridge is restricted to the configured Telegram user/chat ID.').catch(() => undefined);
    return;
  }
  return next();
});

bot.start(async (ctx) => {
  await ctx.replyWithHTML([
    '<b>Claude Telegram Remote</b>',
    'Send any message to run it in the Claude Code SDK session.',
    'Send a Claude slash command directly, e.g. <code>/compact</code>, or use /commands after the first Claude init.',
    '',
    '<b>Bridge commands</b>',
    '/status — session, cwd, tokens, plugins',
    '/commands — Claude slash-command list + buttons',
    '/new — forget current SDK session id and start fresh on next message',
    '/cancel — clear local queued prompts',
    '/doctor — quick runtime diagnostics',
  ].join('\n'));
});

bot.command('help', async (ctx) => {
  await ctx.replyWithHTML([
    '<b>Usage</b>',
    '• Normal text is sent to Claude Code through the Agent SDK.',
    '• Claude slash commands can be typed directly, e.g. <code>/effort high</code>.',
    '• Telegram autocomplete is synced from the latest Claude <code>system/init.slash_commands</code>.',
    '• Plugin commands with <code>:</code> or <code>-</code> get safe Telegram aliases, but the real slash command still works if you type it directly.',
    '• Thinking/activity/tool/subagent progress appears as editable status messages plus important event messages.',
  ].join('\n'));
});

bot.command('status', async (ctx) => {
  await ctx.replyWithHTML(getSession(ctx.chat.id).getStatus());
});

bot.command('doctor', async (ctx) => {
  const me = await bot.telegram.getMe();
  await ctx.replyWithHTML([
    '<b>Doctor</b>',
    `bot: <code>@${htmlEscape(me.username)}</code>`,
    `chat: <code>${ctx.chat.id}</code> user: <code>${ctx.from.id}</code>`,
    `project: <code>${htmlEscape(config.projectDir)}</code>`,
    `primary chat match: <code>${config.primaryChatId == null ? 'not pinned' : config.primaryChatId === ctx.chat.id}</code>`,
    `allowed user: <code>${config.allowedUserIds.has(ctx.from.id)}</code>`,
    `plugins: <code>${htmlEscape(config.pluginDirs.join(', ') || 'none')}</code>`,
  ].join('\n'));
});

bot.command('new', async (ctx) => {
  getSession(ctx.chat.id).reset();
  await ctx.reply('Fresh session state created. Your next message will start a new Claude SDK session.');
});

bot.command('cancel', async (ctx) => {
  const n = getSession(ctx.chat.id).cancelQueued();
  await ctx.reply(`Cancelled ${n} queued prompt(s). Already-running SDK calls cannot be force-stopped from Telegram in this version.`);
});

bot.command('commands', async (ctx) => {
  const infos = registry.infos;
  if (!infos.length) {
    await ctx.replyWithHTML('No Claude commands synced yet. Send a normal prompt first so Claude emits the session init message.');
    return;
  }
  const rows = infos.slice(0, 48).map((info, i) => [Markup.button.callback(info.command, `cmd:${i}`)]);
  const text = `<b>${infos.length} Claude commands</b>\n` + infos.map((c) => `<code>${htmlEscape(c.command)}</code> → <code>/${htmlEscape(c.alias)}</code>`).join('\n');
  await ctx.replyWithHTML(truncate(text, 3800), Markup.inlineKeyboard(rows));
});

bot.action(/^cmd:(\d+)$/, async (ctx) => {
  const index = Number(ctx.match[1]);
  const cmd = registry.commands[index];
  if (!cmd) {
    await ctx.answerCbQuery('Command no longer exists');
    return;
  }
  await ctx.answerCbQuery(`Sending ${cmd}`);
  await getSession(ctx.chat!.id).ask(cmd);
});

bot.on(message('text'), async (ctx) => {
  const text = ctx.message.text.trim();
  if (!text) return;
  const first = text.split(/\s+/, 1)[0] || '';
  const alias = first.startsWith('/') ? registry.resolveTelegramCommand(first) : undefined;
  const prompt = alias ? `${alias}${text.slice(first.length)}` : text;

  try {
    await getSession(ctx.chat.id).ask(prompt);
  } catch (e) {
    if (e instanceof Error && e.message === 'Cancelled by user') return;
    const err = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    await ctx.replyWithHTML(`❌ <b>Bridge error</b>\n<pre>${htmlEscape(err)}</pre>`);
    console.error(e);
  }
});

process.once('SIGINT', () => void bot.stop('SIGINT'));
process.once('SIGTERM', () => void bot.stop('SIGTERM'));

await registry.publishBaseCommands();
console.log(`Claude Telegram Remote starting in ${config.projectDir}`);
if (config.primaryChatId) console.log(`Pinned Telegram chat: ${config.primaryChatId}`);
await bot.launch({ dropPendingUpdates: true });
console.log('Telegram bot is running.');
