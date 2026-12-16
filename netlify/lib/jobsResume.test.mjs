import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { applyEdits, docxText, fetchPosting, fileName, paraText, protectedPara, readDocx, unknownFigures } from './jobsResume.mjs';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const run = (t, rpr = '') => `<w:r>${rpr}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const BOLD = '<w:rPr><w:rFonts w:ascii="Georgia"/><w:b/><w:sz w:val="22"/></w:rPr>';
const REG = '<w:rPr><w:rFonts w:ascii="Georgia"/><w:sz w:val="21"/></w:rPr>';
const bullet = (t) => `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>${run(t, REG)}</w:p>`;
const body = [
  `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run('EXPERIENCE', BOLD)}</w:p>`,
  `<w:p>${run('Operations Manager', BOLD)}<w:r><w:tab/></w:r>${run('2019 - 2023', REG)}</w:p>`,
  bullet('Led a crew of 12 across ranch and feed supply operations'),
  bullet('Cut feed cost 9% by renegotiating three supplier contracts'),
  bullet('Built the scheduling system the crew still uses today'),
].join('');
const docx = (inner, extra = {}) => Buffer.from(zipSync({
  '[Content_Types].xml': strToU8('<Types/>'),
  'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${inner}<w:sectPr/></w:body></w:document>`),
  ...extra,
}));
const POOL = 'Operations Manager 2019 - 2023. Led a crew of 12 across ranch and feed supply operations. Cut feed cost 9% by renegotiating three supplier contracts. Ran 4 feed deliveries a week. Built the scheduling system.';

test('a docx is read paragraph by paragraph, with tabs and list marks', () => {
  const d = readDocx(docx(body));
  assert.equal(d.paras.length, 5);
  assert.equal(d.paras[1].text, 'Operations Manager\t2019 - 2023');
  assert.equal(d.paras[2].list, true);
  assert.match(docxText(d), /Cut feed cost 9%/);
  assert.equal(d.blocked, null);
});

test('something that is not a Word file is refused plainly', () => {
  assert.throws(() => readDocx(Buffer.from('hello')), /Word document/);
  assert.throws(() => readDocx(Buffer.from(zipSync({ 'a.txt': strToU8('x') }))), /Word document/);
});

test('text boxes block a template; tables, pictures and headers are reported as ATS risks', () => {
  assert.match(readDocx(docx(`<w:p><w:r><w:txbxContent><w:p>${run('hidden')}</w:p></w:txbxContent></w:r></w:p>`)).blocked, /text boxes/);
  const d = readDocx(docx(`<w:tbl><w:tr><w:tc><w:p>${run('cell text here for layout')}</w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:drawing/></w:r></w:p>`, { 'word/header1.xml': strToU8('<w:hdr><w:p><w:r><w:t>Name</w:t></w:r></w:p></w:hdr>') }));
  assert.equal(d.risks.length, 3);
  assert.ok(d.paras[0].inCell);
});

test('a rewritten bullet keeps its paragraph format and font; untouched paragraphs are byte-identical', () => {
  const d = readDocx(docx(body));
  const out = applyEdits(d, { ops: [{ i: 3, text: 'Reduced feed cost 9% by renegotiating three supplier contracts, saving the ranch money' }] }, POOL);
  assert.equal(out.applied, 1);
  const xml = strFromU8(unzipSync(new Uint8Array(out.buffer))['word/document.xml']);
  assert.match(xml, /Reduced feed cost 9%/);
  assert.ok(xml.includes(`<w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r>${REG}<w:t xml:space="preserve">Reduced`));
  for (const p of [d.paras[0], d.paras[1], d.paras[2], d.paras[4]]) assert.ok(xml.includes(p.xml), `paragraph ${p.i} unchanged`);
});

test('headings and short lines (names, dates, employers) can not be edited', () => {
  const d = readDocx(docx(body));
  assert.ok(protectedPara(d.paras[0]) && protectedPara(d.paras[1]));
  const out = applyEdits(d, { ops: [{ i: 0, text: 'ACHIEVEMENTS' }, { i: 1, text: 'Director\t2015 - 2023' }] }, POOL);
  assert.equal(out.applied, 0);
  assert.equal(out.kept.length, 2);
  assert.equal(docxText(readDocx(out.buffer)), docxText(d));
});

test('a number the resumes do not contain keeps the original wording', () => {
  const d = readDocx(docx(body));
  assert.deepEqual(unknownFigures('Saved 40% and led 12 people in 2019', POOL), ['40']);
  const out = applyEdits(d, { ops: [{ i: 3, text: 'Cut feed cost 40% by renegotiating three supplier contracts' }], inserts: [{ after: 4, like: 4, text: 'Managed a team of 30 people across the whole operation' }] }, POOL);
  assert.equal(out.applied, 0);
  assert.equal(out.kept.length, 2);
  assert.match(docxText(readDocx(out.buffer)), /Cut feed cost 9%/);
});

test('a new bullet is added after one, cloning a bullet format; deleting works; unknown paragraphs are ignored', () => {
  const d = readDocx(docx(body));
  const out = applyEdits(d, {
    ops: [{ i: 4, text: null }, { i: 99, text: 'nope' }],
    inserts: [{ after: 2, like: 2, text: 'Ran 4 feed deliveries a week for the whole ranch' }, { after: 2, like: 1, text: 'not a bullet so ignored here' }],
  }, POOL);
  const text = docxText(readDocx(out.buffer)).split('\n');
  assert.equal(out.applied, 2);
  assert.equal(text[3], 'Ran 4 feed deliveries a week for the whole ranch');
  assert.ok(!text.some((l) => l.includes('scheduling system')));
});

test('deleting a paragraph that ends a table cell is refused', () => {
  const d = readDocx(docx(`<w:tbl><w:tr><w:tc>${bullet('A long enough bullet line sitting alone in a cell')}</w:tc></w:tr></w:tbl>`));
  const out = applyEdits(d, { ops: [{ i: 0, text: null }] }, POOL);
  assert.equal(out.applied, 0);
  assert.match(out.kept[0], /layout/);
});

test('XML characters and tabs in new text are escaped, not injected', () => {
  const d = readDocx(docx(body));
  const out = applyEdits(d, { ops: [{ i: 3, text: 'Cut feed cost 9% <w:b/> & more\tfor 4 suppliers' }] }, POOL);
  const xml = strFromU8(unzipSync(new Uint8Array(out.buffer))['word/document.xml']);
  assert.ok(xml.includes('&lt;w:b/&gt; &amp; more</w:t><w:tab/>'));
  assert.equal(paraText('<w:p><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t></w:r></w:p>'), 'a\tb');
});

test('posting pages are fetched only from public https hosts', async () => {
  const f = async () => new Response(`<html><body><h1>Ops Manager</h1><p>${'We need someone who runs field operations. '.repeat(15)}</p></body></html>`, { status: 200, headers: { 'content-type': 'text/html' } });
  assert.match(await fetchPosting('https://boards.example.com/job/1', { f }), /field operations/);
  for (const u of ['http://example.com/j', 'https://localhost/j', 'https://127.0.0.1/j', 'https://[::1]/j', 'https://box.internal/j', 'https://example.com:8443/j', 'nonsense']) {
    assert.equal(await fetchPosting(u, { f: async () => { throw new Error(`should not fetch ${u}`); } }), '', u);
  }
});

test('the file name is plain and safe', () => {
  assert.equal(fileName('Acme/Co: "Inc"', 'Ops Mgr <script>'), 'Resume - AcmeCo Inc - Ops Mgr script');
});
