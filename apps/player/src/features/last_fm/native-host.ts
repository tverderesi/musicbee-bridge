import { NativeModules } from 'react-native';
import { z } from 'zod';
import type { Host } from './runtime';

const account = z.object({ scope: z.uuid(), name: z.string().min(1).max(256) });
const sendOutcome = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('accepted') }),
  z.object({ kind: z.literal('ignored'), code: z.number().int() }),
  z.object({ kind: z.literal('uncertain') }),
  z.object({ kind: z.literal('retry'), retryAfterMs: z.number().nonnegative().optional() }),
  z.object({ kind: z.literal('blocked'), reason: z.enum(['session', 'configuration']) }),
]);
type NativeHost = {
  version?: number;
  restore(): Promise<unknown>;
  startAuthorization(): Promise<unknown>;
  finishAuthorization(): Promise<unknown>;
  disconnect(): Promise<void>;
  readQueue(key: string): Promise<string | null>;
  writeQueue(key: string, snapshot: string): Promise<void>;
  removeQueue(key: string): Promise<void>;
  submit(requestId: string, scope: string, track: { artist: string; title: string; album?: string; durationMs: number },
    startedAtMs: number): Promise<unknown>;
  abort(requestId: string): void;
};
const native = NativeModules.MusicBeeLastFm as NativeHost | undefined;
let sequence = 0;
export const host: Host | undefined = native?.version === 1 ? {
  restore: async () => account.nullable().parse(await native.restore()),
  startAuthorization: async () => z.enum(['browser-open', 'cancelled']).parse(await native.startAuthorization()),
  finishAuthorization: async () => account.nullable().parse(await native.finishAuthorization()),
  disconnect: () => native.disconnect(),
  readQueue: key => native.readQueue(key),
  writeQueue: (key, snapshot) => native.writeQueue(key, snapshot),
  removeQueue: key => native.removeQueue(key),
  async send(scope, { track, startedAtMs }, signal) {
    if (signal.aborted) return { kind: 'retry' };
    const id = String(++sequence);
    const abort = () => native.abort(id);
    signal.addEventListener('abort', abort, { once: true });
    try {
      return sendOutcome.parse(await native.submit(id, scope, {
        artist: track.artist, title: track.title, ...(track.album && { album: track.album }), durationMs: track.durationMs,
      }, startedAtMs));
    } catch { return { kind: 'uncertain' }; }
    finally { signal.removeEventListener('abort', abort); }
  },
} : undefined;
