/**
 * Get a contacts export ready to send. Exports from phones carry photos and can run to tens of
 * megabytes, far past what one request holds, and only names and birthdays matter here. This keeps
 * just those lines of each card that has a birthday and groups the cards into small batches, so
 * every request is quick and a retry after a failure is safe (people already added are skipped).
 */
export function vcfBatches(text, size = 25) {
  const lines = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const cards = [];
  let card = null;
  for (const line of lines) {
    const head = line.slice(0, line.indexOf(':') < 0 ? 0 : line.indexOf(':')).replace(/^[\w-]+\./, '').split(';')[0].toUpperCase();
    if (/^BEGIN:VCARD/i.test(line)) card = [line];
    else if (/^END:VCARD/i.test(line)) {
      if (card && card.some((l) => /^(?:[\w-]+\.)?BDAY/i.test(l))) cards.push([...card, 'END:VCARD'].join('\n'));
      card = null;
    } else if (card && ['FN', 'N', 'BDAY'].includes(head)) card.push(line.replace(/^[\w-]+\./, '').slice(0, 300));
  }
  const batches = [];
  for (let i = 0; i < cards.length; i += size) batches.push(cards.slice(i, i + size).join('\n'));
  return { batches, cards: cards.length };
}
