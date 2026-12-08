import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import { BridgeError, type BridgeClient } from "@musicbee-bridge/client";
import {
  commitInputSchema, metadataPreviewInputSchema, playlistPreviewInputSchema,
  trackIdSchema, trackPageSchema, transactionIdSchema,
} from "@musicbee-bridge/shared";
import { createApprovalQueue } from "./approval-queue.ts";

const success = <T extends Record<string, unknown>>(value: T) => ({
  structuredContent: value,
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
});
const failure = (message: string) => ({
  isError: true as const, content: [{ type: "text" as const, text: message }],
});
async function result<T extends Record<string, unknown>>(action: () => Promise<T>) {
  try {
    return success(await action());
  } catch (error) {
    if (error instanceof BridgeError) return failure(error.message);
    return failure("MusicBee Bridge could not complete this request.");
  }
}
const readOnly = { readOnlyHint: true, openWorldHint: false };
const changesLibrary = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };

export function createServer(bridge: BridgeClient, writes = false) {
  const server = new McpServer({ name: "musicbee-bridge", version: "0.1.0" });
  server.registerTool("bridge_health", {
    description: "Check the local MusicBee plugin and its write permission.",
    inputSchema: z.object({}).strict(), annotations: readOnly,
  }, () => result(bridge.getHealth));
  server.registerTool("list_tracks", {
    description: "Read a page of MusicBee metadata, including genre.", inputSchema: trackPageSchema, annotations: readOnly,
  }, (input) => result(() => bridge.listTracks(input)));
  server.registerTool("list_genres", {
    description: "Read MusicBee genre counts.", inputSchema: z.object({}).strict(), annotations: readOnly,
  }, () => result(bridge.listGenres));
  server.registerTool("list_playlists", {
    description: "Read the MusicBee playlist catalog.", inputSchema: z.object({}).strict(), annotations: readOnly,
  }, () => result(bridge.listPlaylists));
  server.registerTool("get_playlist", {
    description: "Read one MusicBee playlist and its ordered track IDs.",
    inputSchema: z.object({ id: trackIdSchema }).strict(), annotations: readOnly,
  }, ({ id }) => result(() => bridge.getPlaylist(id)));

  if (!writes) return server;

  type Approval = { kind: "metadata" | "playlist"; details: string };
  const plans = createApprovalQueue<Approval>();
  const journal = createApprovalQueue<Approval>(Date.now, 60 * 60_000);
  const playlistMcpInput = playlistPreviewInputSchema.extend({
    expectedTrackIds: z.array(trackIdSchema).max(100),
    trackIds: z.array(trackIdSchema).max(100),
  });
  const metadataMcpInput = metadataPreviewInputSchema.refine(
    ({ edits }) => edits.length <= 25 && JSON.stringify(edits).length <= 8192,
    "Use at most 25 edits and 8192 characters per MCP request.",
  );

  server.registerTool("preview_metadata", {
    description: "Preview compare-and-set metadata changes. Does not modify tracks.",
    inputSchema: metadataMcpInput, annotations: { ...readOnly },
  }, (input) => result(async () => {
    const preview = await bridge.previewMetadata(input);
    plans.save(preview.planId, { kind: "metadata", details: JSON.stringify(preview.edits) });
    return preview;
  }));
  server.registerTool("preview_playlist", {
    description: "Preview replacing an existing playlist's ordered tracks. Does not modify the playlist.",
    inputSchema: playlistMcpInput, annotations: { ...readOnly },
  }, (input) => result(async () => {
    const preview = await bridge.previewPlaylist(input);
    plans.save(preview.planId, { kind: "playlist", details: JSON.stringify(preview) });
    return preview;
  }));
  const confirmationSchema = {
    type: "object" as const, properties: {
      approve: { type: "boolean" as const, title: "Apply this exact change?", default: false },
    }, required: ["approve"],
  };

  server.registerTool("commit_preview", {
    description: "Commit a preview produced in this session. Requires a separate human approval prompt.",
    inputSchema: commitInputSchema, annotations: changesLibrary,
  }, async ({ planId }, ctx) => {
    const plan = plans.take(planId);
    if (!plan) return failure("This preview is missing, expired, or already used. Generate a new preview.");
    try {
      const approval = await ctx.mcpReq.elicitInput({
        mode: "form",
        message: `Approve MusicBee ${plan.kind} plan ${planId}? Compare-and-set preview: ${plan.details}`,
        requestedSchema: confirmationSchema,
      }, { signal: ctx.mcpReq.signal });
      if (approval.action !== "accept" || approval.content?.approve !== true || ctx.mcpReq.signal.aborted) {
        return failure("Approval was not granted. No changes were sent.");
      }
    } catch {
      return failure("This host could not request approval. No changes were sent.");
    }
    return result(async () => {
      // Do not retry or claim failure after an ambiguous network result.
      const transaction = await (plan.kind === "metadata" ? bridge.commitMetadata(planId) : bridge.commitPlaylist(planId));
      try { journal.save(transaction.transactionId, plan); } catch { /* rollback can still be requested directly via REST */ }
      return transaction;
    });
  });

  server.registerTool("rollback_transaction", {
    description: "Request an approved inverse of a recent transaction from this MCP session.",
    inputSchema: z.object({ transactionId: transactionIdSchema }).strict(), annotations: changesLibrary,
  }, async ({ transactionId }, ctx) => {
    const plan = journal.take(transactionId);
    if (!plan) return failure("This transaction was not committed in this session, expired, or already used.");
    try {
      const approval = await ctx.mcpReq.elicitInput({
        mode: "form",
        message: `Roll back MusicBee transaction ${transactionId}? This reverses: ${plan.details}`,
        requestedSchema: confirmationSchema,
      }, { signal: ctx.mcpReq.signal });
      if (approval.action !== "accept" || approval.content?.approve !== true || ctx.mcpReq.signal.aborted) {
        return failure("Approval was not granted. No rollback was sent.");
      }
    } catch {
      return failure("This host could not request approval. No rollback was sent.");
    }
    return result(() => bridge.rollback(transactionId));
  });
  return server;
}
