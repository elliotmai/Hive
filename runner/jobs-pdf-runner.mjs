#!/usr/bin/env node
/*
 * Job Search PDF maker. Runs on a box you own: asks Hive for tailored resumes
 * waiting for a PDF, compiles the .tex with LaTeX (or converts the .docx with
 * LibreOffice), and sends the PDF back. Nothing here talks to any other
 * service, and the files are deleted after each one.
 *
 * Needs: texlive (latexmk, pdflatex and the usual packages) and libreoffice-writer.
 *   HIVE_URL=https://hive.flyingdoublemranch.com JOBS_RUNNER_KEY=... node jobs-pdf-runner.mjs
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const HIVE = (process.env.HIVE_URL || 'https://hive.flyingdoublemranch.com').replace(/\/$/, '');
const KEY = process.env.JOBS_RUNNER_KEY || '';
const MAX = Number(process.env.MAX_PDFS || 10);
if (!KEY) { console.error('Set JOBS_RUNNER_KEY.'); process.exit(2); }

const hive = async (path, init = {}) => {
  const res = await fetch(`${HIVE}/api/jobs/runner/${path}`, { ...init, headers: { 'x-runner-key': KEY, 'content-type': 'application/json' }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`Hive answered ${res.status}`);
  return res.json();
};

/** The PDF bytes for one source file, or throws with a short reason. */
async function make(task, dir) {
  const src = Buffer.from(task.bytes_b64, 'base64');
  if (/tex|latex/i.test(task.mime) || /\.tex$/i.test(task.name)) {
    // \text{} is amsmath's: Overleaf shrugs at the error and still makes a PDF, a strict compile doesn't.
    let tex = src.toString('utf8');
    if (/\\text\{/.test(tex) && !/amsmath|mathtools/.test(tex)) tex = tex.replace(/(\\documentclass[^\n]*\n)/, '$1\\usepackage{amsmath}\n');
    await writeFile(join(dir, 'resume.tex'), tex);
    try {
      await run('latexmk', ['-pdf', '-interaction=nonstopmode', '-halt-on-error', '-no-shell-escape', 'resume.tex'], { cwd: dir, timeout: 120000 });
    } catch (e) {
      const log = await readFile(join(dir, 'resume.log'), 'utf8').catch(() => '');
      const rows = log.split('\n');
      const at = rows.findIndex((l) => l.startsWith('!'));
      const why = (at >= 0 ? [rows[at], ...rows.slice(at + 1, at + 4).filter((l) => /^l\.\d+/.test(l))].join(' ') : 'LaTeX could not compile it.').slice(0, 250);
      throw new Error(why);
    }
    return readFile(join(dir, 'resume.pdf'));
  }
  await writeFile(join(dir, 'resume.docx'), src);
  await run('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', dir, join(dir, 'resume.docx')], { timeout: 120000 }).catch(() => { throw new Error('LibreOffice could not convert it.'); });
  const pdf = (await readdir(dir)).find((f) => f.endsWith('.pdf'));
  if (!pdf) throw new Error('LibreOffice made no PDF.');
  return readFile(join(dir, pdf));
}

let n = 0;
for (; n < MAX; n += 1) {
  const { task } = await hive('pdf-next');
  if (!task) break;
  const dir = await mkdtemp(join(tmpdir(), 'hive-pdf-'));
  try {
    const pdf = await make(task, dir);
    await hive('pdf-result', { method: 'POST', body: JSON.stringify({ id: task.id, pdf_b64: pdf.toString('base64') }) });
    console.log('[pdf] made one');
  } catch (e) {
    await hive('pdf-result', { method: 'POST', body: JSON.stringify({ id: task.id, error: e.message }) });
    console.log('[pdf] failed:', e.message.slice(0, 80));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
console.log(`[pdf] done, ${n} handled`);
