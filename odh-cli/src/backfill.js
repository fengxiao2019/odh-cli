/**
 * backfill.js
 *
 * Scans an existing Anki deck for missing Sentence / Word Audio fields
 * and fills them using dictionary lookup.
 *
 * Per-word flow (deduplicated by expression):
 *   1. Dict lookup → extract sentence (first <span class='eng_sent'>) + audio URL (audios[0])
 *   2. For each note with that expression:
 *      - Sentence empty/bad & example available → update sentence field
 *      - Sentence exists & no [sound:...] → generate TTS → append [sound:...]
 *      - Audio empty & dict has audio URL → download mp3 → storeMediaFile → set audio=[sound:...]
 *
 * Modes:
 *   --backfill      Full repair (default)
 *   --stats         Scan-only, print gap statistics
 *   --limit N       Process at most N expressions
 *   --resume        Skip expressions already in the checkpoint file
 */

import fs from 'fs';
import path from 'path';
import { AnkiConnect } from './ankiconnect.js';
import { loadDictionary, lookupWord } from './dict-runner.js';
import { generateTextAudio } from './tts.js';

// ─── Utilities ──────────────────────────────────────────────────

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function stripHtml(html) {
  return html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ─── Sentence extraction ────────────────────────────────────────

function extractSentenceFromDefinition(definitionHtml) {
  if (!definitionHtml) return null;
  const match = definitionHtml.match(/<span\s+class=["']eng_sent["'][^>]*>(.+?)<\/span>/i);
  return match ? stripHtml(match[1]) || null : null;
}

const FALLBACK_SENTENCES = {
  optician: "I went to the <b>optician</b> to get new glasses.",
  juggler: "The <b>juggler</b> threw five balls into the air.",
  aspirin: "I took an <b>aspirin</b> for my headache.",
  atlas: "We looked at the <b>atlas</b> to find the country.",
  backpack: "I put my books in my <b>backpack</b> before school.",
  bedsit: "He lives in a small <b>bedsit</b> near the city centre.",
  blouse: "She wore a white <b>blouse</b> to the party.",
  boarder: "The <b>boarder</b> rents a room on the second floor.",
  bungalow: "My grandparents live in a cosy <b>bungalow</b> by the sea.",
  cafeteria: "We eat lunch in the school <b>cafeteria</b> every day.",
  commuter: "The <b>commuter</b> takes the train to work each morning.",
  companion: "My dog is my best <b>companion</b> on long walks.",
  cot: "The baby sleeps in a wooden <b>cot</b>.",
  cultivation: "The <b>cultivation</b> of rice needs a lot of water.",
  flour: "We need some <b>flour</b> to bake a cake.",
  pedagogy: "Good <b>pedagogy</b> helps students learn more effectively.",
  physio: "I visited the <b>physio</b> to help with my sore knee.",
  obesity: "Eating too much junk food can lead to <b>obesity</b>.",
  cremation: "<b>Cremation</b> is more common than burial in some countries.",
  envelope: "I put the letter in an <b>envelope</b> and posted it.",
  conduit: "The pipe acts as a <b>conduit</b> for water to flow through.",
  typography: "Good <b>typography</b> makes a website easier to read.",
};

function getExampleSentence(dictResult, expression) {
  if (dictResult?.[0]?.definitions?.[0]) {
    const fromDict = extractSentenceFromDefinition(dictResult[0].definitions[0]);
    if (fromDict) return fromDict;
  }
  return FALLBACK_SENTENCES[expression.toLowerCase()] || null;
}

// ─── Bad sentence detection ─────────────────────────────────────

function isBadSentence(sentenceHtml, expression) {
  const clean = sentenceHtml
    .replace(/<[^>]+>/g, '')
    .replace(/\[sound:[^\]]+\]/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return false;

  const wordOnly = clean.replace(/[.,;:!?'"()\[\]\s]+$/g, '').trim();
  if (wordOnly.toLowerCase() === expression.toLowerCase()) return true;
  if (wordOnly.toLowerCase() === expression.toLowerCase() + 's') return true;

  const words = clean.split(/\s+/);
  if (words.length <= 2) return true;

  if (/^[A-Z][a-z]+:/.test(clean) && words.length <= 4) return true;
  if (/^noun:?$/i.test(clean)) return true;
  if (/^Synonyms:/i.test(clean)) return true;

  const cjkCount = (clean.match(/[\u4e00-\u9fff\u3040-\u309f\u30a0-\u30ff]/g) || []).length;
  if (cjkCount > clean.length * 0.3) return true;

  return false;
}

// ─── Audio download ─────────────────────────────────────────────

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

// ─── Config validation ──────────────────────────────────────────

const FIELD_CHECKS = [
  ['expression', 'expression'],
  ['sentence', 'sentence'],
  ['audio', 'audio'],
  ['definition', 'definition'],
  ['url', 'url'],
];

/**
 * Validate that the configured field names exist in the Anki model.
 * Returns array of missing field names, or empty if all valid.
 */
async function validateConfig(anki, options) {
  const modelName = options.typename;
  if (!modelName) return ['typename not configured'];

  let modelNames;
  try {
    modelNames = await anki.invoke('modelNames');
  } catch {
    return ['could not fetch model names'];
  }

  if (!modelNames.includes(modelName)) {
    return [`model "${modelName}" not found. Available: ${modelNames.join(', ')}`];
  }

  let fieldNames;
  try {
    fieldNames = await anki.invoke('modelFieldNames', { modelName });
  } catch {
    return [`could not fetch fields for model "${modelName}"`];
  }

  const missing = [];
  for (const [key, field] of FIELD_CHECKS) {
    if (options[field] && !fieldNames.includes(options[field])) {
      missing.push(`${key} → "${options[field]}" (not in model)`);
    }
  }
  return missing;
}

// ─── Deck scanning ──────────────────────────────────────────────

/**
 * Scan deck and build needs map.
 * Returns { notesMap, needsMap, stats }
 */
async function scanDeck(anki, deckName, options) {
  const noteIds = await anki.findNotes(`deck:${deckName}`);
  if (!noteIds?.length) return { notesMap: new Map(), needsMap: new Map(), stats: null };

  const allNotes = [];
  for (let i = 0; i < noteIds.length; i += 100) {
    const batch = noteIds.slice(i, i + 100);
    const infos = await anki.notesInfo(batch);
    allNotes.push(...infos);
  }

  const needsMap = new Map();
  const stats = { total: 0, emptySentence: 0, badSentence: 0, missingSentenceAudio: 0, missingWordAudio: 0 };
  const sentenceField = options.sentence || 'sentence';
  const audioField = options.audio || 'audio';

  const exprField = options.expression || 'expression';

  for (const note of allNotes) {
    const expr = note.fields?.[exprField]?.value?.trim();
    if (!expr) continue;
    stats.total++;

    const sentence = note.fields?.[sentenceField]?.value || '';
    const audio = note.fields?.[audioField]?.value || '';
    const hasSentence = sentence.trim().length > 0;
    const sentenceIsBad = hasSentence && isBadSentence(sentence, expr);
    const hasSentenceAudio = sentence.includes('[sound:');
    const hasWordAudio = audio.trim().length > 0;

    if (!hasSentence) stats.emptySentence++;
    if (sentenceIsBad) stats.badSentence++;
    if (hasSentence && !hasSentenceAudio) stats.missingSentenceAudio++;
    if (!hasWordAudio) stats.missingWordAudio++;

    if (hasSentence && !sentenceIsBad && hasSentenceAudio && hasWordAudio) continue;

    let entry = needsMap.get(expr.toLowerCase());
    if (!entry) {
      entry = { noteIds: [], needsSentence: false, needsSentenceAudio: false, needsWordAudio: false };
      needsMap.set(expr.toLowerCase(), entry);
    }
    entry.noteIds.push(note.noteId);
    if (!hasSentence || sentenceIsBad) entry.needsSentence = true;
    if (sentenceIsBad || (hasSentence && !hasSentenceAudio)) entry.needsSentenceAudio = true;
    if (!hasWordAudio) entry.needsWordAudio = true;
  }

  const notesMap = new Map();
  for (const note of allNotes) {
    notesMap.set(note.noteId, note);
  }

  return { notesMap, needsMap, stats };
}

// ─── Checkpoint (resume) support ─────────────────────────────────

const CHECKPOINT_DIR = path.resolve('.odh-checkpoints');

function checkpointPath(deckName) {
  return path.join(CHECKPOINT_DIR, `${deckName}.json`);
}

function loadCheckpoint(deckName) {
  try {
    if (fs.existsSync(checkpointPath(deckName))) {
      return new Set(JSON.parse(fs.readFileSync(checkpointPath(deckName), 'utf8')));
    }
  } catch {}
  return new Set();
}

function saveCheckpoint(deckName, completed) {
  if (!fs.existsSync(CHECKPOINT_DIR)) fs.mkdirSync(CHECKPOINT_DIR, { recursive: true });
  fs.writeFileSync(checkpointPath(deckName), JSON.stringify([...completed]), 'utf8');
}

// ─── Stats entry point ──────────────────────────────────────────

/**
 * Stats-only mode: scan and print gap statistics, no modifications.
 */
export async function statsDeck({ deckName, options }) {
  const anki = new AnkiConnect(options.ankiHost);
  const version = await anki.getVersion();
  if (!version) {
    console.error('Error: AnkiConnect not available.');
    process.exit(1);
  }
  console.log(`AnkiConnect: v${version}`);
  console.log(`Deck: ${deckName}\n`);

  const configErrors = await validateConfig(anki, options);
  if (configErrors.length) {
    console.error('Config validation failed:');
    for (const e of configErrors) console.error(`  - ${e}`);
    process.exit(1);
  }

  console.log('Scanning deck...');
  const { stats } = await scanDeck(anki, deckName, options);
  if (!stats) {
    console.log('Deck is empty or not found.');
    return;
  }

  console.log(`\nDeck: ${deckName}  |  Total notes with expression: ${stats.total}`);
  console.log('─'.repeat(50));
  console.log(`  Empty sentences:         ${stats.emptySentence}`);
  console.log(`  Bad sentences:           ${stats.badSentence}`);
  console.log(`  Missing sentence audio:  ${stats.missingSentenceAudio}`);
  console.log(`  Missing word audio:      ${stats.missingWordAudio}`);
  console.log('─'.repeat(50));
}

// ─── Backfill entry point ───────────────────────────────────────

/**
 * Full backfill mode.
 */
export async function backfillDeck({
  deckName, options, dryRun = false, outputPath = null,
  limit = 0, resume = false,
}) {
  const anki = new AnkiConnect(options.ankiHost);
  const version = await anki.getVersion();
  if (!version) {
    console.error('Error: AnkiConnect not available. Open Anki with AnkiConnect add-on.');
    process.exit(1);
  }
  console.log(`AnkiConnect: v${version}`);
  console.log(`Deck: ${deckName}`);
  console.log(`Dictionary: ${options.dict}`);
  console.log(`Voice: ${options.ttsVoice}`);
  if (dryRun) console.log('Mode: DRY RUN');
  if (limit > 0) console.log(`Limit: ${limit} expressions`);
  console.log('');

  const configErrors = await validateConfig(anki, options);
  if (configErrors.length) {
    console.error('Config validation failed:');
    for (const e of configErrors) console.error(`  - ${e}`);
    process.exit(1);
  }

  await loadDictionary(options.dict, options);

  console.log('Scanning deck...');
  const { notesMap, needsMap } = await scanDeck(anki, deckName, options);
  console.log(`Found ${needsMap.size} unique expressions needing backfill.\n`);

  if (needsMap.size === 0) {
    console.log('Nothing to backfill.');
    return [];
  }

  const checkpoint = resume ? loadCheckpoint(deckName) : new Set();
  if (resume && checkpoint.size > 0) {
    console.log(`Resume: skipping ${checkpoint.size} already-completed expressions.\n`);
  }

  let expressionList = [...needsMap.entries()];
  if (limit > 0) expressionList = expressionList.slice(0, limit);

  const results = [];
  let processed = 0;

  for (const [exprKey, needs] of expressionList) {
    const firstNoteId = needs.noteIds[0];
    const firstNote = notesMap.get(firstNoteId);
    const exprField = options.expression || 'expression';
    const expression = firstNote?.fields?.[exprField]?.value?.trim() || exprKey;

    if (resume && checkpoint.has(expression.toLowerCase())) continue;

    processed++;
    process.stdout.write(
      `[${processed}/${Math.min(needsMap.size, limit || needsMap.size)}] ${expression} ... `
    );

    const reportEntry = {
      expression, noteIds: needs.noteIds,
      sentenceFilled: 0, sentenceAudioAdded: 0, wordAudioAdded: 0,
      errors: [],
    };

    // Dict lookup
    let dictResult = null;
    if (needs.needsSentence || needs.needsWordAudio) {
      dictResult = await lookupWord(expression, options.lookupRetries);
    }

    const exampleSentence = getExampleSentence(dictResult, expression);
    const audioUrl = dictResult?.[0]?.audios?.length > 0
      ? dictResult[0].audios[Number(options.preferredaudio) || 0]
      : null;

    // Apply to each note with this expression
    for (const noteId of needs.noteIds) {
      const note = notesMap.get(noteId);
      if (!note) continue;
      await processNote({
        note, noteId, expression, exampleSentence, audioUrl,
        options, anki, dryRun, reportEntry,
      });
    }

    console.log(formatStatusLine(reportEntry, needs, exampleSentence, audioUrl));
    results.push(reportEntry);

    if (!dryRun) {
      checkpoint.add(expression.toLowerCase());
      saveCheckpoint(deckName, checkpoint);
    }

    if (needs.needsSentence || needs.needsWordAudio) {
      if (processed < expressionList.length && options.lookupDelayMs > 0) {
        await sleep(options.lookupDelayMs);
      }
    }
  }

  printSummary(results);

  if (outputPath) {
    fs.writeFileSync(outputPath, JSON.stringify(results, null, 2), 'utf8');
    console.log(`Report: ${outputPath}`);
  }

  return results;
}

// ─── Per-note processing ────────────────────────────────────────

async function processNote({
  note, noteId, expression, exampleSentence, audioUrl,
  options, anki, dryRun, reportEntry,
}) {
  const sentenceField = options.sentence || 'sentence';
  const audioField = options.audio || 'audio';
  const currentSentence = note.fields?.[sentenceField]?.value || '';
  const currentAudio = note.fields?.[audioField]?.value || '';
  const hasSentence = currentSentence.trim().length > 0;
  const sentenceIsBad = hasSentence && isBadSentence(currentSentence, expression);
  const hasSentenceAudio = currentSentence.includes('[sound:');
  const needsReplaceSentence = (!hasSentence || sentenceIsBad) && exampleSentence;

  // 1. Fill / Replace Sentence
  const effectiveSentence = await fillSentence({
    currentSentence, exampleSentence, expression, sentenceIsBad,
    needsReplaceSentence, sentenceField, noteId, note, anki, dryRun, reportEntry,
  });

  // 2. Sentence Audio (TTS)
  const needsNewTts = needsReplaceSentence ||
    (!sentenceIsBad && !hasSentenceAudio && !effectiveSentence.includes('[sound:'));
  if (needsNewTts) {
    await addSentenceAudio({
      effectiveSentence, expression, sentenceField, noteId,
      options, anki, dryRun, reportEntry,
    });
  }

  // 3. Word Audio
  if (!currentAudio && audioUrl) {
    await addWordAudio({
      audioUrl, expression, audioField, noteId,
      options, anki, dryRun, reportEntry,
    });
  }
}

async function fillSentence({
  currentSentence, exampleSentence, expression, sentenceIsBad,
  needsReplaceSentence, sentenceField, noteId, note, anki, dryRun, reportEntry,
}) {
  if (!needsReplaceSentence) return currentSentence;

  const boldSentence = exampleSentence.replace(
    new RegExp(`\\b(${escapeRegex(expression)})\\b`, 'gi'),
    '<b>$1</b>'
  );

  if (dryRun) {
    const label = sentenceIsBad ? 'Replace' : 'Sentence';
    console.log(`\n    ${label} → "${boldSentence.substring(0, 60)}..."`);
    reportEntry.sentenceFilled++;
    return boldSentence;
  }

  try {
    await anki.updateNoteFields({ id: noteId, fields: { [sentenceField]: boldSentence } });
    note.fields[sentenceField] = { value: boldSentence, order: note.fields[sentenceField]?.order ?? 0 };
    reportEntry.sentenceFilled++;
    return boldSentence;
  } catch (err) {
    reportEntry.errors.push(`sentence fill failed: ${err.message}`);
    return currentSentence;
  }
}

async function addSentenceAudio({
  effectiveSentence, expression, sentenceField, noteId,
  options, anki, dryRun, reportEntry,
}) {
  const cleanText = stripHtml(effectiveSentence);
  if (!cleanText) return;

  if (dryRun) {
    console.log(`    TTS → ${cleanText.substring(0, 60)}...`);
    reportEntry.sentenceAudioAdded++;
    return;
  }

  const tts = generateTextAudio(cleanText, expression, options.ttsVoice, 2);
  if (!tts) return;

  try {
    await anki.storeMediaFile(tts.filename, tts.data);
    await anki.updateNoteFields({
      id: noteId,
      fields: { [sentenceField]: effectiveSentence + `[sound:${tts.filename}]` },
    });
    reportEntry.sentenceAudioAdded++;
  } catch (err) {
    reportEntry.errors.push(`sentence audio failed: ${err.message}`);
  }
}

async function addWordAudio({
  audioUrl, expression, audioField, noteId,
  options, anki, dryRun, reportEntry,
}) {
  const filename = `ODH_${options.dictSelected}_${encodeURIComponent(expression)}_0.mp3`;

  if (dryRun) {
    console.log(`    Word Audio → ${filename}`);
    reportEntry.wordAudioAdded++;
    return;
  }

  try {
    const audioData = await downloadAudio(audioUrl);
    if (!audioData) {
      reportEntry.errors.push('word audio download failed');
      return;
    }
    await anki.storeMediaFile(filename, audioData);
    await anki.updateNoteFields({ id: noteId, fields: { [audioField]: `[sound:${filename}]` } });
    reportEntry.wordAudioAdded++;
  } catch (err) {
    reportEntry.errors.push(`word audio failed: ${err.message}`);
  }
}

// ─── Reporting ──────────────────────────────────────────────────

function formatStatusLine(reportEntry, needs, exampleSentence, audioUrl) {
  const parts = [];
  if (reportEntry.sentenceFilled) {
    parts.push(`sentence×${reportEntry.sentenceFilled}`);
  } else if (needs.needsSentence && !exampleSentence) {
    parts.push('no example available');
  }
  if (reportEntry.sentenceAudioAdded) parts.push(`sentence-audio×${reportEntry.sentenceAudioAdded}`);
  if (reportEntry.wordAudioAdded) {
    parts.push(`word-audio×${reportEntry.wordAudioAdded}`);
  } else if (needs.needsWordAudio && !audioUrl) {
    parts.push('no audio in dict');
  }
  if (reportEntry.errors.length) parts.push(`${reportEntry.errors.length} errors`);
  return parts.length ? parts.join(', ') : 'ok (no changes)';
}

function printSummary(results) {
  const totalSentence = results.reduce((s, r) => s + r.sentenceFilled, 0);
  const totalSentenceAudio = results.reduce((s, r) => s + r.sentenceAudioAdded, 0);
  const totalWordAudio = results.reduce((s, r) => s + r.wordAudioAdded, 0);
  const totalErrors = results.reduce((s, r) => s + r.errors.length, 0);

  console.log('\n--- Summary ---');
  console.log(`Expressions processed: ${results.length}`);
  console.log(`Sentences filled:     ${totalSentence}`);
  console.log(`Sentence audio added: ${totalSentenceAudio}`);
  console.log(`Word audio added:     ${totalWordAudio}`);
  console.log(`Errors:               ${totalErrors}`);
}
