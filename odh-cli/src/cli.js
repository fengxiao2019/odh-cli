#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import { Command } from 'commander';
import { loadConfig, inferWeekTag } from './config.js';
import { loadWords } from './word-input.js';
import { extractBooks } from './pdf-extractor.js';
import { findSentenceInBooks } from './sentence-finder.js';
import { CorpusStore } from './corpus-store.js';
import { loadDictionary, lookupWord } from './dict-runner.js';
import { buildNotedef } from './note-builder.js';
import { formatNote } from './format-note.js';
import { AnkiConnect } from './ankiconnect.js';
import { generateTextAudio } from './tts.js';
import { backfillDeck, statsDeck } from './backfill.js';
import { importKindleDb } from './kindle-import.js';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function lookupFromCorpus(store, word, maxContext) {
  return store.findFirst(word, maxContext);
}

function lookupFromPdf(books, word, maxContext) {
  return findSentenceInBooks(books, word, maxContext);
}

async function processWord(word, lookup, options, weekTag) {
  const context = lookup(word, options.maxcontext);

  const dictNotes = await lookupWord(word, options.lookupRetries);
  const notedef = buildNotedef(word, dictNotes, context);

  if (!notedef) {
    return { word, status: 'lookup_failed', context };
  }

  const extraTags = weekTag ? [weekTag] : [];
  const ankiNote = formatNote(notedef, options, extraTags);
  return {
    word,
    status: context ? 'ok' : 'no_context',
    notedef,
    ankiNote,
    context,
  };
}

function printSummary(results) {
  const ok = results.filter((r) => r.status === 'ok').length;
  const noCtx = results.filter((r) => r.status === 'no_context').length;
  const failed = results.filter((r) => r.status === 'lookup_failed').length;
  const pushed = results.filter((r) => r.ankiId).length;
  const skipped = results.filter((r) => r.status === 'skipped').length;

  console.log('\n--- Summary ---');
  console.log(`Total:       ${results.length}`);
  console.log(`With context: ${ok}`);
  console.log(`No context:  ${noCtx}`);
  console.log(`Lookup fail: ${failed}`);
  if (skipped) console.log(`Skipped:     ${skipped}`);
  if (pushed) console.log(`Pushed:      ${pushed}`);
}

async function runImport(opts) {
  const inputs = [...opts.epub];
  if (opts.epubDir) inputs.push(path.resolve(opts.epubDir));
  if (!inputs.length) {
    console.error('Error: --import-corpus requires --epub-dir or at least one --epub');
    process.exit(1);
  }

  console.log(`Importing corpus → ${path.resolve(opts.importCorpus)}`);
  const store = new CorpusStore(opts.importCorpus);
  const stats = store.importFromEpubs(inputs);
  store.close();

  console.log('\n--- Import complete ---');
  console.log(`Books:      ${stats.books}`);
  console.log(`Sentences:  ${stats.sentences}`);
  console.log(`Tokens:     ${stats.tokens}`);
  for (const file of stats.files) {
    console.log(`  ${path.basename(file.path)}: ${file.sentences} sentences`);
  }
}

async function runQuery(opts) {
  if (!opts.corpus) {
    console.error('Error: --query requires --corpus');
    process.exit(1);
  }

  const limit = opts.limit ? parseInt(opts.limit, 10) : 5;
  if (Number.isNaN(limit) || limit < 1) {
    console.error('Error: --limit must be a positive integer');
    process.exit(1);
  }

  const store = new CorpusStore(path.resolve(opts.corpus));
  const hits = store.findMany(opts.query, limit);
  store.close();

  console.log(`Query: ${opts.query} (limit ${limit})`);
  console.log(`Corpus: ${path.resolve(opts.corpus)}`);
  console.log(`Hits: ${hits.length}\n`);

  for (const [i, hit] of hits.entries()) {
    console.log(`--- ${i + 1} ---`);
    console.log(`Book:    ${hit.book}`);
    console.log(`Chapter: ${hit.chapter}`);
    console.log(`Matched: ${hit.matched}`);
    console.log(`Sentence: ${hit.sentence}`);
    console.log('');
  }
}

async function main() {
  const program = new Command();
  program
    .name('odh-cli')
    .description('Batch Anki cards from word lists and books (PDF or corpus DB)')
    .option('--import-corpus <path>', 'Build SQLite corpus DB from epub sources')
    .option('--epub-dir <path>', 'Directory of epub files (for --import-corpus)')
    .option('--epub <path>', 'Epub file path (repeatable, for --import-corpus)', (v, prev) => prev.concat([v]), [])
    .option('--query <word>', 'Look up word in corpus (requires --corpus)')
    .option('--limit <N>', 'Max hits for --query (default 5)')
    .option('--words <path>', 'Word list file (.txt, .csv, .md)')
    .option('--book <path>', 'PDF book path (repeatable)', (v, prev) => prev.concat([v]), [])
    .option('--corpus <path>', 'SQLite corpus DB for sentence lookup')
    .option('--config <path>', 'Config JSON path')
    .option('--dry-run', 'Preview without pushing to Anki')
    .option('--output <path>', 'Write full report JSON (useful with --dry-run)')
    .option('--deck <name>', 'Deck name override (for --backfill / --stats)')
    .option('--backfill', 'Backfill missing Sentence / Audio fields on existing notes')
    .option('--stats', 'Scan deck and print gap statistics (no modifications)')
    .option('--resume', 'Resume from last checkpoint (with --backfill)')
    .option('--kindle-db <path>', 'Import Kindle vocabulary from vocab.db')
    .option('--kindle-book <name>', 'Filter to specific book (with --kindle-db)')
    .parse();

  const opts = program.opts();

  if (opts.kindleDb) {
    const options = loadConfig(opts.config);
    await importKindleDb({ dbPath: opts.kindleDb, options, dryRun: !!opts.dryRun, bookFilter: opts.kindleBook || null });
    return;
  }

  if (opts.stats) {
    const overrides = {};
    if (opts.deck) overrides.deckname = opts.deck;
    const options = loadConfig(opts.config, overrides);
    await statsDeck({ deckName: options.deckname, options });
    return;
  }

  if (opts.backfill) {
    const overrides = {};
    if (opts.deck) overrides.deckname = opts.deck;
    const options = loadConfig(opts.config, overrides);
    const limit = opts.limit ? parseInt(opts.limit, 10) : 0;
    await backfillDeck({
      deckName: options.deckname,
      options,
      dryRun: !!opts.dryRun,
      outputPath: opts.output || null,
      limit: Number.isNaN(limit) ? 0 : limit,
      resume: !!opts.resume,
    });
    return;
  }

  if (opts.importCorpus) {
    await runImport(opts);
    return;
  }

  if (opts.query) {
    await runQuery(opts);
    return;
  }

  if (!opts.words) {
    console.error('Error: --words is required (unless using --backfill, --stats, --import-corpus, --kindle-db, or --query)');
    process.exit(1);
  }

  if (!opts.corpus && !opts.book.length) {
    console.error('Error: --corpus or at least one --book is required');
    process.exit(1);
  }

  const options = loadConfig(opts.config);
  const words = loadWords(path.resolve(opts.words));
  const weekTag = inferWeekTag(opts.words);

  console.log(`Words: ${words.length}`);
  if (opts.corpus) {
    console.log(`Corpus: ${path.resolve(opts.corpus)}`);
    if (opts.book.length) {
      console.warn('Warning: --book ignored when --corpus is set');
    }
  } else {
    console.log(`Books: ${opts.book.length}`);
  }
  console.log(`Dictionary: ${options.dict}`);
  if (weekTag) console.log(`Week tag: ${weekTag}`);

  let lookup;
  let corpusStore = null;

  if (opts.corpus) {
    corpusStore = new CorpusStore(path.resolve(opts.corpus));
    lookup = (word, maxContext) => lookupFromCorpus(corpusStore, word, maxContext);
  } else {
    const books = await extractBooks(opts.book.map((b) => path.resolve(b)));
    lookup = (word, maxContext) => lookupFromPdf(books, word, maxContext);
  }

  await loadDictionary(options.dict, options);

  if (!opts.dryRun) {
    const anki = new AnkiConnect(options.ankiHost);
    const version = await anki.getVersion();
    if (!version) {
      console.error('Error: AnkiConnect not available. Open Anki with AnkiConnect add-on.');
      process.exit(1);
    }
    console.log(`AnkiConnect: v${version}`);
  }

  // Dedup: check for existing notes before creating
  let existingExpressions = new Set();
  if (!opts.dryRun) {
    const anki = new AnkiConnect(options.ankiHost);
    const existingIds = await anki.findNotes(`deck:${options.deckname}`);
    if (existingIds?.length) {
      for (let i = 0; i < existingIds.length; i += 200) {
        const batch = existingIds.slice(i, i + 200);
        const infos = await anki.notesInfo(batch);
        for (const info of infos) {
          const expr = info.fields?.[options.expression]?.value?.trim()?.toLowerCase();
          if (expr) existingExpressions.add(expr);
        }
      }
    }
    if (existingExpressions.size > 0) {
      console.log(`Existing notes in deck: ${existingExpressions.size}`);
    }
  }

  const results = [];
  try {
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      process.stdout.write(`[${i + 1}/${words.length}] ${word} ... `);

      try {
        // Dedup check
        if (!opts.dryRun && existingExpressions.has(word.toLowerCase())) {
          console.log('SKIP (already in deck)');
          results.push({ word, status: 'skipped' });
          continue;
        }

        const result = await processWord(word, lookup, options, weekTag);

        if (result.status === 'lookup_failed') {
          console.log('SKIP (lookup failed)');
          results.push(result);
        } else if (opts.dryRun) {
          console.log(result.status === 'ok' ? 'OK' : 'OK (no context)');
          results.push(result);
        } else {
          const anki = new AnkiConnect(options.ankiHost);

          // Sentence TTS: generate audio locally, upload to Anki, append [sound:...] to sentence field
          if (options.sentenceAudio && result.notedef.sentence) {
            const tts = generateTextAudio(result.notedef.sentence, word, options.ttsVoice);
            if (tts) {
              await anki.storeMediaFile(tts.filename, tts.data);
              result.notedef.sentenceAudioFileName = tts.filename;
              const extraTags = weekTag ? [weekTag] : [];
              result.ankiNote = formatNote(result.notedef, options, extraTags);
            }
          }

          const ankiId = await anki.addNote(result.ankiNote);
          result.ankiId = ankiId;
          console.log(ankiId ? `pushed #${ankiId}` : 'FAILED');
          results.push(result);
        }
      } catch (err) {
        console.log(`ERROR: ${err.message}`);
        results.push({ word, status: 'error', error: err.message });
      }

      if (i < words.length - 1 && options.lookupDelayMs > 0) {
        await sleep(options.lookupDelayMs);
      }
    }
  } finally {
    corpusStore?.close();
  }

  printSummary(results);

  if (opts.output) {
    const report = results.map((r) => ({
      word: r.word,
      status: r.status,
      ankiId: r.ankiId ?? null,
      matched: r.context?.matched ?? null,
      source: r.context?.source ?? null,
      book: r.context?.book ?? null,
      chapter: r.context?.chapter ?? null,
      page: r.context?.page ?? null,
      notedef: r.notedef ?? null,
    }));
    fs.writeFileSync(opts.output, JSON.stringify(report, null, 2), 'utf8');
    console.log(`Report: ${opts.output}`);
  }

  const failed = results.filter((r) => r.status === 'lookup_failed' || r.status === 'error');
  if (failed.length) {
    console.error('\nFailed words:');
    for (const f of failed) console.error(`  - ${f.word}: ${f.error || 'lookup failed'}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
