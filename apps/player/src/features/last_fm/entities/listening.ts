import type { PlaybackEvent, TrackMetadata } from '@musicbee-bridge/lastfm';

export type Sample = {
  status: string;
  positionMs: number;
  durationMs: number;
  track?: Omit<TrackMetadata, 'durationMs'> & { id: string };
  discontinuity?: boolean;
};

type Observation = { sample: Sample; now: number };
// A large gap could be sleep, buffering or loss of JS polling. Do not guess.
const maxSampleGapMs = 1500;

export function createListeningObserver(nextId: () => string) {
  let prior: Observation | undefined;
  let play: { id: string; listenedMs: number; threshold: number } | undefined;
  function end(): PlaybackEvent[] {
    const events: PlaybackEvent[] = play ? [{ type: 'ended', playId: play.id }] : [];
    prior = undefined;
    play = undefined;
    return events;
  }

  return {
    end,
    observe(sample: Sample, now: number): PlaybackEvent[] {
      const eligible = sample.track && sample.durationMs > 30_000;
      const replaced = prior?.sample.track?.id !== sample.track?.id || sample.status === 'ready';
      const events = !eligible || replaced ? end() : [];
      if (!eligible || !sample.track) return events;
      if (sample.status === 'playing' && !play) {
        const { artist, title, album } = sample.track;
        play = { id: nextId(), listenedMs: 0, threshold: Math.min(sample.durationMs / 2, 240_000) };
        events.push({ type: 'started', playId: play.id, startedAtMs: now,
          track: { artist, title, ...(album && { album }), durationMs: sample.durationMs } });
      }
      if (play && play.listenedMs < play.threshold && prior?.sample.status === 'playing' &&
          (sample.status === 'playing' || sample.status === 'ended') && !sample.discontinuity) {
        const wall = now - prior.now;
        const position = sample.positionMs - prior.sample.positionMs;
        if (wall > 0 && wall <= maxSampleGapMs && position > 0 && position <= wall + 150) {
          play.listenedMs += Math.min(wall, position);
          if (play.listenedMs >= play.threshold) events.push({ type: 'progress', playId: play.id, listenedMs: play.listenedMs });
        }
      }
      prior = { sample, now };
      if (sample.status === 'ended' || sample.status === 'error' || sample.status === 'empty') events.push(...end());
      return events;
    },
  };
}
