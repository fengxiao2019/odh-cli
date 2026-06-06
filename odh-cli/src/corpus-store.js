import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { EpubReader } from './epub-reader.js';
import { splitSentences, tokenize } from './sentence-split.js';
import { toLemma } from './lemma.js';
import { cutSentence, escapeHtmlTag, formatSentenceWithSource } from './text-utils.js';

const SCHEMA = `
DROP TABLE IF EXISTS tokens;
DROP TABLE IF EXISTS sentences;
DROP TABLE IF EXISTS books;

CREATE TABLE books (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  number INTEGER,
  source_path TEXT NOT NULL UNIQUE
);

CREATE TABLE sentences (
  id INTEGER PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES books(id),
  chapter TEXT,
  position INTEGER NOT NULL,
  text TEXT NOT NULL
);

CREATE TABLE tokens (
  sentence_id INTEGER NOT NULL REFERENCES sentences(id),
  token TEXT NOT NULL,
  lemma TEXT NOT NULL
);

CREATE INDEX idx_tokens_lemma ON tokens(lemma);
CREATE INDEX idx_sentences_book ON sentences(book_id);
`;

const FIND_SQL = `
  SELECT s.text, s.chapter, s.position, b.title, b.source_path, t.token
  FROM tokens t
  JOIN sentences s ON s.id = t.sentence_id
  JOIN books b ON b.id = s.book_id
  WHERE t.lemma = ?
  ORDER BY b.number, s.position
`;

export class CorpusStore {
  constructor(dbPath) {
    this.dbPath = path.resolve(dbPath);
    this.db = null;
  }

  _open() {
    if (!this.db) {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
      this.db = new Database(this.dbPath);
      this.db.pragma('journal_mode = WAL');
    }
    return this.db;
  }

  _rebuildSchema() {
    this._open().exec(SCHEMA);
  }

  _formatHit(row, maxContext) {
    const offset = row.text.toLowerCase().indexOf(row.token.toLowerCase());
    const safeOffset = offset >= 0 ? offset : 0;
    const matched = offset >= 0 ? row.text.slice(offset, offset + row.token.length) : row.token;
    const highlighted = cutSentence(matched, safeOffset, escapeHtmlTag(row.text), maxContext);
    const sentence = formatSentenceWithSource(highlighted, {
      title: row.title,
      chapter: row.chapter,
    });

    return {
      sentence,
      url: '',
      matched,
      book: row.title,
      chapter: row.chapter,
      source: row.source_path,
    };
  }

  importFromEpubs(inputs) {
    const epubFiles = EpubReader.listFiles(inputs);
    if (!epubFiles.length) {
      throw new Error('No epub files found in inputs');
    }

    this._rebuildSchema();
    const db = this._open();
    const reader = new EpubReader();

    const insertBook = db.prepare(`
      INSERT INTO books (title, number, source_path)
      VALUES (@title, @number, @source_path)
      RETURNING id
    `);
    const insertSentence = db.prepare(`
      INSERT INTO sentences (book_id, chapter, position, text)
      VALUES (@book_id, @chapter, @position, @text)
      RETURNING id
    `);
    const insertToken = db.prepare(`
      INSERT INTO tokens (sentence_id, token, lemma)
      VALUES (@sentence_id, @token, @lemma)
    `);

    const importOne = db.transaction((epubPath) => {
      const book = reader.read(epubPath);
      const bookId = insertBook.get({
        title: book.title,
        number: book.number,
        source_path: book.source,
      }).id;

      let position = 0;
      let sentenceCount = 0;
      let tokenCount = 0;

      for (const chapter of book.chapters) {
        const sentences = splitSentences(chapter.text);
        for (const text of sentences) {
          const sentenceId = insertSentence.get({
            book_id: bookId,
            chapter: chapter.id,
            position: position++,
            text,
          }).id;
          sentenceCount++;

          const seen = new Set();
          for (const token of tokenize(text)) {
            const lemma = toLemma(token);
            if (!lemma || seen.has(lemma)) continue;
            seen.add(lemma);
            insertToken.run({ sentence_id: sentenceId, token: token.toLowerCase(), lemma });
            tokenCount++;
          }
        }
      }

      return { title: book.title, sentences: sentenceCount, tokens: tokenCount };
    });

    const stats = { books: 0, sentences: 0, tokens: 0, files: [] };
    for (const epubPath of epubFiles) {
      const result = importOne(epubPath);
      stats.books++;
      stats.sentences += result.sentences;
      stats.tokens += result.tokens;
      stats.files.push({ path: epubPath, ...result });
    }

    return stats;
  }

  findFirst(expression, maxContext = 1) {
    const lemma = toLemma(expression);
    if (!lemma) return null;

    const row = this._open()
      .prepare(`${FIND_SQL} LIMIT 1`)
      .get(lemma);

    if (!row) return null;
    return this._formatHit(row, maxContext);
  }

  findMany(expression, limit = 5) {
    const lemma = toLemma(expression);
    if (!lemma) return [];

    const rows = this._open()
      .prepare(`${FIND_SQL} LIMIT ?`)
      .all(lemma, limit);

    return rows.map((row) => this._formatHit(row, 1));
  }

  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}
