#!/usr/bin/env node
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { config } from './config.js';

async function main(): Promise<void> {
  console.log('Claude Telegram Remote doctor\n');
  console.log(`Project dir: ${config.projectDir} ${fs.existsSync(config.projectDir) ? 'OK' : 'MISSING'}`);
  console.log(`State dir: ${config.stateDir}`);
  console.log(`Permission: ${config.permissionMode}`);
  console.log(`Allowed users: ${[...config.allowedUserIds].join(', ')}`);
  console.log(`Pinned chat: ${config.primaryChatId ?? 'not pinned'}`);
  console.log(`Plugin dirs: ${config.pluginDirs.join(', ') || 'none'}`);
  for (const dir of config.pluginDirs) console.log(`  ${dir}: ${fs.existsSync(dir) ? 'OK' : 'MISSING'}`);

  const meRes = await fetch(`https://api.telegram.org/bot${config.telegramToken}/getMe`);
  const me = await meRes.json() as any;
  if (!me.ok) throw new Error(`Telegram getMe failed: ${JSON.stringify(me)}`);
  console.log(`Telegram bot: @${me.result.username} OK`);

  const claude = config.claudePath || 'claude';
  const v = spawnSync(claude, ['--version'], { encoding: 'utf8' });
  if (v.error) console.log(`Claude executable check: ${v.error.message} (SDK package may still provide its bundled binary)`);
  else console.log(`Claude executable: ${(v.stdout || v.stderr).trim() || 'OK'}`);

  console.log('\nDoctor completed.');
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
