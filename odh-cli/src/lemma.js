const SUFFIXES = ['ingly', 'edly', 'ing', 'ed', 'es', 'est', 'er', 's'];

export function toLemma(word) {
  let w = word.toLowerCase().replace(/[^a-z'-]/g, '');
  if (!w) return '';

  for (const suf of SUFFIXES) {
    if (!w.endsWith(suf) || w.length <= suf.length + 2) continue;
    if (suf === 's') {
      if (w.endsWith('ss')) continue;
      if (w.length < 5) continue;
    }
    let base = w.slice(0, -suf.length);
    if ((suf === 'ing' || suf === 'ed') && base.length >= 2 && base.at(-1) === base.at(-2)) {
      base = base.slice(0, -1);
    }
    return toLemma(base);
  }
  return w;
}

export function lemmasMatch(a, b) {
  return toLemma(a) === toLemma(b);
}
