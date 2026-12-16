/**
 * Reads the portal logins out of a job-tracking spreadsheet (.xlsx): any
 * sheet with "Company Name" and "Password" columns gives one login per
 * distinct company and password. Pure parsing, so it can be tested without
 * a database. The values are returned to the caller to be sealed at once;
 * nothing here logs or keeps them.
 */
import { strFromU8, unzipSync } from 'fflate';
import { FinanceError } from './finances.mjs';

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

function sheetRows(xml, strings) {
  const rows = [];
  for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = {};
    for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const col = /r="([A-Z]+)\d+"/.exec(c[1])?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(c[2] || '')?.[1];
      const inline = /<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/.exec(c[2] || '')?.[1];
      if (!col) continue;
      if (/t="s"/.test(c[1]) && v !== undefined) row[col] = strings[Number(v)] ?? '';
      else if (inline !== undefined) row[col] = decode(inline);
      else if (v !== undefined) row[col] = decode(v);
    }
    rows.push(row);
  }
  return rows;
}

/** [{ company, password }], one per distinct pair, in sheet order. */
export function readLogins(buf) {
  let files;
  try { files = unzipSync(new Uint8Array(buf)); } catch { throw new FinanceError(400, 'That isn’t an Excel file. In Google Sheets choose File, Download, Microsoft Excel (.xlsx).'); }
  const text = (name) => (files[name] ? strFromU8(files[name]) : '');
  const strings = [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map((m) => decode([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  const seen = new Set();
  const out = [];
  for (const name of Object.keys(files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()) {
    const rows = sheetRows(text(name), strings);
    const head = rows.findIndex((r) => Object.values(r).some((v) => v.trim() === 'Company Name') && Object.values(r).some((v) => v.trim() === 'Password'));
    if (head < 0) continue;
    const col = (label) => Object.entries(rows[head]).find(([, v]) => v.trim() === label)?.[0];
    const [cc, pc] = [col('Company Name'), col('Password')];
    for (const r of rows.slice(head + 1)) {
      const company = (r[cc] || '').trim().slice(0, 120);
      const password = (r[pc] || '').trim();
      if (!company || !password || password.length > 500) continue;
      const key = `${company.toLowerCase()}\u0000${password}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ company, password });
    }
  }
  return out;
}
