# odh-cli

Batch Anki card creation and maintenance CLI, powered by ODH dictionary scripts.

Create Anki flashcards from word lists + PDF books or SQLite corpus. Backfill missing sentences and audio on existing decks.

## Requirements

- **Node.js** >= 18
- **Anki** with [AnkiConnect](https://github.com/FooSoft/anki-connect) add-on running
- **edge-tts** (`pip install edge-tts`) for sentence TTS audio

## Install

```bash
cd odh-cli
npm install
```

## Quick start

### 1. Create cards from a word list

```bash
node src/cli.js --words data/week-13.csv --book book.pdf --config odh.config.json
```

Looks up each word in the dictionary (Collins by default), finds an example sentence in the PDF, generates TTS audio, and pushes cards to Anki. Automatically skips words that already exist in the target deck.

### 2. Backfill missing fields on an existing deck

```bash
node src/cli.js --backfill --deck ODH --config odh.config.json
```

Scans the deck and fills:
- **Empty or bad sentences** → example from dictionary
- **Missing sentence audio** → TTS `[sound:...]`  
- **Missing word audio** → pronunciation mp3 from dictionary

Use `--dry-run` to preview without modifying.

### 3. Build and query a corpus

```bash
# Import epub books into a searchable SQLite DB
node src/cli.js --import-corpus data/corpus.sqlite --epub-dir ~/books/

# Query a word
node src/cli.js --query "example" --corpus data/corpus.sqlite --limit 5
```

## Configuration

Copy `config.example.json` to `odh.config.json` and adjust:

```json
{
  "deckname": "KET",
  "typename": "ODH",
  "expression": "expression",
  "definition": "glossary",
  "sentence": "sentence",
  "url": "url",
  "audio": "audio",
  "sentenceAudio": "sentence",
  "tags": "ODH",
  "dict": "encn_Collins",
  "ttsVoice": "en-US-AriaNeural",
  "lookupDelayMs": 500,
  "ankiHost": "http://127.0.0.1:8765"
}
```

- `deckname` — Anki deck name
- `typename` — Anki note type / model name
- `expression` / `definition` / `sentence` / `audio` — field name mappings
- `dict` — dictionary script (pick from `src/dict/`, default `encn_Collins`)
- `ttsVoice` — edge-tts voice (list with `edge-tts --list-voices`)

## CLI reference

```
odh-cli [options]

Card creation:
  --words <path>        Word list file (.txt, .csv, .md)
  --book <path>         PDF book (repeatable)
  --corpus <path>       SQLite corpus DB for sentence lookup
  --config <path>       Config JSON (default: odh.config.json)
  --dry-run             Preview without pushing to Anki
  --output <path>       Write JSON report

Backfill:
  --backfill            Repair existing deck
  --stats               Scan deck, print gap stats (no changes)
  --deck <name>         Deck name (overrides config)
  --limit <N>           Process at most N expressions (with --backfill)
  --resume              Skip already-completed expressions (with --backfill)

Corpus:
  --import-corpus <path>  Build SQLite corpus from epubs
  --epub-dir <path>       Directory of epub files
  --epub <path>           Single epub (repeatable)
  --query <word>          Look up word in corpus
  --limit <N>             Max hits for --query
```

## Dictionary scripts

26 dictionary scripts bundled in `src/dict/`, originally from [ODH](https://github.com/ninja33/ODH). Default is `encn_Collins` (Collins English-Chinese). Others include:

`encn_Youdao`, `encn_Oxford`, `encn_Cambridge`, `encn_Baicizhan`, `enen_Collins`, `decn_Eudict`, `frcn_Eudict`, `escn_Spanishdict`, and more.

## License

Dictionary scripts retain their original ODH license. CLI code is MIT.
