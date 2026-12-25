// Guesses how many questions a typed sheet has, by finding a list numbered 1, 2, 3… at the margin.
// Gives 0 when it isn't sure (scans, photos, unusual numbering); the count can always be changed by hand.
const WORD = '(?:question|exercise|problem|ex|שאלה|תרגיל|בעיה)';
const NUMBER = new RegExp(`^(?:${WORD}\\s*\\.?\\s*(\\d{1,2})(?!\\d|\\.\\d)|\\(?(\\d{1,2})[.)](?!\\d)|[.)](\\d{1,2})(?![\\d.]))`, 'i');

export async function countQuestions(doc) {
  const found = [];
  for (let p = 1; p <= Math.min(doc.numPages, 30); p++) {
    const { items } = await (await doc.getPage(p)).getTextContent();
    const lines = [];
    for (const i of items) {
      if (!i.str?.trim()) continue;
      const x = i.transform[4], y = i.transform[5];
      let line = lines.find(l => Math.abs(l.y - y) < 3);
      if (!line) lines.push(line = { y, items: [] });
      line.items.push({ s: i.str.trim(), x, right: x + i.width });
    }
    lines.sort((a, b) => b.y - a.y);
    for (const { items } of lines) {
      items.sort((a, b) => a.x - b.x);
      // Read each line from both margins, for sheets in English and in Hebrew.
      for (const [side, list] of [['left', items], ['right', [...items].reverse()]]) {
        const m = list.slice(0, 4).map(i => i.s).join(' ').replace(/^(\d{1,2}) ([.)])/, '$1$2').replace(/^([.)]) (\d)/, '$1$2').match(NUMBER);
        // "1." and "10." may line up by either edge.
        if (m) found.push({ n: +(m[1] ?? m[2] ?? m[3]), side, a: list[0].x, b: list[0].right });
      }
    }
  }
  let best = 0;
  found.forEach((first, i) => {
    if (first.n !== 1) return;
    let n = 1;
    for (const f of found.slice(i + 1)) if (f.n === n + 1 && f.side === first.side && (Math.abs(f.a - first.a) < 4 || Math.abs(f.b - first.b) < 4)) n++;
    best = Math.max(best, n);
  });
  return best > 1 ? best : 0;
}
