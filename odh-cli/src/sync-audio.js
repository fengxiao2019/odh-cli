#!/usr/bin/env node

/**
 * sync-audio.js
 *
 * Updates existing KET Anki notes with sentence TTS audio.
 * For each word: find the note → read sentence → generate TTS → upload → update field.
 *
 * Usage:
 *   node src/sync-audio.js --word car                   # single word
 *   node src/sync-audio.js --words data/week-13.csv     # word list file
 *   node src/sync-audio.js --all                         # all KET notes
 */

import fs from 'fs';
import path from 'path';
import { AnkiConnect } from './ankiconnect.js';
import { loadConfig } from './config.js';
import { loadWords } from './word-input.js';
import { generateTextAudio } from './tts.js';
import { Command } from 'commander';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Strip HTML tags, keep text content.
 */
function stripHtml(html) {
  return html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Find noteId by expression field in the KET deck.
 */
async function findNoteByExpression(anki, expression) {
  const query = `deck:KET expression:"${expression}"`;
  const noteIds = await anki.findNotes(query);
  if (!noteIds || noteIds.length === 0) return null;
  // Take the first match
  return noteIds[0];
}

/**
 * Get all noteIds in the KET deck.
 */
async function findAllKETNotes(anki) {
  return anki.findNotes('deck:KET');
}

async function main() {
  const program = new Command();
  program
    .name('sync-audio')
    .description('Sync sentence TTS audio to existing KET Anki notes')
    .option('--word <word>', 'Single word to process')
    .option('--words <path>', 'Word list file (.txt, .csv, .md)')
    .option('--all', 'Process all notes in the KET deck')
    .option('--config <path>', 'Config JSON path')
    .option('--voice <voice>', 'TTS voice (default: Samantha)')
    .option('--dry-run', 'Preview without updating')
    .option('--delay <ms>', 'Delay between words in ms', '200')
    .parse();

  const opts = program.opts();

  if (!opts.word && !opts.words && !opts.all) {
    console.error('Error: specify --word, --words, or --all');
    process.exit(1);
  }

  const options = loadConfig(opts.config);
  const voice = opts.voice || options.ttsVoice || 'Samantha';
  const delay = parseInt(opts.delay, 10);

  // Collect words to process
  let words = [];
  if (opts.word) {
    words = [opts.word];
  } else if (opts.words) {
    words = loadWords(path.resolve(opts.words));
  } else if (opts.all) {
    // Will fetch from Anki later
  }

  // Connect to Anki
  const anki = new AnkiConnect(options.ankiHost);
  const version = await anki.getVersion();
  if (!version) {
    console.error('Error: AnkiConnect not available. Open Anki with AnkiConnect add-on.');
    process.exit(1);
  }
  console.log(`AnkiConnect: v${version}`);
  console.log(`Voice: ${voice}`);
  console.log('');

  // If --all, get all note IDs and their expressions
  if (opts.all) {
    const noteIds = await findAllKETNotes(anki);
    console.log(`Found ${noteIds.length} notes in KET deck.`);

    // Batch fetch notesInfo (100 at a time to avoid overloading)
    const wordsWithIds = [];
    for (let i = 0; i < noteIds.length; i += 100) {
      const batch = noteIds.slice(i, i + 100);
      const infos = await anki.notesInfo(batch);
      for (const info of infos) {
        const expr = info.fields?.expression?.value?.trim();
        if (expr) {
          wordsWithIds.push({ word: expr, noteId: info.noteId, sentence: info.fields?.sentence?.value || '' });
        }
      }
    }
    words = wordsWithIds;
    console.log(`Loaded ${words.length} unique words from KET deck.\n`);
  }

  const total = Array.isArray(words) ? words.length : 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;

  for (let i = 0; i < total; i++) {
    const entry = Array.isArray(words) ? words[i] : null;
    let word, noteId, currentSentence;

    if (entry && typeof entry === 'object' && entry.word) {
      // From --all: { word, noteId, sentence }
      word = entry.word;
      noteId = entry.noteId;
      currentSentence = entry.sentence;
    } else {
      // From --word or --words: just the word string
      word = typeof entry === 'string' ? entry : String(entry);
      process.stdout.write(`[${i + 1}/${total}] ${word} ... `);

      noteId = await findNoteByExpression(anki, word);
      if (!noteId) {
        console.log('NOT FOUND in KET deck');
        skipped++;
        continue;
      }

      const infos = await anki.notesInfo([noteId]);
      if (!infos?.[0]?.fields?.sentence) {
        console.log('NO sentence field');
        skipped++;
        continue;
      }
      currentSentence = infos[0].fields.sentence.value;
    }

    if (entry && typeof entry === 'object') {
      process.stdout.write(`[${i + 1}/${total}] ${word} ... `);
    }

    if (!currentSentence || !currentSentence.trim()) {
      console.log('EMPTY sentence, skipped');
      skipped++;
      continue;
    }

    // Check if sentence already has audio
    if (currentSentence.includes('[sound:')) {
      console.log('ALREADY has audio, skipped');
      skipped++;
      continue;
    }

    // Strip HTML for TTS input
    const cleanText = stripHtml(currentSentence);
    if (!cleanText) {
      console.log('EMPTY after stripping HTML, skipped');
      skipped++;
      continue;
    }

    // Generate TTS
    const tts = generateTextAudio(cleanText, word, voice);
    if (!tts) {
      console.log('TTS generation failed, skipped');
      failed++;
      continue;
    }

    if (opts.dryRun) {
      console.log(`OK (would add ${tts.filename})`);
      updated++;
      continue;
    }

    // Upload media file to Anki
    try {
      await anki.storeMediaFile(tts.filename, tts.data);
    } catch (err) {
      console.log(`Failed to upload media: ${err.message}`);
      failed++;
      continue;
    }

    // Update note: append [sound:...] to sentence field
    const newSentence = currentSentence + `[sound:${tts.filename}]`;
    try {
      await anki.updateNoteFields({
        id: noteId,
        fields: { sentence: newSentence },
      });
      console.log(`OK (${tts.filename})`);
      updated++;
    } catch (err) {
      console.log(`Failed to update note: ${err.message}`);
      failed++;
    }

    // Delay between words
    if (i < total - 1 && delay > 0) {
      await sleep(delay);
    }
  }

  console.log('\n--- Summary ---');
  console.log(`Total:   ${total}`);
  console.log(`Updated: ${updated}`);
  console.log(`Skipped: ${skipped}`);
  console.log(`Failed:  ${failed}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
