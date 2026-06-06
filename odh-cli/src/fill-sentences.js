#!/usr/bin/env node

/**
 * fill-sentences.js
 *
 * For each word with an empty sentence field in the KET deck:
 *   1. Generate a simple KET-level example sentence
 *   2. Update the note's sentence field
 *   3. Generate TTS audio and append [sound:...]
 *
 * Usage:
 *   node src/fill-sentences.js                          # fill all empty-sentence words
 *   node src/fill-sentences.js --word tiger             # single word
 *   node src/fill-sentences.js --dry-run                # preview only
 */

import { AnkiConnect } from './ankiconnect.js';
import { loadConfig } from './config.js';
import { generateTextAudio } from './tts.js';
import { Command } from 'commander';

const KET_SENTENCES = {
  actor: "My uncle is an <b>actor</b> in a TV show.",
  adventure: "We had a big <b>adventure</b> in the forest.",
  airport: "We went to the <b>airport</b> to meet Grandma.",
  anniversary: "Today is my parents' wedding <b>anniversary</b>.",
  bark: "The dog started to <b>bark</b> at the cat.",
  beginner: "I am a <b>beginner</b> at playing the guitar.",
  comfortable: "This sofa is very <b>comfortable</b>.",
  confirm: "Please <b>confirm</b> that you got my email.",
  cucumber: "I like <b>cucumber</b> in my salad.",
  danger: "The sign says '<b>Danger</b> — keep out!'",
  dirty: "My hands are <b>dirty</b> after playing outside.",
  farm: "We saw cows and sheep on the <b>farm</b>.",
  farmer: "The <b>farmer</b> grows vegetables on his land.",
  firecracker: "We lit a <b>firecracker</b> on New Year's Eve.",
  fireworks: "We watched the <b>fireworks</b> in the sky.",
  ginger: "I like <b>ginger</b> in my tea.",
  hamburger: "I ate a <b>hamburger</b> for lunch.",
  housework: "My mom does the <b>housework</b> every weekend.",
  inspire: "Her story will <b>inspire</b> you to work harder.",
  ladybird: "A red <b>ladybird</b> sat on the leaf.",
  litter: "Please don't drop <b>litter</b> on the ground.",
  market: "We buy fruit at the <b>market</b>.",
  mermaid: "The story is about a beautiful <b>mermaid</b>.",
  passport: "You need a <b>passport</b> to travel abroad.",
  password: "Type your <b>password</b> to log in.",
  popular: "This song is very <b>popular</b> with kids.",
  postcard: "I sent a <b>postcard</b> from my holiday.",
  professor: "The <b>professor</b> teaches history at the university.",
  pure: "This water is <b>pure</b> and clean.",
  purse: "She put her money in her <b>purse</b>.",
  retire: "My grandpa will <b>retire</b> next year.",
  shark: "A <b>shark</b> has many sharp teeth.",
  slipper: "I lost one <b>slipper</b> under the bed.",
  squirrel: "The <b>squirrel</b> climbed up the tree.",
  supermarket: "We buy food at the <b>supermarket</b>.",
  surf: "He wants to learn how to <b>surf</b>.",
  swimmer: "She is a good <b>swimmer</b>.",
  term: "The new school <b>term</b> starts in September.",
  thirteen: "My sister is <b>thirteen</b> years old.",
  tiger: "The <b>tiger</b> lives in the jungle.",
  transportation: "The bus is a kind of <b>transportation</b>.",
  traveller: "The <b>traveller</b> visited many countries.",
  turnip: "My grandmother grows <b>turnip</b> in her garden.",
  twirl: "The dancer can <b>twirl</b> around very fast.",
  university: "My brother studies at a big <b>university</b>.",
  verb: "'Run' is an action <b>verb</b>.",
  wardrobe: "Hang your coat in the <b>wardrobe</b>.",
  watermelon: "I love eating <b>watermelon</b> in summer.",
  worm: "There is a <b>worm</b> in the soil.",
  zipper: "I can't close the <b>zipper</b> on my jacket.",
  // Extra words that might appear
  color: "My favorite <b>color</b> is blue.",
  author: "The <b>author</b> wrote a wonderful book.",
  visitor: "We had a <b>visitor</b> at our house today.",
  discover: "I want to <b>discover</b> new things.",
  shoulder: "I hurt my <b>shoulder</b> when I fell.",
  stranger: "Don't talk to a <b>stranger</b>.",
  understand: "I <b>understand</b> the question now.",
  computer: "I use a <b>computer</b> for my homework.",
  grandmother: "My <b>grandmother</b> makes the best cookies.",
  grandfather: "My <b>grandfather</b> tells funny stories.",
  firecracker: "We lit a <b>firecracker</b> on New Year's Eve.",
  hamburger: "I ate a <b>hamburger</b> for lunch.",
  helicopter: "The <b>helicopter</b> flew over our house.",
  remember: "Please <b>remember</b> to bring your book.",
  wonderful: "What a <b>wonderful</b> day!",
  internet: "I use the <b>Internet</b> to do research.",
  lantern: "We made a <b>lantern</b> for the festival.",
  concert: "We went to a <b>concert</b> last night.",
  shoulder: "I hurt my <b>shoulder</b> when I fell.",
  stranger: "Don't talk to a <b>stranger</b>.",
  discover: "I want to <b>discover</b> new things.",
  cucumber: "I like <b>cucumber</b> in my salad.",
  watermelon: "I love eating <b>watermelon</b> in summer.",
  understand: "I <b>understand</b> the question now.",
  computer: "I use a <b>computer</b> for my homework.",
  grandmother: "My <b>grandmother</b> makes the best cookies.",
  grandfather: "My <b>grandfather</b> tells funny stories.",
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const program = new Command();
  program
    .name('fill-sentences')
    .description('Fill empty sentence fields in KET deck with example sentences + TTS audio')
    .option('--word <word>', 'Single word to process')
    .option('--dry-run', 'Preview only')
    .option('--config <path>', 'Config JSON path')
    .option('--voice <voice>', 'TTS voice')
    .option('--delay <ms>', 'Delay between words in ms', '100')
    .parse();

  const opts = program.opts();
  const options = loadConfig(opts.config);
  const voice = opts.voice || options.ttsVoice || 'en-US-AriaNeural';
  const delay = parseInt(opts.delay, 10);

  const anki = new AnkiConnect(options.ankiHost);
  const version = await anki.getVersion();
  if (!version) {
    console.error('Error: AnkiConnect not available.');
    process.exit(1);
  }
  console.log(`AnkiConnect: v${version}`);
  console.log(`Voice: ${voice}\n`);

  // Collect words to process
  let wordsToProcess = [];

  if (opts.word) {
    wordsToProcess = [opts.word];
  } else {
    // Scan all KET notes for empty sentences
    const noteIds = await anki.findNotes('deck:KET');
    const emptyWords = [];
    for (let i = 0; i < noteIds.length; i += 100) {
      const batch = noteIds.slice(i, i + 100);
      const infos = await anki.notesInfo(batch);
      for (const info of infos) {
        const sent = info.fields?.sentence?.value?.trim();
        if (!sent) {
          emptyWords.push({
            word: info.fields.expression.value.trim(),
            noteId: info.noteId,
          });
        }
      }
    }
    wordsToProcess = emptyWords;
  }

  // Filter to words we have sentences for
  const toProcess = wordsToProcess.filter((w) => {
    const word = typeof w === 'string' ? w : w.word;
    return KET_SENTENCES[word.toLowerCase()];
  });

  const skipped = wordsToProcess.filter((w) => {
    const word = typeof w === 'string' ? w : w.word;
    return !KET_SENTENCES[word.toLowerCase()];
  });

  if (skipped.length > 0) {
    console.log(`No pre-written sentence for: ${skipped.map(w => typeof w === 'string' ? w : w.word).join(', ')}`);
    console.log('');
  }

  console.log(`Words to process: ${toProcess.length}\n`);

  let updated = 0;
  let failed = 0;

  for (let i = 0; i < toProcess.length; i++) {
    const entry = toProcess[i];
    const word = typeof entry === 'string' ? entry : entry.word;
    const noteId = typeof entry === 'string' ? null : entry.noteId;

    process.stdout.write(`[${i + 1}/${toProcess.length}] ${word} ... `);

    // Find noteId if needed
    let nid = noteId;
    if (!nid) {
      const ids = await anki.findNotes(`deck:KET expression:"${word}"`);
      if (!ids?.length) {
        console.log('NOT FOUND');
        failed++;
        continue;
      }
      nid = ids[0];
    }

    const sentence = KET_SENTENCES[word.toLowerCase()];

    if (opts.dryRun) {
      console.log(`would add: "${sentence}"`);
      updated++;
      continue;
    }

    // Generate TTS first
    const cleanText = sentence.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const tts = generateTextAudio(cleanText, word, voice);
    if (!tts) {
      console.log('TTS failed');
      failed++;
      continue;
    }

    // Upload media
    try {
      await anki.storeMediaFile(tts.filename, tts.data);
    } catch (err) {
      console.log(`Upload failed: ${err.message}`);
      failed++;
      continue;
    }

    // Update note: sentence + audio
    const newSentence = sentence + `[sound:${tts.filename}]`;
    try {
      await anki.updateNoteFields({
        id: nid,
        fields: { sentence: newSentence },
      });
      console.log(`OK`);
      updated++;
    } catch (err) {
      console.log(`Update failed: ${err.message}`);
      failed++;
    }

    if (i < toProcess.length - 1 && delay > 0) {
      await sleep(delay);
    }
  }

  console.log('\n--- Summary ---');
  console.log(`Processed: ${toProcess.length}`);
  console.log(`Updated:   ${updated}`);
  console.log(`Failed:    ${failed}`);
  console.log(`Skipped (no sentence): ${skipped.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
