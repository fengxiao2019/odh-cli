export function formatNote(notedef, options, extraTags = []) {
  if (!options.deckname || !options.typename || !options.expression) return null;

  const note = {
    deckName: options.deckname,
    modelName: options.typename,
    options: { allowDuplicate: !!options.duplicate },
    fields: {},
    tags: [],
  };

  const fieldnames = [
    'expression',
    'reading',
    'extrainfo',
    'definition',
    'definitions',
    'sentence',
    'url',
  ];
  for (const fieldname of fieldnames) {
    if (!options[fieldname]) continue;
    note.fields[options[fieldname]] = notedef[fieldname] ?? '';
  }

  const tags = (options.tags || '').trim();
  if (tags) note.tags = tags.split(/\s+/);
  for (const t of extraTags) {
    if (t && !note.tags.includes(t)) note.tags.push(t);
  }

  if (options.audio && notedef.audios?.length > 0) {
    note.fields[options.audio] = note.fields[options.audio] || '';
    let audionumber = Number(options.preferredaudio);
    audionumber = audionumber && notedef.audios[audionumber] ? audionumber : 0;
    const audiofile = notedef.audios[audionumber];
    note.audio = {
      url: audiofile,
      filename: `ODH_${options.dictSelected}_${encodeURIComponent(notedef.expression)}_${audionumber}.mp3`,
      fields: [options.audio],
    };
  }

  // Sentence TTS audio: append [sound:...] tag to the sentence field
  if (options.sentenceAudio && notedef.sentenceAudioFileName && notedef.sentence) {
    const fieldName = options.sentenceAudio;
    note.fields[fieldName] = (note.fields[fieldName] || '') +
      `[sound:${notedef.sentenceAudioFileName}]`;
  }

  return note;
}
