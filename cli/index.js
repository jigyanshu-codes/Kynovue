#!/usr/bin/env node
'use strict';

const { spawn } = require('child_process');
const path = require('path');
const store = require('./store');
const resolver = require('./resolver');
const player = require('./player');
const { runTui } = require('./ui');

async function main() {
  const args = process.argv.slice(2);
  const cmd = (args[0] || '').toLowerCase();

  if (!cmd || cmd === 'tui') {
    if (!process.stdin.isTTY) {
      console.log('Kynovue CLI commands: kynovue | kynovue login | kynovue search <query> | kynovue play <id>');
      process.exit(0);
    }
    return runTui();
  }

  if (cmd === 'login') {
    const script = path.join(__dirname, '..', 'scripts', 'refresh-cookie.js');
    const child = spawn(process.execPath, [script], { stdio: 'inherit' });
    child.on('exit', (code) => process.exit(code || 0));
    return;
  }

  if (cmd === 'search') {
    const q = args.slice(1).join(' ').trim();
    if (!q) {
      console.error('Usage: kynovue search <query>');
      process.exit(1);
    }
    const results = await resolver.search(q);
    if (results.length === 0) {
      console.log(`No results for "${q}".`);
      return;
    }
    for (const r of results) {
      console.log(`${String(r.id).padEnd(16)}  [${r.type === 't' ? 'TV  ' : 'FILM'}]  ${r.title}${r.year ? ` (${r.year})` : ''}`);
    }
    return;
  }

  if (cmd === 'play') {
    const id = String(args[1] || '').trim();
    if (!id) {
      console.error('Usage: kynovue play <id>');
      process.exit(1);
    }
    console.log(`Resolving ${id}...`);
    const details = await resolver.getTitleDetails(id);
    const playId = details.type === 't' && details.episodes?.[0]?.id ? String(details.episodes[0].id) : id;
    const result = await player.openPlayerInBrowser(playId);
    console.log(`Opened "${details.title || id}" in ${result.appWindow ? 'frameless app window' : 'browser'}: ${result.url}`);
    store.recordHistory({ id, playId, title: details.title, year: details.year, type: details.type, mode: String(playId).startsWith('tmdb-') ? 'fallback' : 'cinema' });
    return;
  }

  if (cmd === 'status') {
    const cfg = store.loadConfig();
    console.log('Mode:     ', store.hasSessionCookie(cfg) ? 'CINEMA (session saved)' : 'STANDARD (no session)');
    console.log('Player:   ', player.findAppBrowser() || 'Default system browser');
    console.log('Data dir: ', store.DATA_DIR);
    return;
  }

  console.log('Usage: kynovue [login | search <query> | play <id> | status]');
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
