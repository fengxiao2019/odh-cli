/**
 * backfill.js
 *
 * Scans an existing Anki deck for missing Sentence / Word Audio fields
 * and fills them using dictionary lookup.
 *
 * Per-word flow (deduplicated by expression):
 *   1. Dict lookup → extract sentence (first <span class='eng_sent'>) + audio URL (audios[0])
 *   2. For each note with that expression:
 *      - Sentence empty & dict has example → update sentence field
 *      - Sentence exists & no [sound:...] → generate TTS → append [sound:...]
 *      - Audio empty & dict has audio URL → download mp3 → storeMediaFile → set audio=[sound:...]
 */

import { AnkiConnect } from './ankiconnect.js';
import { loadDictionary, lookupWord } from './dict-runner.js';
import { generateTextAudio } from './tts.js';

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
 * Extract the first English example sentence from a Collins definition HTML string.
 * Looks for <span class="eng_sent">...</span> inside <ul class="sents">.
 * Returns null if no example sentence found.
 */
function extractSentenceFromDefinition(definitionHtml) {
  if (!definitionHtml) return null;
  const match = definitionHtml.match(/<span\s+class=["']eng_sent["'][^>]*>(.+?)<\/span>/i);
  if (!match) return null;
  return stripHtml(match[1]) || null;
}

/**
 * Fallback example sentences for words Collins doesn't provide examples for.
 * KET-level, simple sentences with <b>word</b> markup.
 */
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

/**
 * Get an example sentence for a word: first try dict, then fallback.
 */
function getExampleSentence(dictResult, expression) {
  if (dictResult?.[0]?.definitions?.[0]) {
    const fromDict = extractSentenceFromDefinition(dictResult[0].definitions[0]);
    if (fromDict) return fromDict;
  }
  return FALLBACK_SENTENCES[expression.toLowerCase()] || null;
}

/**
 * Check if a sentence is "bad" — just the word itself, a heading, a fragment, or non-English.
 * Returns true if the sentence should be replaced with a dict example.
 */
function isBadSentence(sentenceHtml, expression) {
  const clean = sentenceHtml
    .replace(/<[^>]+>/g, '')
    .replace(/\[sound:[^\]]+\]/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return false; // empty is handled separately

  // Just the word itself (with optional plural -s, punctuation)
  const wordOnly = clean.replace(/[.,;:!?'"()\[\]\s]+$/g, '').trim();
  if (wordOnly.toLowerCase() === expression.toLowerCase()) return true;
  if (wordOnly.toLowerCase() === expression.toLowerCase() + 's') return true;

  // Word count ≤ 2 is almost certainly not a real sentence
  const words = clean.split(/\s+/);
  if (words.length <= 2) return true;

  // Starts/ends like a dictionary entry, heading, or label (colon, semicolon, no verb)
  if (/^[A-Z][a-z]+:/.test(clean) && words.length <= 4) return true;
  if (/^noun:?$/i.test(clean)) return true;
  if (/^Synonyms:/i.test(clean)) return true;

  // Mostly CJK characters (Chinese/Japanese) — not an English sentence
  const cjkCount = (clean.match(/[\u4e00-\u9fff\u3040-\u309f\u30a0-\u30ff]/g) || []).length;
  if (cjkCount > clean.length * 0.3) return true;

  return false;
}

/**
 * Download an audio file from a URL, return base64-encoded data.
 */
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

/**
 * Collect all notes from a deck and identify what each note needs.
 * Returns { notes, needsMap } where needsMap is expression → { noteIds, needsSentence, needsSentenceAudio, needsWordAudio }
 */
async function scanDeck(anki, deckName, options) {
  const noteIds = await anki.findNotes(`deck:${deckName}`);
  if (!noteIds?.length) return { notes: [], needsMap: new Map() };

  const allNotes = [];
  for (let i = 0; i < noteIds.length; i += 100) {
    const batch = noteIds.slice(i, i + 100);
    const infos = await anki.notesInfo(batch);
    allNotes.push(...infos);
  }

  // Build needs map: expression → { noteIds, needsSentence, needsSentenceAudio, needsWordAudio }
  const needsMap = new Map();

  for (const note of allNotes) {
    const expr = note.fields?.expression?.value?.trim();
    if (!expr) continue;

    const sentenceField = options.sentence || 'sentence';
    const audioField = options.audio || 'audio';
    const sentence = note.fields?.[sentenceField]?.value || '';
    const audio = note.fields?.[audioField]?.value || '';
    const hasSentence = sentence.trim().length > 0;
    const sentenceIsBad = hasSentence && isBadSentence(sentence, expr);
    const hasSentenceAudio = sentence.includes('[sound:');
    const hasWordAudio = audio.trim().length > 0;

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

  return { notesMap, needsMap };
}

/**
 * Main backfill entry point.
 */
export async function backfillDeck({ deckName, options, dryRun = false, outputPath = null }) {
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
  if (dryRun) console.log('Mode: DRY RUN\n');
  else console.log('');

  await loadDictionary(options.dict, options);

  console.log('Scanning deck...');
  const { notesMap, needsMap } = await scanDeck(anki, deckName, options);
  console.log(`Found ${needsMap.size} unique expressions needing backfill.\n`);

  if (needsMap.size === 0) {
    console.log('Nothing to backfill.');
    return [];
  }

  const results = [];
  let i = 0;

  for (const [exprKey, needs] of needsMap) {
    i++;
    // Get original expression from first note
    const firstNoteId = needs.noteIds[0];
    const firstNote = notesMap.get(firstNoteId);
    const expression = firstNote?.fields?.expression?.value?.trim() || exprKey;

    process.stdout.write(`[${i}/${needsMap.size}] ${expression} ... `);

    const reportEntry = {
      expression,
      noteIds: needs.noteIds,
      sentenceFilled: 0,
      sentenceAudioAdded: 0,
      wordAudioAdded: 0,
      skipped: 0,
      errors: [],
    };

    // Dict lookup
    let dictResult = null;
    if (needs.needsSentence || needs.needsWordAudio) {
      dictResult = await lookupWord(expression, options.lookupRetries);
    }

    // Extract sentence from dict (with fallback)
    let exampleSentence = getExampleSentence(dictResult, expression);

    // Extract audio URL from dict
    let audioUrl = null;
    if (dictResult?.[0]?.audios?.length > 0) {
      audioUrl = dictResult[0].audios[Number(options.preferredaudio) || 0];
    }

    // Apply to each note with this expression
    for (const noteId of needs.noteIds) {
      const note = notesMap.get(noteId);
      if (!note) continue;

      const sentenceField = options.sentence || 'sentence';
      const audioField = options.audio || 'audio';
      const currentSentence = note.fields?.[sentenceField]?.value || '';
      const currentAudio = note.fields?.[audioField]?.value || '';
      const hasSentence = currentSentence.trim().length > 0;
      const sentenceIsBad = hasSentence && isBadSentence(currentSentence, expression);
      const hasSentenceAudio = currentSentence.includes('[sound:');
      const needsReplaceSentence = (!hasSentence || sentenceIsBad) && exampleSentence;

      // 1. Fill / Replace Sentence
      let effectiveSentence = currentSentence;
      if (needsReplaceSentence) {
        // Strip any old [sound:...] from the example sentence (it'll get fresh TTS)
        const cleanExample = exampleSentence;
        const boldSentence = cleanExample.replace(
          new RegExp(`\\b(${escapeRegex(expression)})\\b`, 'gi'),
          '<b>$1</b>'
        );
        if (dryRun) {
          const label = sentenceIsBad ? 'Replace' : 'Sentence';
          console.log(`\n    ${label} → "${boldSentence.substring(0, 60)}..."`);
          effectiveSentence = boldSentence;
          reportEntry.sentenceFilled++;
        } else {
          try {
            await anki.updateNoteFields({ id: noteId, fields: { [sentenceField]: boldSentence } });
            note.fields[sentenceField] = { value: boldSentence, order: note.fields[sentenceField]?.order ?? 0 };
            effectiveSentence = boldSentence;
            reportEntry.sentenceFilled++;
          } catch (err) {
            reportEntry.errors.push(`sentence fill failed: ${err.message}`);
          }
        }
      }

      // 2. Sentence Audio (TTS)
      // After replacing a bad sentence, always regenerate TTS.
      // But if sentence is bad and we have no replacement, skip TTS entirely.
      const needsNewTts = needsReplaceSentence
        ? true
        : (!sentenceIsBad && !hasSentenceAudio && !effectiveSentence.includes('[sound:'));

      if (needsNewTts) {
        const cleanText = stripHtml(effectiveSentence);
        if (cleanText) {
          if (dryRun) {
            console.log(`    TTS → ${cleanText.substring(0, 60)}...`);
            reportEntry.sentenceAudioAdded++;
          } else {
            const tts = generateTextAudio(cleanText, expression, options.ttsVoice);
            if (tts) {
              try {
                await anki.storeMediaFile(tts.filename, tts.data);
                const newValue = effectiveSentence + `[sound:${tts.filename}]`;
                await anki.updateNoteFields({ id: noteId, fields: { [sentenceField]: newValue } });
                reportEntry.sentenceAudioAdded++;
              } catch (err) {
                reportEntry.errors.push(`sentence audio failed: ${err.message}`);
              }
            }
          }
        }
      }

      // 3. Word Audio
      if (!currentAudio && audioUrl) {
        const filename = `ODH_${options.dictSelected}_${encodeURIComponent(expression)}_0.mp3`;
        if (dryRun) {
          console.log(`    Word Audio → ${filename}`);
          reportEntry.wordAudioAdded++;
        } else {
          try {
            const audioData = await downloadAudio(audioUrl);
            if (audioData) {
              await anki.storeMediaFile(filename, audioData);
              await anki.updateNoteFields({ id: noteId, fields: { [audioField]: `[sound:${filename}]` } });
              reportEntry.wordAudioAdded++;
            } else {
              reportEntry.errors.push('word audio download failed');
            }
          } catch (err) {
            reportEntry.errors.push(`word audio failed: ${err.message}`);
          }
        }
      }
    }

    // Status line
    const parts = [];
    if (reportEntry.sentenceFilled) parts.push(`sentence×${reportEntry.sentenceFilled}`);
    else if (needs.needsSentence && !exampleSentence) parts.push('no example available');
    if (reportEntry.sentenceAudioAdded) parts.push(`sentence-audio×${reportEntry.sentenceAudioAdded}`);
    if (reportEntry.wordAudioAdded) parts.push(`word-audio×${reportEntry.wordAudioAdded}`);
    else if (needs.needsWordAudio && !audioUrl) parts.push('no audio in dict');
    if (reportEntry.errors.length) parts.push(`${reportEntry.errors.length} errors`);

    console.log(parts.length ? parts.join(', ') : 'ok (no changes)');
    results.push(reportEntry);

    // Delay between dict lookups (only if we actually called the dict)
    if (needs.needsSentence || needs.needsWordAudio) {
      if (i < needsMap.size && options.lookupDelayMs > 0) {
        await sleep(options.lookupDelayMs);
      }
    }
  }

  // Print summary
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

  if (outputPath) {
    const fs = await import('fs');
    fs.writeFileSync(outputPath, JSON.stringify(results, null, 2), 'utf8');
    console.log(`Report: ${outputPath}`);
  }

  return results;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
