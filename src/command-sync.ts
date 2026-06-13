import type { Telegraf } from 'telegraf';
import { stableSlug } from './util.js';

export type CommandInfo = { command: string; alias: string; description?: string };

const BUILTIN_TELEGRAM_COMMANDS = [
  { command: 'start', description: 'Start the bridge' },
  { command: 'status', description: 'Show bridge/session status' },
  { command: 'commands', description: 'List Claude slash commands' },
  { command: 'new', description: 'Start a fresh Claude session' },
  { command: 'cancel', description: 'Cancel queued local turn if possible' },
  { command: 'doctor', description: 'Run quick bridge diagnostics' },
  { command: 'help', description: 'Show help' },
];

export class CommandRegistry {
  private slashCommands: string[] = [];
  private telegramToClaude = new Map<string, string>();

  constructor(private bot: Telegraf<any>) {}

  get commands(): string[] {
    return [...this.slashCommands];
  }

  get infos(): CommandInfo[] {
    return this.slashCommands.map((command) => ({ command, alias: stableSlug(command) }));
  }

  resolveTelegramCommand(cmd: string): string | undefined {
    return this.telegramToClaude.get(cmd.replace(/^\//, ''));
  }

  setFromState(commands: string[]): void {
    const unique = [...new Set(commands.map((c) => c.startsWith('/') ? c : `/${c}`))].sort();
    this.slashCommands = unique;
    this.telegramToClaude.clear();
    for (const cmd of unique) this.telegramToClaude.set(stableSlug(cmd), cmd);
  }

  async publishBaseCommands(): Promise<void> {
    await this.bot.telegram.setMyCommands(BUILTIN_TELEGRAM_COMMANDS);
  }

  async updateFromClaude(commands: string[]): Promise<void> {
    this.setFromState(commands);
    const botCommands = this.slashCommands.slice(0, 92).map((cmd) => ({
      command: stableSlug(cmd),
      description: `Claude ${cmd}`.slice(0, 255),
    }));
    await this.bot.telegram.setMyCommands([...BUILTIN_TELEGRAM_COMMANDS, ...botCommands].slice(0, 100));
  }
}
