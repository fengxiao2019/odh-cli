export class AnkiConnect {
  constructor(host = 'http://127.0.0.1:8765') {
    this.host = host;
    this.version = 6;
  }

  async invoke(action, params = {}, timeout = 10000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(this.host, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, version: this.version, params }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      return data.result;
    } finally {
      clearTimeout(timer);
    }
  }

  async getVersion() {
    try {
      return await this.invoke('version', {}, 3000);
    } catch {
      return null;
    }
  }

  async addNote(note) {
    if (!note) return null;
    return this.invoke('addNote', { note });
  }

  async storeMediaFile(filename, data) {
    return this.invoke('storeMediaFile', { filename, data });
  }

  async findNotes(query) {
    return this.invoke('findNotes', { query });
  }

  async notesInfo(notes) {
    return this.invoke('notesInfo', { notes });
  }

  async updateNoteFields(note) {
    return this.invoke('updateNoteFields', { note });
  }
}
