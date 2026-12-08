export const maxLyricsLength = 256 * 1024;
const maxLines = 5000;
const timestamp = /^\[(\d{1,4}):([0-5]\d)(?:[.:](\d{1,3}))?\]/;
const offsetTag = /^\[offset:\s*([+-]?\d{1,7})\s*\]$/i;
const wordTimestamp = /<\d{1,4}:[0-5]\d(?:[.:]\d{1,3})?>/g;

export type LyricLine = { timeMs: number; text: string };

export function parseLyrics(source: string): LyricLine[] {
  if (source.length > maxLyricsLength) return [];
  const lines: LyricLine[] = [];
  let offset = 0;
  for (const raw of source.replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    let line = raw.trim();
    const offsetMatch = offsetTag.exec(line);
    if (offsetMatch) { offset = Number(offsetMatch[1]); continue; }
    const times: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = timestamp.exec(line)) !== null) {
      times.push(Number(match[1]) * 60_000 + Number(match[2]) * 1000 + Number((match[3] ?? '').padEnd(3, '0')));
      if (lines.length + times.length > maxLines) return [];
      line = line.slice(match[0].length);
    }
    if (times.length === 0 || /^\[(?:\d|[^\]]*:\s*)/.test(line)) continue;
    const text = line.replace(wordTimestamp, '').trim();
    for (const timeMs of times) lines.push({ timeMs, text });
  }
  const result: LyricLine[] = [];
  // A positive LRC offset advances the display. Keep signed times to preserve order before zero.
  for (const { timeMs, text } of lines.sort((a, b) => a.timeMs - b.timeMs)) {
    const adjusted = timeMs - offset;
    const previous = result.at(-1);
    if (previous?.timeMs === adjusted) {
      if (text && previous.text !== text) previous.text = previous.text ? previous.text + '\n' + text : text;
    } else result.push({ timeMs: adjusted, text });
  }
  return result;
}

export function activeLyricIndex(lines: readonly LyricLine[], positionMs: number): number {
  if (!Number.isFinite(positionMs)) return -1;
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (lines[mid]!.timeMs <= positionMs) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}
