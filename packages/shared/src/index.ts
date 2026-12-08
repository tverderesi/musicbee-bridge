import * as z from "zod";

export const trackIdSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const planIdSchema = z.string().regex(/^[a-f0-9]{32}$/);
export const transactionIdSchema = planIdSchema;
const metadataValue = z.string().max(2048).regex(/^[^\u0000\r\n]*$/);
const trackSequence = z.array(trackIdSchema).max(5000);
export const healthSchema = z.object({ apiVersion: z.literal(1), writeEnabled: z.boolean() });
export const trackSchema = z.object({
  id: trackIdSchema, title: z.string(), artist: z.string(), album: z.string(), genre: z.string(),
});
export const tracksSchema = z.object({ items: z.array(trackSchema).max(200), total: z.number().int().nonnegative() });
export const trackPageSchema = z.object({
  offset: z.number().int().nonnegative().max(2147483647).optional(),
  limit: z.number().int().min(1).max(200).optional(),
}).strict();
export const genresSchema = z.object({
  items: z.array(z.object({ name: z.string(), trackCount: z.number().int().nonnegative() })),
});
export const playlistSummarySchema = z.object({ id: trackIdSchema, name: z.string() });
export const playlistsSchema = z.object({ items: z.array(playlistSummarySchema) });
export const playlistSchema = playlistSummarySchema.extend({ trackIds: z.array(trackIdSchema) });
export const metadataEditSchema = z.object({
  trackId: trackIdSchema, field: z.enum(["title", "artist", "album", "genre"]),
  expected: metadataValue, value: metadataValue,
}).strict();
const metadataEditsSchema = z.array(metadataEditSchema).min(1).max(100).superRefine((edits, ctx) => {
  const seen = new Set<string>();
  for (const [index, edit] of edits.entries()) {
    const key = `${edit.trackId.toLowerCase()}:${edit.field}`;
    if (seen.has(key)) ctx.addIssue({ code: "custom", message: "Duplicate track and field", path: [index] });
    seen.add(key);
  }
});
export const metadataPreviewInputSchema = z.object({ edits: metadataEditsSchema }).strict();
export const metadataPreviewSchema = z.object({ planId: planIdSchema, edits: metadataEditsSchema });
export const playlistPreviewInputSchema = z.object({
  playlistId: trackIdSchema, expectedTrackIds: trackSequence, trackIds: trackSequence,
}).strict();
export const playlistPreviewSchema = playlistPreviewInputSchema.extend({ planId: planIdSchema });
export const commitInputSchema = z.object({ planId: planIdSchema }).strict();
export const transactionSchema = z.object({ transactionId: transactionIdSchema });
export const httpErrorSchema = z.object({
  error: z.object({ code: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/), message: z.string() }),
});
export type MetadataPreviewInput = z.infer<typeof metadataPreviewInputSchema>;
export type PlaylistPreviewInput = z.infer<typeof playlistPreviewInputSchema>;
export type TrackPage = z.input<typeof trackPageSchema>;
