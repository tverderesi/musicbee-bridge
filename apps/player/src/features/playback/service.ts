import { NativeModules } from 'react-native';
import { localTracksSchema, snapshotSchema } from './entities/playback';

type NativeLocalAudio = {
  pick: () => Promise<unknown>;
  library: () => Promise<unknown>;
  load: (id: string) => Promise<unknown>;
  play: () => Promise<unknown>;
  pause: () => Promise<unknown>;
  seek: (ms: number) => Promise<unknown>;
  setVolume: (value: number) => Promise<unknown>;
  snapshot: () => Promise<unknown>;
};

const native = NativeModules.MusicBeeLocalAudio as NativeLocalAudio | undefined;
const requireNative = () => {
  if (!native) throw new Error('Native local audio unavailable');
  return native;
};

export const audio = {
  available: native !== undefined,
  pick: async () => localTracksSchema.parse(await requireNative().pick()),
  library: async () => localTracksSchema.parse(await requireNative().library()),
  load: async (id: string) => snapshotSchema.parse(await requireNative().load(id)),
  play: async () => snapshotSchema.parse(await requireNative().play()),
  pause: async () => snapshotSchema.parse(await requireNative().pause()),
  seek: async (ms: number) => snapshotSchema.parse(await requireNative().seek(ms)),
  setVolume: async (volume: number) => { await requireNative().setVolume(volume); },
  snapshot: async () => snapshotSchema.parse(await requireNative().snapshot()),
};
