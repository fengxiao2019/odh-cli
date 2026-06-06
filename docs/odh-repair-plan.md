# ODH Deck Backfill Plan

## Problem

ODH deck (819 notes, model `ODH`) has field-level gaps:
- **6 notes** missing Sentence: `pillar`, `physio`, `corrosion`, `inhibit`, `fidelity` (×2)
- **~unknown notes** with Sentence but no `[sound:...]`
- **59 notes** missing Word Audio

## Design Decisions

| # | Decision |
|---|---|
| 1 | Backfill is a first-class operation alongside Card creation |
| 2 | Terms: **Backfill**, **Word Audio**, **Sentence Audio** (see CONTEXT.md) |
| 3 | Sentence from dict: parse `<span class='eng_sent'>` out of definition HTML |
| 4 | Word Audio: client-side `fetch()` mp3 → `storeMediaFile` → set `[sound:...]` in `audio` field |
| 5 | Scan all notes in deck (simple, 819 is small) |
| 6 | No example sentence in dict → skip that field, report |
| 7 | Single config file, `--deck ODH` overrides deckname |
| 8 | Read-only on all fields except `sentence` and `audio` |
| 9 | Unified per-word: one dict lookup → extract sentence + audio URL → apply all |
| 10 | Reuse `lookupDelayMs` (500ms) for rate limiting |
| 11 | Deduplicate by expression before dict lookups |
| 12 | Partial application: apply whatever dict returns per field |

## CLI

```
odh-cli --backfill --deck ODH [--config <path>] [--dry-run] [--output <path>]
```

- `--backfill` — backfill mode
- `--deck` — deck name (default from config)
- `--dry-run` — preview, no modifications
- `--output` — write JSON report

## Per-word flow

```
for each unique expression needing backfill:
  dict lookup (encn_Collins)
  if success:
    extract sentence from first <span class='eng_sent'>
    extract audio URL from audios[0]
  for each note with this expression:
    if sentence empty AND extracted sentence exists → update sentence field
    if sentence non-empty AND no [sound:...] → generate TTS → append [sound:...]
    if audio empty AND audio URL exists → download mp3 → storeMediaFile → set audio=[sound:...]
```

## Implementation

| File | Action |
|---|---|
| `src/backfill.js` | **New** — scan deck, identify gaps, dict lookup, fill sentence + audio |
| `src/cli.js` | Add `--backfill`, `--deck` options |
| `src/config.js` | Allow CLI `--deck` to override `deckname` |

## Edge Cases

| Case | Behavior |
|---|---|
| Dict lookup failure | Skip word, report |
| Dict has audio but no example sentence | Apply audio, skip sentence, report |
| Note with empty expression | Skip entirely |
| Sentence already has `[sound:...]` | Skip Sentence Audio |
| Dry-run | Print per-note changes, no modifications |
| Duplicate expressions | One dict lookup, apply to all notes |
