import { lemmasMatch } from './lemma.js';
import { cutSentence, escapeHtmlTag } from './text-utils.js';

function findMatchInText(text, expression) {
  const tokenRe = /\b[a-zA-Z][a-zA-Z'-]*\b/g;
  let match;
  while ((match = tokenRe.exec(text))) {
    if (lemmasMatch(match[0], expression)) {
      return { matched: match[0], index: match.index };
    }
  }
  return null;
}

function blockAround(text, index, radius = 600) {
  const start = Math.max(0, index - radius);
  const end = Math.min(text.length, index + radius);
  return { block: text.slice(start, end), offset: index - start };
}

export function findSentenceInBooks(books, expression, maxContext = 1) {
  for (const book of books) {
    for (const page of book.pages) {
      const hit = findMatchInText(page.text, expression);
      if (!hit) continue;

      const { block, offset } = blockAround(page.text, hit.index);
      const sentence = cutSentence(
        hit.matched,
        offset,
        escapeHtmlTag(block),
        maxContext
      );

      return {
        sentence,
        url: `file://${page.source}#page=${page.page}`,
        matched: hit.matched,
        source: page.source,
        page: page.page,
      };
    }
  }
  return null;
}
