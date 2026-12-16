#!/usr/bin/env node
/*
 * Job Search portal runner. Runs on a box you own (not Netlify): asks Hive for
 * the next company portal to check, signs in with the saved login in a headless
 * browser, copies what the page says, and sends it back. Hive reads it and
 * moves your applications.
 *
 * It never solves a captcha or a verification-code prompt: it stops and tells
 * Hive, and Hive pings you to look yourself. It reads only; it submits nothing.
 * It never prints or saves a password.
 *
 *   HIVE_URL=https://hive.flyingdoublemranch.com JOBS_RUNNER_KEY=... node jobs-portal-runner.mjs
 */
import { chromium } from 'playwright';

const HIVE = (process.env.HIVE_URL || 'https://hive.flyingdoublemranch.com').replace(/\/$/, '');
const KEY = process.env.JOBS_RUNNER_KEY || '';
const MAX_PORTALS = Number(process.env.MAX_PORTALS || 15);
const PAUSE_MS = Number(process.env.PAUSE_MS || 20000);

if (!KEY) { console.error('Set JOBS_RUNNER_KEY.'); process.exit(2); }

const hive = async (path, init = {}) => {
  const res = await fetch(`${HIVE}/api/jobs/runner/${path}`, { ...init, headers: { 'x-runner-key': KEY, 'content-type': 'application/json' }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`Hive answered ${res.status}`);
  return res.json();
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CAPTCHA = 'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], iframe[src*="challenges.cloudflare"], #challenge-form, .g-recaptcha, .h-captcha';
const MFA = /verification code|one[- ]time (code|passcode)|two[- ]factor|authenticator app|enter the code we sent/i;
const BLOCKED = /verify (that )?you are (a )?human|are you a robot|unusual traffic|access denied/i;
const USER = 'input[type="email"], input[autocomplete="username"], input[name*="user" i], input[name*="email" i], input[id*="user" i], input[id*="email" i], input[type="text"]';

const visible = async (page, sel) => { const l = page.locator(sel).first(); return (await l.count()) && (await l.isVisible().catch(() => false)) ? l : null; };

/** Sign in (one or two steps) and return { outcome, text }. Stops at a captcha or code prompt. */
async function check(page, task) {
  await page.goto(task.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  const stuck = async () => {
    if (await page.locator(CAPTCHA).count()) return 'captcha';
    const t = await page.evaluate(() => document.body.innerText.slice(0, 4000)).catch(() => '');
    if (BLOCKED.test(t)) return 'captcha';
    if (MFA.test(t)) return 'mfa';
    return null;
  };
  let s = await stuck(); if (s) return { outcome: s };
  let pass = await visible(page, 'input[type="password"]');
  if (!pass) {
    const user = await visible(page, USER);
    if (user) {
      await user.fill(task.username);
      await user.press('Enter');
      await page.waitForTimeout(3500);
      s = await stuck(); if (s) return { outcome: s };
      pass = await visible(page, 'input[type="password"]');
    }
  }
  if (pass) {
    const user = await visible(page, USER);
    if (user && !(await user.inputValue().catch(() => ''))) await user.fill(task.username);
    await pass.fill(task.password);
    await pass.press('Enter');
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(2500);
    s = await stuck(); if (s) return { outcome: s };
    if (await visible(page, 'input[type="password"]')) return { outcome: 'login_failed' };
  } else {
    return { outcome: 'unreadable' };
  }
  // One hop to where applications are listed, if the portal has a link for it.
  const hop = page.getByRole('link', { name: /my (job )?applications|application status|candidate home|my jobs/i }).first();
  if (await hop.count()) { await hop.click({ timeout: 8000 }).catch(() => {}); await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(1500); }
  const text = (await page.evaluate(() => document.body.innerText).catch(() => '')).replace(/\s+\n/g, '\n').slice(0, 20000);
  return text.trim().length < 80 ? { outcome: 'unreadable' } : { outcome: 'ok', text };
}

const browser = await chromium.launch();
let done = 0;
try {
  for (; done < MAX_PORTALS; done += 1) {
    const { task } = await hive('next');
    if (!task) break;
    const context = await browser.newContext({ userAgent: undefined });
    const page = await context.newPage();
    let result = { outcome: 'unreadable' };
    try { result = await check(page, task); } catch (e) { console.error(`[runner] ${task.company}: ${e.name}`); }
    await context.close();
    await hive('result', { method: 'POST', body: JSON.stringify({ id: task.id, outcome: result.outcome, text: result.text || '' }) });
    console.log(`[runner] ${task.company}: ${result.outcome}`); // never the login or the page
    await sleep(PAUSE_MS);
  }
} finally {
  await browser.close();
}
console.log(`[runner] checked ${done} portal${done === 1 ? '' : 's'}`);
