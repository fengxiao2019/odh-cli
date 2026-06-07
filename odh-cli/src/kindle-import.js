/**
 * kindle-import.js
 *
 * Imports Kindle vocabulary (from vocab.db) into Anki.
 * One deck per book under the "Kindle" deck group.
 *
 * Kindle vocab.db schema:
 *   LOOKUPS (id, word_key, book_key, usage, timestamp)
 *   WORDS (id, word, stem, lang)
 *   BOOK_INFO (id, asin, title, authors)
 */

import Database from 'better-sqlite3';
import { AnkiConnect } from './ankiconnect.js';
import { loadDictionary, lookupWord } from './dict-runner.js';
import { generateTextAudio } from './tts.js';

// ─── Title cleaning ─────────────────────────────────────────────

function cleanTitle(title) {
  let cleaned = title
    .replace(/\s*\(z-library[^)]*\)\s*/gi, '')
    .replace(/\s*\(.*?z-lib[^)]*\)\s*/gi, '')
    .replace(/^@\S+\s*/g, '')
    .replace(/\s*@\S+\s*/g, ' ')
    .replace(/\s*--\s*/g, ' - ')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Filter out empty or garbage titles
  if (!cleaned || cleaned.length < 3) return null;
  if (cleaned.length > 80) cleaned = cleaned.substring(0, 77) + '...';
  return cleaned;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ─── Query Kindle DB ────────────────────────────────────────────

function queryKindleDb(dbPath) {
  const db = new Database(dbPath, { readonly: true });
  const rows = db.prepare(`
    SELECT w.word, l.usage, b.title, b.authors
    FROM LOOKUPS l
    JOIN WORDS w ON w.id = l.word_key
    JOIN BOOK_INFO b ON b.id = l.book_key
    WHERE l.usage IS NOT NULL AND l.usage != ''
    ORDER BY b.title, l.timestamp
  `).all();
  db.close();

  // Group by cleaned book title, deduplicate words within each book
  const books = new Map();
  for (const { word, usage, title } of rows) {
    const bookName = cleanTitle(title);
    if (!bookName) continue;
    if (!books.has(bookName)) books.set(bookName, []);
    books.get(bookName).push({ word: word.trim(), usage: usage.trim() });
  }

  // Deduplicate within each book (keep first occurrence)
  for (const [bookName, entries] of books) {
    const seen = new Set();
    const deduped = [];
    for (const e of entries) {
      const key = e.word.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(e);
      }
    }
    books.set(bookName, deduped);
  }

  return books;
}

// ─── Audio download (youdao) ────────────────────────────────────

async function downloadAudio(url) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; odh-cli/0.1)' },
    });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return Buffer.from(buf).toString('base64');
  } catch {
    return null;
  }
}

// ─── Note building ──────────────────────────────────────────────

function buildKindleNote(word, dictNotes, usage, options, deckName, bookName) {
  let definitionHtml = '';
  let audios = [];

  if (dictNotes?.[0]) {
    const note = dictNotes[0];
    const css = note.css || '';
    if (note.definitions?.length) {
      definitionHtml = css + note.definitions[0];
    }
    audios = note.audios || [];

    // Use reading if available
    if (note.reading) {
      word = `${word} (${note.reading})`;
    }
  }

  // Back: definition + sentence
  const sentenceHtml = usage
    ? `<br><br><i>"${usage.replace(/"/g, '&quot;')}"</i>`
    : '';
  const back = definitionHtml
    ? definitionHtml + sentenceHtml
    : (usage || '(no definition)');

  // Build Anki note object
  const note = {
    deckName,
    modelName: options.typename,
    options: { allowDuplicate: !!options.duplicate },
    fields: {},
    tags: ['KindleVocab', `Kindle_${bookName.replace(/[^a-zA-Z0-9]/g, '_')}`],
  };

  note.fields[options.expression] = word;
  if (options.definition) note.fields[options.definition] = back;
  if (options.sentence) note.fields[options.sentence] = usage;

  // Word audio
  if (audios.length > 0) {
    const audioField = options.audio || options.expression;
    note.audio = {
      url: audios[Number(options.preferredaudio) || 0],
      filename: `Kindle_${encodeURIComponent(word.replace(/\s+/g, '_'))}_0.mp3`,
      fields: [audioField],
    };
  }

  return { note, usage };
}

// ─── Concurrency pool ──────────────────────────────────────────

async function asyncPool(concurrency, items, fn) {
  const results = new Array(items.length);
  let index = 0;

  async function worker() {
    while (index < items.length) {
      const i = index++;
      results[i] = await fn(items[i], i);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

// ─── Main entry ─────────────────────────────────────────────────

export async function importKindleDb({ dbPath, options, dryRun = false, bookFilter = null }) {
  // 1. Connect to Anki
  const anki = new AnkiConnect(options.ankiHost);
  const version = await anki.getVersion();
  if (!version) {
    console.error('Error: AnkiConnect not available. Open Anki with AnkiConnect add-on.');
    process.exit(1);
  }
  console.log(`AnkiConnect: v${version}`);

  // 2. Validate model
  let modelNames;
  try { modelNames = await anki.invoke('modelNames'); } catch { modelNames = []; }
  if (!modelNames.includes(options.typename)) {
    console.error(`Model "${options.typename}" not found. Available: ${modelNames.join(', ')}`);
    process.exit(1);
  }

  // 3. Query Kindle DB
  console.log(`\nKindle DB: ${dbPath}`);
  const books = queryKindleDb(dbPath);
  console.log(`Books: ${books.size}`);
  let totalWords = 0;
  for (const [, entries] of books) totalWords += entries.length;
  console.log(`Words: ${totalWords}\n`);

  // 4. Load dictionary
  await loadDictionary(options.dict, options);
  console.log(`Dictionary: ${options.dict}`);
  console.log(`Voice: ${options.ttsVoice}`);
  console.log(`Model: ${options.typename}\n`);

  // 5. Process each book
  let grandTotal = 0;
  let grandSkipped = 0;
  let grandErrors = 0;

  if (dryRun) {
    console.log('Mode: DRY RUN (no cards will be created)\n');
  }

  for (const [bookName, entries] of books) {
    // Filter by book name if specified (case-insensitive substring match)
    if (bookFilter && !bookName.toLowerCase().includes(bookFilter.toLowerCase())) {
      continue;
    }
    const deckName = `Kindle::${bookName}`;
    console.log(`${'─'.repeat(50)}`);
    console.log(`${bookName}  (${entries.length} words)`);
    console.log(`Deck: ${deckName}`);

    // Create deck if it doesn't exist (required for nested deck names)
    if (!dryRun) {
      await anki.invoke('createDeck', { deck: deckName });
    }

    // Scan existing notes in this deck
    const existingIds = await anki.findNotes(`deck:"${deckName}"`);
    const existingWords = new Set();
    if (existingIds?.length) {
      for (let i = 0; i < existingIds.length; i += 200) {
        const batch = existingIds.slice(i, i + 200);
        const infos = await anki.notesInfo(batch);
        for (const info of infos) {
          const expr = info.fields?.[options.expression]?.value?.trim()?.toLowerCase();
          if (expr) existingWords.add(expr);
        }
      }
    }
    if (existingWords.size > 0) {
      console.log(`  Already in deck: ${existingWords.size}`);
    }

    // Filter out existing words (always skip duplicates for kindle import)
    const toProcess = [];
    for (const entry of entries) {
      if (existingWords.has(entry.word.toLowerCase())) {
        skipped++;
      } else {
        toProcess.push(entry);
      }
    }

    let added = 0;
    let skipped = 0;
    let errors = 0;

    if (toProcess.length === 0) {
      console.log(`  → 0 to process\n`);
      continue;
    }

    const concurrency = options.concurrency || 5;

    // Phase 1: Parallel dict lookup + TTS + audio download
    const prepared = await asyncPool(concurrency, toProcess, async ({ word, usage }, idx) => {
      process.stdout.write(`  [${idx + 1}/${entries.length}] ${word} ... `);

      try {
        const dictNotes = await lookupWord(word, options.lookupRetries);
        if (!dictNotes?.length) {
          console.log('SKIP (no dict result)');
          return { word, ok: false, reason: 'no dict' };
        }

        const { note, usage: cleanUsage } = buildKindleNote(
          word, dictNotes, usage, options, deckName, bookName
        );

        if (dryRun) {
          console.log('OK (dry-run)');
          return { word, ok: true, note, dryRun: true };
        }

        // TTS generation (parallel-safe)
        let ttsFilename = null;
        let ttsData = null;
        if (cleanUsage) {
          const tts = generateTextAudio(cleanUsage, word, options.ttsVoice, 2);
          if (tts) {
            ttsFilename = tts.filename;
            ttsData = tts.data;
          }
        }

        // Word audio download (parallel-safe)
        let wordAudioFilename = null;
        let wordAudioData = null;
        if (note.audio?.url) {
          wordAudioData = await downloadAudio(note.audio.url);
          if (wordAudioData) {
            wordAudioFilename = note.audio.filename;
          }
        }

        console.log('prepared');
        return {
          word, ok: true, note,
          ttsFilename, ttsData,
          wordAudioFilename, wordAudioData,
        };
      } catch (err) {
        console.log(`ERROR: ${err.message}`);
        return { word, ok: false, reason: err.message };
      }
    });

    // Phase 2: Sequential push to Anki
    for (const result of prepared) {
      if (!result.ok) {
        errors++;
        continue;
      }
      if (result.dryRun) {
        added++;
        continue;
      }

      const { note, ttsFilename, ttsData, wordAudioFilename, wordAudioData } = result;

      try {
        // Upload TTS audio to Anki
        if (ttsFilename && ttsData) {
          await anki.storeMediaFile(ttsFilename, ttsData);
          const ttsField = options.sentenceAudio || options.definition;
          note.fields[ttsField] = (note.fields[ttsField] || '') + `[sound:${ttsFilename}]`;
        }

        // Upload word audio to Anki
        if (wordAudioFilename && wordAudioData) {
          await anki.storeMediaFile(wordAudioFilename, wordAudioData);
        }

        const noteId = await anki.addNote(note);
        if (noteId) {
          added++;
        } else {
          console.log(`  FAILED (Anki rejected note for ${result.word})`);
          errors++;
        }
      } catch (err) {
        console.log(`  PUSH ERROR for ${result.word}: ${err.message}`);
        errors++;
      }
    }

    grandTotal += added;
    grandSkipped += skipped;
    grandErrors += errors;
    console.log(`  → Added: ${added}, Skipped: ${skipped}, Errors: ${errors}\n`);
  }

  console.log(`${'═'.repeat(50)}`);
  console.log(`DONE. Added: ${grandTotal}, Skipped: ${grandSkipped}, Errors: ${grandErrors}`);
}
