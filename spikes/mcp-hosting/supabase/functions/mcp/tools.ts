// The spike's two tools. A fresh McpServer is built for every request,
// because Edge Functions keep no state between requests.

import { type AuthInfo, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { callerOf } from "./auth.ts";

export const SERVER_NAME = "beryl-mcp-spike";
export const SERVER_VERSION = "0.0.1";
export const NOTE_MAX_LENGTH = 280;

// Printable text only: no control characters other than tab and newline.
const CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F]/;

const noteSchema = z.object({
  note: z
    .string()
    .trim()
    .min(1, "note must not be empty")
    .max(NOTE_MAX_LENGTH, `note must be at most ${NOTE_MAX_LENGTH} characters`)
    .refine((value) => !CONTROL_CHARS.test(value), "note must not contain control characters"),
});

export function buildServer(authInfo: AuthInfo | undefined): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  const caller = callerOf(authInfo);

  server.registerTool(
    "ping_context",
    {
      title: "Ping context",
      description: "Return a small fixed summary that proves the connector works and who is calling.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => {
      const summary = {
        service: SERVER_NAME,
        version: SERVER_VERSION,
        status: "ok",
        caller: { userId: caller?.userId ?? null, clientId: caller?.clientId ?? null },
        tools: ["ping_context", "echo_note"],
      };
      return { content: [{ type: "text", text: JSON.stringify(summary) }] };
    },
  );

  server.registerTool(
    "echo_note",
    {
      title: "Echo note",
      description:
        `Accept a short note (1 to ${NOTE_MAX_LENGTH} characters) and return a confirmation. ` +
        "Stores nothing; it stands in for a real write tool.",
      inputSchema: noteSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ note }) => {
      // A real write tool would insert through an RLS-scoped Supabase client
      // built from authInfo.token, so the database enforces the caller's role.
      const confirmation = { accepted: true, note, length: note.length, userId: caller?.userId ?? null };
      return { content: [{ type: "text", text: JSON.stringify(confirmation) }] };
    },
  );

  return server;
}
