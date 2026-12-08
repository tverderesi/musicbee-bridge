import { useEffect, useMemo, useRef, useState } from 'react';
import { canObserveLastFm, observeLastFmPlayback } from '../../last_fm/service';
import { audio } from '../service';
import { clampPosition, emptySnapshot, enrichTrack, formatTime, mergeTracks, queuedNeighbor, shuffleTracks } from '../entities/playback';
import type { LocalTrack, Repeat, Snapshot } from '../entities/playback';
import { playbackRateSchema } from '../entities/settings';
import type { PlaybackRate } from '../entities/settings';
import { useSleepTimer } from './use-sleep-timer';

export function usePlayback() {
  const [queue, setQueue] = useState<LocalTrack[]>([]);
  const library = useRef(queue);
  const [order, setOrder] = useState<LocalTrack[] | null>(null);
  const [shuffled, setShuffled] = useState(false);
  const [repeat, setRepeat] = useState<Repeat>('off');
  const sequence = useRef<LocalTrack[] | null>(null);
  const unshuffled = useRef<LocalTrack[] | null>(null);
  const shuffleRef = useRef(false);
  const repeatRef = useRef<Repeat>('off');
  const [notice, setNotice] = useState<'folderEmpty' | null>(null);
  const trackById = useMemo(() => new Map(queue.map(track => [track.id, track])), [queue]);
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot);
  const state = useRef(snapshot);
  const [volume, setVolume] = useState(1);
  const currentVolume = useRef(1);
  const [speed, setSpeedState] = useState<PlaybackRate>(1);
  const [error, setError] = useState<'errorNative' | 'errorPlayback' | 'errorImportLimit' | 'errorMediaPermission' | null>(audio.available ? null : 'errorNative');
  const [artwork, setArtwork] = useState<{ id: string; uri: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const mounted = useRef(false);
  const generation = useRef(0);
  const lastFmTags = useRef<{ id: string; tags?: Awaited<ReturnType<typeof audio.readCurrentTrackTags>> } | null>(null);
  function apply(next: Snapshot, discontinuity = false) {
    const id = next.trackId;
    if (canObserveLastFm()) {
      if (next.status === 'ready' || !id) lastFmTags.current = null;
      if (id && next.durationMs > 30_000 && next.status === 'playing' && lastFmTags.current?.id !== id) {
        const request = { id };
        lastFmTags.current = request;
        void audio.readCurrentTrackTags(id).then(tags => {
          if (mounted.current && lastFmTags.current === request) lastFmTags.current = { id, tags };
        }).catch(() => { /* Untagged and unavailable files are not sent. */ });
      }
      const known = lastFmTags.current?.id === id ? lastFmTags.current?.tags : null;
      observeLastFmPlayback({ ...next, discontinuity, track: known && id ? { id, ...known } : undefined });
    } else if (lastFmTags.current) lastFmTags.current = null;

    state.current = next;
    if (mounted.current) setSnapshot(next);
  }

  async function run(action: () => Promise<void>) {
    if (running.current || !audio.available) return;
    running.current = true;
    generation.current += 1;
    setBusy(true);
    setError(null);
    setNotice(null);
    try { await action(); }
    catch (cause) {
      const code = typeof cause === 'object' && cause !== null && 'code' in cause ? cause.code : null;
      if (mounted.current) setError((code === 'E_LIBRARY_LIMIT' || code === 'FOLDER_LIMIT') ? 'errorImportLimit' : (code === 'E_MEDIA_PERMISSION' || code === 'MUSIC_PERMISSION') ? 'errorMediaPermission' : 'errorPlayback');
    }
    finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const sleepTimer = useSleepTimer(() => {
    if (running.current) return false;
    if (state.current.trackId) void run(async () => {
      const latest = await audio.snapshot();
      // Adopt an already-ended snapshot too, so polling cannot auto-advance
      // when the timer and the end of a track arrive together.
      apply(latest.status === 'playing' || audio.observeExternalPlayback ? await audio.pause() : latest);
    });
    return true;
  });

  async function loadAndPlay(track: LocalTrack) {
    apply(await audio.load(track.id));
    if (!sleepTimer.isDue()) apply(await audio.play());
  }

  const currentPoll = useRef(async () => {});
  currentPoll.current = async () => {
    const previous = state.current;
    if (sleepTimer.isDue() || running.current || !previous.trackId || (previous.status !== 'playing' && !audio.observeExternalPlayback)) return;
    const before = generation.current;
    try {
      const next = await audio.snapshot();
      if (!mounted.current || before !== generation.current || running.current) return;
      if (next.trackId !== previous.trackId || next.positionMs !== previous.positionMs || next.durationMs !== previous.durationMs || next.status !== previous.status) apply(next);
      if (next.status === 'error') setError('errorPlayback');
      if (next.status === 'ended' && previous.status !== 'ended') {
        const following = queuedNeighbor(sequence.current ?? library.current, next.trackId, 1, repeatRef.current, true);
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
        library.current = mergeTracks(saved, library.current);
        setQueue(library.current);
      }).catch(() => {
        if (restoring && library.current.length === 0) setError('errorPlayback');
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

  const loadedTrackId = snapshot.trackId;
  useEffect(() => {
    if (!loadedTrackId) return;
    let active = true;
    void audio.artwork(loadedTrackId).then(uri => {
      if (active && uri) setArtwork({ id: loadedTrackId, uri });
    }).catch(() => { /* Artwork is optional; a missing cover never blocks playback. */ });
    return () => { active = false; };
  }, [loadedTrackId]);

  useEffect(() => {
    if (!loadedTrackId) return;
    let active = true;
    void audio.metadata(loadedTrackId).then(metadata => {
      if (!active || !metadata || state.current.trackId !== loadedTrackId) return;
      const existing = library.current.find(track => track.id === loadedTrackId);
      if (!existing) return;
      const enriched = enrichTrack(existing, metadata);
      if (Object.keys(enriched).every(key => enriched[key as keyof LocalTrack] === existing[key as keyof LocalTrack])) return;
      const update = (track: LocalTrack) => track.id === loadedTrackId ? enriched : track;
      library.current = library.current.map(update);
      setQueue(library.current);
      if (sequence.current) {
        sequence.current = sequence.current.map(update);
        setOrder(sequence.current);
      }
      if (unshuffled.current) unshuffled.current = unshuffled.current.map(update);
    }).catch(() => { /* Embedded metadata is optional. Keep the indexed or filename fallback. */ });
    return () => { active = false; };
  }, [loadedTrackId]);

  function importTracks(pick: () => Promise<LocalTrack[] | null>, reportEmpty = false, replace = false) {
    return run(async () => {
      const tracks = await pick();
      if (!mounted.current || tracks === null) return;
      library.current = replace ? tracks : mergeTracks(library.current, tracks);
      if (replace && sequence.current) {
        const available = new Set(library.current.map(track => track.id));
        sequence.current = sequence.current.filter(track => available.has(track.id));
        unshuffled.current = unshuffled.current?.filter(track => available.has(track.id)) ?? null;
        setOrder(sequence.current);
      }
      setQueue(library.current);
      if (reportEmpty && tracks.length === 0) setNotice('folderEmpty');
    });
  }

  function replaceOrder(tracks: LocalTrack[], first: LocalTrack | undefined, shuffle: boolean) {
    unshuffled.current = tracks;
    sequence.current = shuffle ? shuffleTracks(tracks, first?.id ?? null) : tracks;
    setOrder(sequence.current);
  }

  const playingQueue = order ?? queue;
  return {
    library: queue, queue: playingQueue, snapshot, busy, error, notice, volume, shuffled, repeat,
    foldersAvailable: audio.foldersAvailable,
    sleepTimer,
    speed,
    speedAvailable: audio.speedAvailable,
    setSpeed: (value: PlaybackRate) => run(async () => {
      if (!audio.speedAvailable) return;
      const next = playbackRateSchema.parse(value);
      await audio.setPlaybackRate(next);
      if (mounted.current) setSpeedState(next);
    }),
    openDeviceSettings: () => run(audio.openDeviceSettings),
    deviceLibraryAvailable: audio.deviceLibraryAvailable,
    artwork: artwork?.id === loadedTrackId ? artwork?.uri : undefined,
    currentTrack: snapshot.trackId ? trackById.get(snapshot.trackId) : undefined,
    elapsedText: formatTime(snapshot.positionMs),
    durationText: formatTime(snapshot.durationMs),
    progressPercent: snapshot.durationMs > 0 ? Math.min(100, snapshot.positionMs / snapshot.durationMs * 100) : 0,
    canGoBack: queuedNeighbor(playingQueue, snapshot.trackId, -1, repeat) !== undefined,
    canGoForward: queuedNeighbor(playingQueue, snapshot.trackId, 1, repeat) !== undefined,
    addFiles: () => importTracks(audio.pick),
    addFolder: () => importTracks(audio.pickFolder, true),
    importDeviceLibrary: () => importTracks(audio.importDeviceLibrary, false, true),
    selectTrack: (track: LocalTrack, tracks?: LocalTrack[]) => run(async () => {
      if (tracks) replaceOrder(tracks, track, shuffleRef.current);
      await loadAndPlay(track);
    }),
    playCollection: (tracks: LocalTrack[], shuffle: boolean) => run(async () => {
      if (!tracks.length) return;
      shuffleRef.current = shuffle;
      setShuffled(shuffle);
      replaceOrder(tracks, undefined, shuffle);
      const track = sequence.current?.[0];
      if (track) await loadAndPlay(track);
    }),
    toggleShuffle: () => {
      const next = !shuffleRef.current;
      shuffleRef.current = next;
      setShuffled(next);
      const tracks = unshuffled.current ?? library.current;
      const active = tracks.find(track => track.id === state.current.trackId);
      replaceOrder(tracks, active, next);
    },
    cycleRepeat: () => {
      const next = repeatRef.current === 'off' ? 'all' : repeatRef.current === 'all' ? 'one' : 'off';
      repeatRef.current = next;
      setRepeat(next);
    },
    togglePlayback: () => run(async () => {
      if (state.current.status === 'playing') { apply(await audio.pause()); return; }
      if (state.current.trackId) {
        if (state.current.status === 'ended') apply(await audio.seek(0), true);
        if (!sleepTimer.isDue()) apply(await audio.play());
      } else {
        const track = (sequence.current ?? library.current)[0];
        if (track) await loadAndPlay(track);
      }
    }),
    skip: (offset: 1 | -1) => run(async () => {
      const track = queuedNeighbor(sequence.current ?? library.current, state.current.trackId, offset, repeatRef.current);
      if (track) await loadAndPlay(track);
    }),
    seekFraction: (fraction: number) => run(async () => {
      if (!state.current.trackId || !Number.isFinite(fraction)) return;
      apply(await audio.seek(clampPosition(state.current.durationMs * fraction, state.current.durationMs)), true);
    }),
    seekAt: (trackId: string, positionMs: number) => run(async () => {
      if (trackId !== state.current.trackId || !Number.isFinite(positionMs)) return;
      apply(await audio.seek(clampPosition(positionMs, state.current.durationMs)), true);
    }),
    seekRelative: (delta: number) => run(async () => {
      if (!state.current.trackId) return;
      apply(await audio.seek(clampPosition(state.current.positionMs + delta, state.current.durationMs)), true);
    }),
    adjustVolume: (delta: number) => run(async () => {
      const value = Math.round(Math.max(0, Math.min(1, currentVolume.current + delta)) * 10) / 10;
      await audio.setVolume(value);
      currentVolume.current = value;
      if (mounted.current) setVolume(value);
    }),
  };
}
