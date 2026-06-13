import path from 'node:path';
import { config } from './config.js';
import { atomicWriteJson, readJsonFile } from './util.js';

export type UsageTotals = {
  input: number;
  output: number;
  cacheRead: number;
  cacheCreate: number;
  costUsd: number;
  taskTokens: number;
};

export type ChatState = {
  chatId: number;
  sessionId?: string;
  turn: number;
  usage: UsageTotals;
  commands: string[];
  lastInit?: Record<string, unknown>;
  updatedAt: string;
};

export type PersistedState = {
  version: 1;
  chats: Record<string, ChatState>;
};

const emptyUsage = (): UsageTotals => ({ input: 0, output: 0, cacheRead: 0, cacheCreate: 0, costUsd: 0, taskTokens: 0 });
const stateFile = path.join(config.stateDir, 'state.json');

export class StateStore {
  private state: PersistedState = readJsonFile<PersistedState>(stateFile, { version: 1, chats: {} });

  getChat(chatId: number): ChatState {
    const key = String(chatId);
    const existing = this.state.chats[key];
    if (existing) return existing;
    const created: ChatState = { chatId, turn: 0, usage: emptyUsage(), commands: [], updatedAt: new Date().toISOString() };
    this.state.chats[key] = created;
    this.save();
    return created;
  }

  updateChat(chatId: number, updater: (state: ChatState) => void): ChatState {
    const chat = this.getChat(chatId);
    updater(chat);
    chat.updatedAt = new Date().toISOString();
    this.save();
    return chat;
  }

  resetChat(chatId: number): ChatState {
    return this.updateChat(chatId, (chat) => {
      chat.sessionId = undefined;
      chat.turn = 0;
      chat.usage = emptyUsage();
      chat.lastInit = undefined;
    });
  }

  private save(): void {
    atomicWriteJson(stateFile, this.state);
  }
}
