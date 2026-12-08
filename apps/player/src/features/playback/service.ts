import { Linking, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { z } from 'zod';
import { localTracksSchema, snapshotSchema, trackMetadataSchema } from './entities/playback';

import { maxLyricsLength, parseLyrics } from './entities/lyrics';
import { preferencesSchema } from './entities/library';
import type { Preferences } from './entities/library';
import type { PlaybackRate } from './entities/settings';

type NativeLocalAudio = {
  readCurrentTrackTags?: (id: string) => Promise<unknown>;
  readTrackArtwork?: (id: string) => Promise<unknown>;
  readTrackLyrics?: (id: string) => Promise<unknown>;
  readTrackMetadata?: (id: string) => Promise<unknown>;
  pickFolder?: () => Promise<unknown>;
  importDeviceLibrary?: () => Promise<unknown>;
  loadLibraryPreferences?: () => Promise<string>;
  saveLibraryPreferences?: (json: string) => Promise<void>;
  pick: () => Promise<unknown>;
  library: () => Promise<unknown>;
  load: (id: string) => Promise<unknown>;
  play: () => Promise<unknown>;
  pause: () => Promise<unknown>;
  seek: (ms: number) => Promise<unknown>;
  setPlaybackRate?: (rate: number) => Promise<void>;
  setVolume: (value: number) => Promise<unknown>;
  snapshot: () => Promise<unknown>;
};

const tagText = z.string().trim().min(1).max(500);
const tags = z.object({ title: tagText, artist: tagText, album: tagText.optional() });

const native = NativeModules.MusicBeeLocalAudio as NativeLocalAudio | undefined;
const requireNative = () => {
  if (!native) throw new Error('Native local audio unavailable');
  return native;
};

export const audio = {
  available: native !== undefined,
  observeExternalPlayback: Platform.OS === 'android',
  readCurrentTrackTags: async (id: string) => {
    const result = tags.safeParse(await native?.readCurrentTrackTags?.(id));
    return result.success ? result.data : null;
  },
  artwork: async (id: string) => {
    const value = await native?.readTrackArtwork?.(id);
    return typeof value === 'string' && value.length < 350000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : null;
  },
  lyrics: async (id: string) => {
    const text = await native?.readTrackLyrics?.(id);
    return typeof text === 'string' && text.length <= maxLyricsLength ? parseLyrics(text) : [];
  },
  metadata: async (id: string) => {
    const result = trackMetadataSchema.safeParse(await native?.readTrackMetadata?.(id));
    return result.success ? result.data : null;
  },
  foldersAvailable: typeof native?.pickFolder === 'function',
  deviceLibraryAvailable: typeof native?.importDeviceLibrary === 'function',
  preferencesAvailable: typeof native?.loadLibraryPreferences === 'function' && typeof native?.saveLibraryPreferences === 'function',
  pickFolder: async () => {
    const result = await requireNative().pickFolder?.();
    return result === null ? null : localTracksSchema.parse(result);
  },
  importDeviceLibrary: async () => {
    if (Platform.OS !== 'android') return null;
    const permission = Number(Platform.Version) >= 33 ? PermissionsAndroid.PERMISSIONS.READ_MEDIA_AUDIO : PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE;
    if (await PermissionsAndroid.request(permission) !== PermissionsAndroid.RESULTS.GRANTED) {
      throw Object.assign(new Error('Audio permission not granted'), { code: 'E_MEDIA_PERMISSION' });
    }
    return localTracksSchema.parse(await requireNative().importDeviceLibrary?.());
  },
  readPreferences: async () => preferencesSchema.parse(JSON.parse(await requireNative().loadLibraryPreferences?.() ?? '{}')),
  savePreferences: async (preferences: Preferences) => { await requireNative().saveLibraryPreferences?.(JSON.stringify(preferences)); },
  pick: async () => localTracksSchema.parse(await requireNative().pick()),
  library: async () => localTracksSchema.parse(await requireNative().library()),
  load: async (id: string) => snapshotSchema.parse(await requireNative().load(id)),
  play: async () => snapshotSchema.parse(await requireNative().play()),
  pause: async () => snapshotSchema.parse(await requireNative().pause()),
  seek: async (ms: number) => snapshotSchema.parse(await requireNative().seek(ms)),
  speedAvailable: typeof native?.setPlaybackRate === 'function',
  setPlaybackRate: async (rate: PlaybackRate) => { await requireNative().setPlaybackRate?.(rate); },
  openDeviceSettings: async () => { await Linking.openSettings(); },
  setVolume: async (volume: number) => { await requireNative().setVolume(volume); },
  snapshot: async () => snapshotSchema.parse(await requireNative().snapshot()),
};
