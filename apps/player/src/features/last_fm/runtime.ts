import { createLastFmScrobbler, createStringQueueStore } from '@musicbee-bridge/lastfm';
import type { SendScrobble } from '@musicbee-bridge/lastfm';
import { createListeningObserver } from './entities/listening';
import type { Sample } from './entities/listening';

export type Account = { scope: string; name: string };
type Issue = 'authorization' | 'connection' | 'session' | 'storage';
type View = { available: boolean; busy: boolean; account: Account | null; pending: number | null; issue: Issue | null; awaitingAuthorization: boolean };

export type Host = {
  restore(): Promise<Account | null>;
  startAuthorization(): Promise<'browser-open' | 'cancelled'>;
  finishAuthorization(): Promise<Account | null>;
  // Must persist opt-out before returning and retain no session key.
  disconnect(): Promise<void>;
  readQueue(key: string): Promise<string | null>;
  writeQueue(key: string, snapshot: string): Promise<void>;
  removeQueue(key: string): Promise<void>;
  send: SendScrobble;
};

export function createLastFmRuntime(host?: Host, now = Date.now, makeNonce = () => Math.random().toString(36).slice(2)) {
  let view: View = { available: Boolean(host), account: null, busy: false, pending: null, issue: null, awaitingAuthorization: false };
  const listeners = new Set<() => void>();
  function update(fields: Partial<View>) {
    view = { ...view, ...fields };
    listeners.forEach(listener => listener());
  }
  let sequence = 0;
  const nonce = makeNonce();
  const observer = createListeningObserver(() => `${now()}:${nonce}:${++sequence}`);
  const connector = host ? createLastFmScrobbler({
    now,
    queue: createStringQueueStore({ getItem: host.readQueue, setItem: host.writeQueue, removeItem: host.removeQueue }),
    send: host.send,
  }) : undefined;
  let bootstrapped = false;
  let epoch = 0;
  let flushing = false;
  let flushAgain = false;
  let purgeFailed = false;
  let purgeScope: string | undefined;

  async function flush() {
    if (!connector || !view.account) return;
    if (flushing) { flushAgain = true; return; }
    flushing = true;
    const generation = epoch;
    try {
      const result = await connector.flush();
      if (generation === epoch) update({ pending: result.pending, issue: result.blocked === 'session' ? 'session' :
        result.blocked === 'configuration' ? 'connection' : null });
    } catch {
      if (generation === epoch) update({ issue: 'storage' });
    } finally {
      flushing = false;
      if (flushAgain) { flushAgain = false; void flush(); }
    }
  }

  function attach(account: Account) {
    connector?.enable(account.scope);
    observer.end();
    update({ account, awaitingAuthorization: false, issue: null });
    void flush();
  }

  async function restore() {
    if (!host || bootstrapped || view.busy) return;
    bootstrapped = true;
    update({ busy: true });
    try {
      const account = await host.restore();
      if (account) attach(account);
    } catch { purgeFailed = true; update({ issue: 'storage' }); }
    finally { update({ busy: false }); }
  }
  async function connect() {
    if (!host || view.busy || view.account || purgeFailed) return;
    update({ busy: true, issue: null, awaitingAuthorization: false });
    try { update({ awaitingAuthorization: await host.startAuthorization() === 'browser-open' }); }
    catch { update({ issue: 'connection' }); }
    finally { update({ busy: false }); }
  }
  async function finish() {
    if (!host || view.busy || !view.awaitingAuthorization) return;
    update({ busy: true, issue: null });
    try {
      const account = await host.finishAuthorization();
      if (account) attach(account);
      else update({ issue: 'authorization' });
    } catch { update({ issue: 'connection' }); }
    finally { update({ busy: false }); }
  }
  async function disconnect() {
    if (!host || !connector || view.busy) return;
    epoch++;
    observer.end();
    purgeScope ??= view.account?.scope;
    update({ busy: true, account: null, pending: null, awaitingAuthorization: false, issue: null });
    try {
      // Disable invalidates in-flight generations synchronously. Persist native opt-out even
      // if queue deletion fails; either failure prevents reconnect until cleanup succeeds.
      const results = await Promise.allSettled([connector.disable(), host.disconnect()]);
      if (purgeScope) await host.removeQueue('musicbee-bridge.lastfm.queue.v1:' + encodeURIComponent(purgeScope));
      if (results[1].status === 'rejected') throw new Error('Last.fm opt-out failed');
      purgeFailed = false;
      purgeScope = undefined;
    } catch { purgeFailed = true; update({ issue: 'storage' }); }
    finally { update({ busy: false }); }
  }

  function observe(sample: Sample) {
    if (!view.account || !connector) return;
    const generation = epoch;
    for (const event of observer.observe(sample, now())) {
      void connector.consume(event).then(result => {
        if (result === 'queued' && generation === epoch) void flush();
        if (result === 'queue-full' && generation === epoch) update({ issue: 'storage' });
      }).catch(() => { if (generation === epoch) update({ issue: 'storage' }); });
    }
  }

  return { connect, disconnect, finish, flush, observe, restore, getSnapshot: () => view,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; } };
}
