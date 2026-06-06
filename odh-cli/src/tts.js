import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';

const DEFAULT_VOICE = 'en-US-AriaNeural';

/**
 * Generate MP3 audio from text using edge-tts (Microsoft Edge neural voices).
 *
 * @param {string} text - The sentence text (may contain HTML, stripped internally)
 * @param {string} word - The word being learned (for filename)
 * @param {string} [voice='en-US-AriaNeural'] - Edge-TTS voice name
 * @returns {{ filename: string, data: string }} | null
 */
export function generateTextAudio(text, word, voice = DEFAULT_VOICE, retries = 2) {
  // Strip HTML tags for clean TTS input
  const clean = text.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return null;

  const hash = crypto.createHash('md5').update(clean).digest('hex').slice(0, 8);
  const wordSafe = word.replace(/[^a-zA-Z0-9]/g, '_');
  const filename = `tts_${wordSafe}_${hash}.mp3`;
  const tmpDir = os.tmpdir();
  const mp3Path = path.join(tmpDir, filename);
  const textFile = path.join(tmpDir, `tts_${hash}.txt`);
  fs.writeFileSync(textFile, clean, 'utf8');

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      execSync(
        `edge-tts --voice "${voice}" -f "${textFile}" --write-media "${mp3Path}"`,
        { timeout: 30000, stdio: 'pipe' }
      );

      try { fs.unlinkSync(textFile); } catch {}

      if (!fs.existsSync(mp3Path)) return null;

      const data = fs.readFileSync(mp3Path);
      const base64 = data.toString('base64');
      try { fs.unlinkSync(mp3Path); } catch {}
      return { filename, data: base64 };
    } catch (err) {
      try { fs.unlinkSync(mp3Path); } catch {}
      if (attempt < retries) {
        console.warn(`  TTS attempt ${attempt + 1} failed, retrying...`);
      } else {
        try { fs.unlinkSync(textFile); } catch {}
        console.warn(`  TTS skipped after ${retries + 1} attempts: ${err.message}`);
        return null;
      }
    }
  }
  return null;
}
