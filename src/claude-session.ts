import { query, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { TelegramRenderer } from './telegram-renderer.js';
import { asRecord, htmlEscape, nowIso, truncate } from './util.js';
import { config } from './config.js';
import type { CommandRegistry } from './command-sync.js';
import type { StateStore, ChatState, UsageTotals } from './state.js';

type QueueJob = { prompt: string; resolve: () => void; reject: (e: unknown) => void };

function usageLine(usage: UsageTotals): string {
  return `in=${usage.input} out=${usage.output} cache_read=${usage.cacheRead} cache_create=${usage.cacheCreate} task=${usage.taskTokens}`;
}

export class ClaudeSession {
  private busy = false;
  private queue: QueueJob[] = [];

  constructor(
    private chatId: number,
    private renderer: TelegramRenderer,
    private registry: CommandRegistry,
    private store: StateStore,
  ) {
    const state = this.store.getChat(chatId);
    if (state.commands.length) this.registry.setFromState(state.commands);
  }

  reset(): void {
    this.store.resetChat(this.chatId);
  }

  cancelQueued(): number {
    const n = this.queue.length;
    for (const job of this.queue.splice(0)) job.reject(new Error('Cancelled by user'));
    return n;
  }

  private get state(): ChatState {
    return this.store.getChat(this.chatId);
  }

  getStatus(): string {
    const state = this.state;
    const init = state.lastInit ?? {};
    const tools = Array.isArray(init.tools) ? init.tools.length : 0;
    const skills = Array.isArray(init.skills) ? init.skills.length : 0;
    const agents = Array.isArray(init.agents) ? init.agents.join(', ') : 'n/a';
    const plugins = Array.isArray(init.plugins) ? init.plugins.map((p: any) => p?.name ?? p).filter(Boolean).join(', ') : 'n/a';
    return [
      '<b>Claude Telegram Remote</b>',
      `time: <code>${nowIso()}</code>`,
      `cwd: <code>${htmlEscape(config.projectDir)}</code>`,
      `session: <code>${htmlEscape(state.sessionId || 'not started')}</code>`,
      `busy: <code>${this.busy}</code> queue: <code>${this.queue.length}</code> turn: <code>${state.turn}</code>`,
      `model: <code>${htmlEscape(String(init.model || config.model || 'default'))}</code>`,
      `permission: <code>${htmlEscape(config.permissionMode)}</code> effort: <code>${htmlEscape(config.effort)}</code>`,
      `commands: <code>${this.registry.commands.length}</code> tools: <code>${tools}</code> skills: <code>${skills}</code>`,
      `agents: <code>${htmlEscape(agents || 'none')}</code>`,
      `plugins: <code>${htmlEscape(plugins || 'none')}</code>`,
      `tokens: <code>${usageLine(state.usage)}</code>`,
      `cost_est: <code>$${state.usage.costUsd.toFixed(4)}</code>`,
    ].join('\n');
  }

  async ask(prompt: string): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.queue.push({ prompt, resolve, reject });
      void this.drain();
    });
  }

  private async drain(): Promise<void> {
    if (this.busy) return;
    const job = this.queue.shift();
    if (!job) return;
    this.busy = true;
    try {
      await this.runTurn(job.prompt);
      job.resolve();
    } catch (e) {
      job.reject(e);
    } finally {
      this.busy = false;
      if (this.queue.length) void this.drain();
    }
  }

  private buildOptions() {
    const state = this.state;
    return {
      cwd: config.projectDir,
      resume: state.sessionId,
      model: config.model,
      maxTurns: config.maxTurns,
      maxBudgetUsd: config.maxBudgetUsd,
      effort: config.effort,
      permissionMode: config.permissionMode,
      allowDangerouslySkipPermissions: config.allowDangerouslySkipPermissions,
      includePartialMessages: true,
      includeHookEvents: true,
      forwardSubagentText: true,
      agentProgressSummaries: true,
      settingSources: ['user', 'project', 'local'],
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      thinking: { type: 'adaptive', display: 'summarized' },
      pathToClaudeCodeExecutable: config.claudePath,
      plugins: config.pluginDirs.map((p) => ({ type: 'local', path: p })),
    } as any;
  }

  private async runTurn(prompt: string): Promise<void> {
    const state = this.store.updateChat(this.chatId, (s) => { s.turn += 1; });
    await this.renderer.status(`🧠 <b>Turn ${state.turn}</b> starting Claude…\n<code>${htmlEscape(truncate(prompt, 650))}</code>`, true);
    this.renderer.startSpinner('Claude thinking / running tools');

    let emittedText = '';
    try {
      for await (const message of query({ prompt, options: this.buildOptions() }) as AsyncIterable<SDKMessage>) {
        await this.handleMessage(message, (text) => { emittedText += text; });
      }
    } finally {
      this.renderer.stopSpinner();
      await this.renderer.status(this.getStatus(), true);
    }

    if (!emittedText.trim() && config.messageMode !== 'compact') {
      await this.renderer.send('ℹ️ <i>No assistant text was emitted for this turn. Check status/tool messages above.</i>');
    }
  }

  private patchUsage(msg: any): void {
    this.store.updateChat(this.chatId, (state) => {
      const usage = msg?.message?.usage ?? msg?.usage;
      if (usage) {
        state.usage.input += Number(usage.input_tokens ?? usage.inputTokens ?? 0);
        state.usage.output += Number(usage.output_tokens ?? usage.outputTokens ?? 0);
        state.usage.cacheRead += Number(usage.cache_read_input_tokens ?? usage.cacheReadInputTokens ?? 0);
        state.usage.cacheCreate += Number(usage.cache_creation_input_tokens ?? usage.cacheCreationInputTokens ?? 0);
      }
      const modelUsage = msg?.usage ?? msg?.model_usage;
      if (modelUsage?.total_tokens) state.usage.taskTokens += Number(modelUsage.total_tokens);
      if (msg?.total_cost_usd != null) state.usage.costUsd = Number(msg.total_cost_usd);
    });
  }

  private async handleMessage(message: SDKMessage, markText: (text: string) => void): Promise<void> {
    const msg: any = message as any;
    if (msg.session_id) {
      this.store.updateChat(this.chatId, (state) => { state.sessionId = msg.session_id; });
    }
    this.patchUsage(msg);

    if (msg.type === 'system' && msg.subtype === 'init') {
      this.store.updateChat(this.chatId, (state) => {
        state.lastInit = msg;
        state.sessionId = msg.session_id || state.sessionId;
        if (Array.isArray(msg.slash_commands)) state.commands = msg.slash_commands.map((c: string) => c.startsWith('/') ? c : `/${c}`);
      });
      if (Array.isArray(msg.slash_commands)) await this.registry.updateFromClaude(msg.slash_commands);
      await this.renderer.status(`✅ <b>Claude session initialized</b>\n<code>${htmlEscape(msg.session_id)}</code>\ncommands: <code>${msg.slash_commands?.length ?? 0}</code> tools: <code>${msg.tools?.length ?? 0}</code>`, true);
      return;
    }

    if (msg.type === 'assistant') return this.renderAssistant(msg, markText);
    if (msg.type === 'stream_event') return this.renderStreamEvent(msg);

    if (msg.type === 'result') {
      if (msg.session_id) this.store.updateChat(this.chatId, (state) => { state.sessionId = msg.session_id; });
      await this.renderer.send(`🏁 <b>Done</b> subtype=<code>${htmlEscape(msg.subtype)}</code> cost=<code>$${Number(msg.total_cost_usd ?? this.state.usage.costUsd).toFixed(4)}</code> session=<code>${htmlEscape(this.state.sessionId || '')}</code>`);
      if (msg.result && config.messageMode === 'verbose') {
        markText(String(msg.result));
        await this.renderer.send(`<b>Result</b>\n${htmlEscape(String(msg.result))}`);
      }
      return;
    }

    if (msg.type === 'system' && msg.subtype === 'task_started') {
      await this.renderer.send(`🧩 <b>Subtask started</b>\n<code>${htmlEscape(msg.task_type || 'task')}</code> ${htmlEscape(msg.description || '')}`);
      return;
    }

    if (msg.type === 'system' && msg.subtype === 'task_progress') {
      this.store.updateChat(this.chatId, (state) => { state.usage.taskTokens += Number(msg.usage?.total_tokens ?? 0); });
      const summary = msg.summary ? `\n${htmlEscape(truncate(msg.summary, 500))}` : '';
      await this.renderer.status(`🧩 <b>Subtask progress</b> ${htmlEscape(msg.description || '')}\nlast tool: <code>${htmlEscape(msg.last_tool_name || 'n/a')}</code> tokens: <code>${htmlEscape(msg.usage?.total_tokens ?? 0)}</code>${summary}`);
      return;
    }

    if (msg.type === 'system' && msg.subtype === 'task_notification') {
      await this.renderer.send(`📌 <b>Task ${htmlEscape(msg.status)}</b>\n${htmlEscape(msg.summary || '')}\n<code>${htmlEscape(msg.output_file || '')}</code>`);
      return;
    }

    if (msg.type === 'system' && msg.subtype === 'commands_changed') {
      const cmds = msg.slash_commands || msg.commands || [];
      if (Array.isArray(cmds)) {
        this.store.updateChat(this.chatId, (state) => { state.commands = cmds.map((c: string) => c.startsWith('/') ? c : `/${c}`); });
        await this.registry.updateFromClaude(cmds);
      }
      await this.renderer.send(`🔁 <b>Commands changed</b> ${Array.isArray(cmds) ? cmds.length : 0} commands synced to Telegram.`);
      return;
    }

    if (msg.type === 'tool_use_summary') {
      await this.renderer.send(`🛠️ <b>Tool summary</b>\n${htmlEscape(msg.summary || '')}`);
      return;
    }

    if (msg.subtype === 'notification' || msg.type === 'notification') {
      await this.renderer.send(`🔔 <b>Notification</b>\n${htmlEscape(msg.message || msg.text || JSON.stringify(msg))}`);
      return;
    }

    if (msg.type === 'system' && ['compact_boundary', 'rate_limit', 'permission_denied', 'api_retry'].includes(String(msg.subtype))) {
      await this.renderer.code(`System: ${msg.subtype}`, JSON.stringify(msg, null, 2));
    }
  }

  private async renderAssistant(msg: any, markText: (text: string) => void): Promise<void> {
    const blocks = Array.isArray(msg.message?.content) ? msg.message.content : [];
    for (const block of blocks) {
      if (block?.type === 'text') {
        markText(block.text || '');
        await this.renderer.send(`${msg.parent_tool_use_id ? '↳ ' : ''}${htmlEscape(block.text || '')}`);
      } else if (block?.type === 'thinking') {
        await this.renderer.status(`🧠 <b>Thinking summary</b>\n${htmlEscape(truncate(block.thinking || block.text || '', 700))}`, true);
      } else if (block?.type === 'tool_use') {
        const input = block.input && config.messageMode !== 'compact' ? `\n<pre>${htmlEscape(truncate(JSON.stringify(block.input, null, 2), 1600))}</pre>` : '';
        await this.renderer.send(`🛠️ <b>Tool</b> <code>${htmlEscape(block.name)}</code>${input}`);
      } else if (config.messageMode === 'verbose') {
        await this.renderer.code(`Assistant block: ${block?.type ?? 'unknown'}`, JSON.stringify(block, null, 2));
      }
    }
  }

  private async renderStreamEvent(msg: any): Promise<void> {
    const event = asRecord(msg.event);
    const type = String(event.type || '');
    if (type === 'message_start' && msg.ttft_ms != null) {
      await this.renderer.status(`🧠 <b>First token</b> after <code>${htmlEscape(msg.ttft_ms)}ms</code>`);
      return;
    }
    if (type === 'content_block_start') {
      const block = asRecord(event.content_block);
      if (block.type === 'thinking') await this.renderer.status('🧠 <b>Thinking…</b>');
      if (block.type === 'tool_use') await this.renderer.status(`🛠️ <b>Preparing tool</b> <code>${htmlEscape(block.name)}</code>`);
      return;
    }
    if (type === 'content_block_delta') {
      const delta = asRecord(event.delta);
      if (typeof delta.thinking === 'string') await this.renderer.status(`🧠 <b>Thinking…</b>\n${htmlEscape(truncate(delta.thinking, 700))}`);
      if (typeof delta.text === 'string' && delta.text.length > 80) await this.renderer.status(`✍️ <b>Writing…</b>\n${htmlEscape(truncate(delta.text, 700))}`);
    }
  }
}
