#!/usr/bin/env node
/*
 * Work history sync. Runs on your own PC (Task Scheduler, hourly): sends the
 * accomplishments log to Hive, which rewrites each new bullet without any
 * project, system or people names and keeps only that generic line.
 *   HIVE_URL=https://hive.flyingdoublemranch.com JOBS_SYNC_KEY=... node jobs-history-sync.mjs "C:\path\00 - Accomplishments Log.md"
 */
import { readFile } from 'node:fs/promises';

const HIVE = (process.env.HIVE_URL || 'https://hive.flyingdoublemranch.com').replace(/\/$/, '');
const KEY = process.env.JOBS_SYNC_KEY || '';
const file = process.argv[2];
if (!KEY || !file) { console.error('Set JOBS_SYNC_KEY and pass the log file path.'); process.exit(2); }

const markdown = await readFile(file, 'utf8');
const res = await fetch(`${HIVE}/api/jobs/runner/history`, { method: 'POST', headers: { 'x-runner-key': KEY, 'content-type': 'application/json' }, body: JSON.stringify({ markdown }), signal: AbortSignal.timeout(120000) });
if (!res.ok) { console.error(`Hive answered ${res.status}`); process.exit(1); }
const r = await res.json();
console.log(`[history] ${r.kept} new, ${r.skipped} skipped, ${r.already} already there`);
