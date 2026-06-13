import type { Telegraf } from 'telegraf';
import { config } from './config.js';
import { chunks, htmlEscape, sleep, truncate } from './util.js';

type Bot = Telegraf<any>;

type SendJob = { text: string; resolve: () => void; reject: (e: unknown) => void };

export class TelegramRenderer {
  private statusMessageId?: number;
  private lastStatus = '';
  private spinnerTimer?: NodeJS.Timeout;
  private spinnerIndex = 0;
  private readonly frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  private lastStatusEdit = 0;
  private sendQueue: SendJob[] = [];
  private sending = false;

  constructor(private bot: Bot, private chatId: number) {}

  async send(text: string): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.sendQueue.push({ text, resolve, reject });
      void this.drainSends();
    });
  }

  private async drainSends(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    try {
      while (this.sendQueue.length) {
        const job = this.sendQueue.shift()!;
        try {
          for (const part of chunks(job.text)) {
            await this.bot.telegram.sendMessage(this.chatId, part, {
              parse_mode: 'HTML',
              link_preview_options: { is_disabled: true },
            });
            await sleep(config.sendQueueDelayMs);
          }
          job.resolve();
        } catch (e) {
          job.reject(e);
        }
      }
    } finally {
      this.sending = false;
    }
  }

  async code(title: string, body: string): Promise<void> {
    await this.send(`<b>${htmlEscape(title)}</b>\n<pre>${htmlEscape(truncate(body, 3600))}</pre>`);
  }

  async status(text: string, force = false): Promise<void> {
    const body = truncate(text, 1000);
    this.lastStatus = body;
    const now = Date.now();
    if (!force && now - this.lastStatusEdit < config.statusEditIntervalMs) return;
    this.lastStatusEdit = now;

    if (!this.statusMessageId) {
      const msg = await this.bot.telegram.sendMessage(this.chatId, body, { parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
      this.statusMessageId = msg.message_id;
      return;
    }
    try {
      await this.bot.telegram.editMessageText(this.chatId, this.statusMessageId, undefined, body, { parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
    } catch {
      try {
        const msg = await this.bot.telegram.sendMessage(this.chatId, body, { parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
        this.statusMessageId = msg.message_id;
      } catch {
        // Avoid recursive error loops from status updates.
      }
    }
  }

  startSpinner(label: string): void {
    this.stopSpinner();
    this.spinnerTimer = setInterval(() => {
      const frame = this.frames[this.spinnerIndex++ % this.frames.length];
      void this.status(`${frame} <b>${htmlEscape(label)}</b>\n${this.lastStatus || 'Claude is working…'}`);
    }, 1400);
  }

  stopSpinner(): void {
    if (this.spinnerTimer) clearInterval(this.spinnerTimer);
    this.spinnerTimer = undefined;
  }
}
