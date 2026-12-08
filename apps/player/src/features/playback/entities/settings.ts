import { z } from 'zod';

export const sleepMinutes = [15, 30, 45, 60] as const;
export const playbackRates = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export const playbackRateSchema = z.literal(playbackRates);
export type PlaybackRate = z.infer<typeof playbackRateSchema>;
export type SleepMinutes = typeof sleepMinutes[number];

export const sleepDeadline = (now: number, minutes: SleepMinutes) => now + minutes * 60_000;
export const sleepSecondsRemaining = (deadline: number, now: number) =>
  Math.max(0, Math.ceil((deadline - now) / 1000));
