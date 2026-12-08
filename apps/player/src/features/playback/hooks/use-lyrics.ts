import { useEffect, useState } from 'react';
import type { LyricLine } from '../entities/lyrics';
import { formatTime } from '../entities/playback';
import { activeLyricIndex } from '../entities/lyrics';
import { audio } from '../service';

export type DisplayLyric = LyricLine & { timeLabel: string };

export function useLyrics(trackId: string | null, positionMs: number) {
  const [result, setResult] = useState<{ id: string; lines: DisplayLyric[] } | null>(null);
  useEffect(() => {
    if (!trackId) return;
    let active = true;
    void audio.lyrics(trackId).then(lines => {
      if (active) setResult({ id: trackId, lines: lines.map(line => ({ ...line, timeLabel: formatTime(Math.max(0, line.timeMs)) })) });
    }).catch(() => {
      if (active) setResult({ id: trackId, lines: [] });
    });
    return () => { active = false; };
  }, [trackId]);

  const lines = result?.id === trackId ? result.lines : undefined;
  return {
    lines,
    loading: Boolean(trackId && !lines),
    activeIndex: lines ? activeLyricIndex(lines, positionMs) : -1,
  };
}
