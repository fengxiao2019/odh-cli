import path from 'path';

const WS_NUMBER_RE = /WS(\d{2})_/i;

export function parseBookNumber(filePath) {
  const match = path.basename(filePath).match(WS_NUMBER_RE);
  return match ? parseInt(match[1], 10) : null;
}
