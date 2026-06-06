export function buildNotedef(expression, dictNotes, context) {
  const tmpl = {
    css: '',
    expression,
    reading: '',
    extrainfo: '',
    definitions: [],
    sentence: context?.sentence || '',
    url: context?.url || '',
    audios: [],
  };

  if (!dictNotes?.length) return null;

  const note = { ...tmpl, ...dictNotes[0] };
  note.expression = expression;
  note.sentence = context?.sentence || '';
  note.url = context?.url || '';

  if (!note.definitions?.length) return null;

  note.definition = note.css + note.definitions[0];
  note.definitions = note.css + note.definitions.join('<hr>');
  return note;
}
