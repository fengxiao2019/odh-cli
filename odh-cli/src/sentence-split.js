function looksLikeChapterHeading(sentence) {
  return /^\d+\s+/.test(sentence) && sentence.split(/\s+/).length < 8;
}

function looksLikeBodySentence(sentence) {
  if (looksLikeChapterHeading(sentence)) return false;
  if (sentence.length < 20) return false;
  const words = sentence.split(/\s+/).filter(Boolean);
  if (words.length < 5) return false;
  if (!/[.!?]["']?$/.test(sentence)) return false;
  return true;
}

export function splitSentences(text) {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const raw = normalized.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) || [normalized];
  return raw.map((s) => s.trim()).filter(looksLikeBodySentence);
}

export function tokenize(text) {
  const tokenRe = /\b[a-zA-Z][a-zA-Z'-]*\b/g;
  const tokens = [];
  let match;
  while ((match = tokenRe.exec(text))) {
    tokens.push(match[0]);
  }
  return tokens;
}
