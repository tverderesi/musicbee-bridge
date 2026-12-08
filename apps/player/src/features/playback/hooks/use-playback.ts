import { useEffect, useRef, useState } from 'react';
import { audio } from '../service';
import { adjacentTrack, clampPosition, emptySnapshot, formatTime, mergeTracks } from '../entities/playback';
import type { LocalTrack, Snapshot } from '../entities/playback';

export function usePlayback() {
  const [queue, setQueue] = useState<LocalTrack[]>([]);
  const currentQueue = useRef(queue);
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot);
  const state = useRef(snapshot);
  const [volume, setVolume] = useState(1);
  const currentVolume = useRef(1);
  const [error, setError] = useState<'errorNative' | 'errorPlayback' | null>(audio.available ? null : 'errorNative');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const mounted = useRef(false);
  const generation = useRef(0);
  function apply(next: Snapshot) {
    state.current = next;
    if (mounted.current) setSnapshot(next);
  }

  async function run(action: () => Promise<void>) {
    if (running.current || !audio.available) return;
    running.current = true;
    generation.current += 1;
    setBusy(true);
    setError(null);
    try { await action(); }
    catch { if (mounted.current) setError('errorPlayback'); }
    finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function loadAndPlay(track: LocalTrack) {
    apply(await audio.load(track.id));
    apply(await audio.play());
  }

  const currentPoll = useRef(async () => {});
  currentPoll.current = async () => {
    if (running.current || state.current.status !== 'playing') return;
    const before = generation.current;
    try {
      const next = await audio.snapshot();
      if (!mounted.current || before !== generation.current || running.current) return;
      apply(next);
      if (next.status === 'error') setError('errorPlayback');
      if (next.status === 'ended') {
        const following = adjacentTrack(currentQueue.current, next.trackId, 1);
        if (following) void run(() => loadAndPlay(following));
      }
    } catch {
      if (mounted.current && before === generation.current) {
        setError('errorPlayback');
        apply({ ...state.current, status: 'error' });
      }
    }
  };

  useEffect(() => {
    mounted.current = true;
    let restoring = true;
    if (audio.available) {
      void audio.library().then((saved) => {
        if (!restoring) return;
        currentQueue.current = mergeTracks(saved, currentQueue.current);
        setQueue(currentQueue.current);
      }).catch(() => {
        if (restoring && currentQueue.current.length === 0) setError('errorPlayback');
      });
    }
    const interval = setInterval(() => { void currentPoll.current(); }, 350);
    return () => {
      restoring = false;
      clearInterval(interval);
      mounted.current = false;
      generation.current += 1;
    };
  }, []);

  return {
    queue, snapshot, busy, error, volume,
    currentTitle: queue.find(track => track.id === snapshot.trackId)?.title,
    elapsedText: formatTime(snapshot.positionMs),
    durationText: formatTime(snapshot.durationMs),
    progressPercent: snapshot.durationMs > 0 ? Math.min(100, snapshot.positionMs / snapshot.durationMs * 100) : 0,
    canGoBack: adjacentTrack(queue, snapshot.trackId, -1) !== undefined,
    canGoForward: adjacentTrack(queue, snapshot.trackId, 1) !== undefined,
    addFiles: () => run(async () => {
      const tracks = await audio.pick();
      if (!mounted.current) return;
      currentQueue.current = mergeTracks(currentQueue.current, tracks);
      setQueue(currentQueue.current);
    }),
    selectTrack: (track: LocalTrack) => run(() => loadAndPlay(track)),
    togglePlayback: () => run(async () => {
      if (state.current.status === 'playing') { apply(await audio.pause()); return; }
      if (state.current.trackId) {
        if (state.current.status === 'ended') apply(await audio.seek(0));
        apply(await audio.play());
      } else if (currentQueue.current[0]) {
        await loadAndPlay(currentQueue.current[0]);
      }
    }),
    skip: (offset: 1 | -1) => run(async () => {
      const track = adjacentTrack(currentQueue.current, state.current.trackId, offset);
      if (track) await loadAndPlay(track);
    }),
    seekRelative: (delta: number) => run(async () => {
      if (!state.current.trackId) return;
      apply(await audio.seek(clampPosition(state.current.positionMs + delta, state.current.durationMs)));
    }),
    adjustVolume: (delta: number) => run(async () => {
      const value = Math.round(Math.max(0, Math.min(1, currentVolume.current + delta)) * 10) / 10;
      await audio.setVolume(value);
      currentVolume.current = value;
      if (mounted.current) setVolume(value);
    }),
  };
}
