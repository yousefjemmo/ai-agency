// The agency tool server. Claude Code starts one copy per agent run and talks
// to it over stdin/stdout. It only offers the calling agent's allowed tools.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import postgres from "postgres";
import { isAgentId } from "./roster";
import { allowedTools, ImageResult, runTool, TOOL_DEFS, ToolError } from "./tools";

async function main() {
  const agentId = process.env.AGENT_ID ?? "";
  const taskId = process.env.TASK_ID || null;
  const url = process.env.DATABASE_URL;
  if (!isAgentId(agentId) || !url) {
    console.error("agency tool server: AGENT_ID and DATABASE_URL are required");
    process.exit(1);
  }
  const sql = postgres(url, { max: 2, onnotice: () => {} });
  const server = new McpServer({ name: "agency", version: "1.0.0" });

  for (const name of allowedTools(agentId)) {
    const def = TOOL_DEFS[name];
    server.registerTool(
      name,
      { description: def.description, inputSchema: def.input as never },
      (async (args: Record<string, unknown>) => {
        try {
          const result = await runTool({ sql, agentId, taskId }, name, args ?? {});
          if (result instanceof ImageResult) {
            return {
              content: [
                { type: "text" as const, text: result.text },
                ...result.images.flatMap((img) => [
                  { type: "text" as const, text: `[${img.label}]` },
                  { type: "image" as const, data: img.data, mimeType: img.mimeType },
                ]),
              ],
            };
          }
          const text = typeof result === "string" ? result : JSON.stringify(result, null, 1);
          return { content: [{ type: "text" as const, text }] };
        } catch (e) {
          const msg = e instanceof ToolError ? e.message
            : e instanceof Error && e.name === "ZodError" ? `Invalid input: ${e.message}`
            : `Internal error: ${e instanceof Error ? e.message.slice(0, 300) : "unknown"}`;
          if (!(e instanceof ToolError)) console.error(e);
          return { content: [{ type: "text" as const, text: `Error: ${msg}` }], isError: true };
        }
      }) as never,
    );
  }

  await server.connect(new StdioServerTransport());
  const shutdown = async () => { await sql.end({ timeout: 2 }); process.exit(0); };
  process.on("SIGTERM", shutdown);
  process.stdin.on("close", shutdown);
}

main();
