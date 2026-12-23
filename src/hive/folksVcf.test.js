import { describe, expect, it } from 'vitest';
import { vcfBatches } from './folksVcf.js';

const card = (n, extra = []) => ['BEGIN:VCARD', 'VERSION:3.0', `FN:Person ${n}`, `N:${n};Person;;;`, 'PHOTO;ENCODING=b;TYPE=JPEG:' + 'A'.repeat(500), ' ' + 'B'.repeat(500), ...extra, 'END:VCARD'].join('\r\n');

describe('vcfBatches', () => {
  it('drops photos and cards without birthdays, and batches the rest', () => {
    const text = [card(1, ['BDAY:1990-03-04']), card(2), card(3, ['item1.BDAY:--0506']), card(4, ['BDAY:19880102'])].join('\r\n');
    const { batches, cards } = vcfBatches(text, 2);
    expect(cards).toBe(3);
    expect(batches).toHaveLength(2);
    expect(batches.join('')).not.toMatch(/PHOTO|AAAA/);
    expect(batches[1]).toMatch(/BDAY:19880102/);
  });
  it('copes with a byte order mark', () => {
    expect(vcfBatches('\uFEFF' + card(1, ['BDAY:1990-03-04'])).cards).toBe(1);
  });
});
