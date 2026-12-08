import { host } from './native-host';
import { createLastFmRuntime } from './runtime';
import type { Sample } from './entities/listening';

export const lastFm = createLastFmRuntime(host);
export const observeLastFmPlayback = (sample: Sample) => lastFm.observe(sample);
export const canObserveLastFm = () => lastFm.getSnapshot().account !== null;
