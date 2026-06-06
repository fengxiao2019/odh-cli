import fs from 'fs';
import path from 'path';

export function loadWords(wordsPath) {
  const ext = path.extname(wordsPath).toLowerCase();
  const content = fs.readFileSync(wordsPath, 'utf8');

  if (ext === '.csv') return parseCsv(content);
  if (ext === '.md') return parseMd(content);
  return parseTxt(content);
}

function parseTxt(content) {
  return unique(
    content
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
  );
}

function parseCsv(content) {
  const lines = content.trim().split('\n');
  if (!lines.length) return [];
  const header = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const wordIdx = header.indexOf('word');
  if (wordIdx === -1) {
    throw new Error('CSV must have a "word" column');
  }
  const words = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    const word = cols[wordIdx]?.trim();
    if (word) words.push(word);
  }
  return unique(words);
}

function parseMd(content) {
  const section = content.match(/## All words\s+([\s\S]*?)(?:\n## |\n*$)/);
  if (!section) {
    throw new Error('Markdown must contain "## All words" section');
  }
  const words = [];
  for (const line of section[1].split('\n')) {
    const m = line.match(/^-\s+(.+)/);
    if (m) words.push(m[1].trim());
  }
  return unique(words);
}

function unique(words) {
  const seen = new Set();
  return words.filter((w) => {
    const key = w.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
