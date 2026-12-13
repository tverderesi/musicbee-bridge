import { z } from 'zod';

export const bytesPerGB = 1_000_000_000;
export const standardPhoneTargetGB = 170;
export const phoneTargetGBSchema = z.number().int().min(1).max(2_000);
export const phoneTargetBytes = (gb: number) => phoneTargetGBSchema.parse(gb) * bytesPerGB;

export function parsePhoneTargetInput(input: string): number | null {
  if (!/^[0-9]{1,4}$/.test(input)) return null;
  const parsed = phoneTargetGBSchema.safeParse(Number(input));
  return parsed.success ? parsed.data : null;
}
