import { fileURLToPath } from "node:url";
import path from "node:path";
import { AdvisorError, toErrorEnvelope } from "../errors.js";
import { runCheckDraft } from "../commands/governance.js";
import { runLint } from "../commands/lint.js";
import { runList, runRoute, runShow } from "../commands/query.js";

const SERVER_NAME = "contract-advisor";
const SERVER_VERSION = "0.3.0";
const DEFAULT_PROTOCOL_VERSION = "2024-11-05";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const TOOLS: readonly ToolDefinition[] = [
  {
    name: "contract_index",
    description:
      "Read-only: list active contract cards and glue cards in the contracts registry, optionally filtered by axis.",
    inputSchema: {
      type: "object",
      properties: {
        dir: {
          type: "string",
          description: "Optional contracts registry directory (defaults to CONTRACT_ADVISOR_DIR or ~/.orca/contracts).",
        },
        axis: {
          type: "string",
          description:
            "Optional comma-separated axis filter: code-evolution, exploration-provenance, agent-plugin, safety-guardrails.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "contract_get",
    description:
      "Read-only: inspect a contract or glue card by ID (e.g. CTR-001, GLUE-001) or slug (e.g. openspec), including parsed metadata and hard guardrails.",
    inputSchema: {
      type: "object",
      properties: {
        id_or_slug: {
          type: "string",
          description: "Card ID or slug to retrieve.",
        },
        dir: {
          type: "string",
          description: "Optional contracts registry directory.",
        },
      },
      required: ["id_or_slug"],
      additionalProperties: false,
    },
  },
  {
    name: "contract_lint",
    description:
      "Read-only: run all 7 deterministic registry checks (INDEX consistency, frontmatter, <=5 guardrails, cross-card provenance, source validation, _inbox drafts, and secret/path leakage).",
    inputSchema: {
      type: "object",
      properties: {
        dir: {
          type: "string",
          description: "Optional contracts registry directory.",
        },
        public_check: {
          type: "boolean",
          description: "When true, flag any local filesystem paths as errors for public/open-source readiness.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "contract_route",
    description:
      "Read-only: 4-axis routing returning matched primary/overlay contracts, glue boundary cards, overload warning (>3 contracts), and a compact provenance-tagged context bundle.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Short description of the project, feature, plugin, or research task.",
        },
        axis: {
          type: "string",
          description:
            "Optional comma-separated axes (code-evolution, exploration-provenance, agent-plugin, safety-guardrails).",
        },
        dir: {
          type: "string",
          description: "Optional contracts registry directory.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "contract_check_draft",
    description:
      "Read-only precheck: validate a proposed contract or glue Markdown draft file for schema completeness, duplicate/conflict detection, <=5 guardrails, provenance integrity, and secret/path leakage.",
    inputSchema: {
      type: "object",
      properties: {
        file: {
          type: "string",
          description: "Path to the Markdown draft file to precheck.",
        },
        dir: {
          type: "string",
          description: "Optional contracts registry directory.",
        },
      },
      required: ["file"],
      additionalProperties: false,
    },
  },
];

function asOptionalString(val: unknown): string | undefined {
  return typeof val === "string" && val.trim() !== "" ? val : undefined;
}

function callTool(name: string, args: Record<string, unknown>): {
  content: Array<{ type: "text"; text: string }>;
  isError: boolean;
} {
  try {
    let data: unknown;
    switch (name) {
      case "contract_index":
        data = runList({
          dir: asOptionalString(args.dir),
          axis: asOptionalString(args.axis),
        });
        break;
      case "contract_get":
        data = runShow({
          dir: asOptionalString(args.dir),
          target: String(args.id_or_slug ?? ""),
        });
        break;
      case "contract_lint":
        data = runLint({
          dir: asOptionalString(args.dir),
          publicCheck: Boolean(args.public_check),
        });
        break;
      case "contract_route":
        data = runRoute({
          dir: asOptionalString(args.dir),
          query: asOptionalString(args.query),
          axis: asOptionalString(args.axis),
        });
        break;
      case "contract_check_draft":
        data = runCheckDraft({
          dir: asOptionalString(args.dir),
          file: String(args.file ?? ""),
        });
        break;
      default:
        throw new AdvisorError({
          code: "UNKNOWN_TOOL",
          message: `Unknown MCP tool '${name}'.`,
          recovery: "agent",
          fix: `Use one of: ${TOOLS.map((t) => t.name).join(", ")}.`,
        });
    }

    return {
      content: [{ type: "text", text: JSON.stringify({ ok: true, data }, null, 2) }],
      isError: false,
    };
  } catch (err) {
    const envelope = toErrorEnvelope(err);
    return {
      content: [{ type: "text", text: JSON.stringify(envelope, null, 2) }],
      isError: true,
    };
  }
}

export function handleJsonRpcMessage(msg: JsonRpcRequest): Record<string, unknown> | null {
  const { id, method, params } = msg;

  // Notifications carry no id and expect no reply
  if (id === undefined) {
    return null;
  }

  switch (method) {
    case "initialize": {
      const requestedVersion =
        params && typeof params.protocolVersion === "string"
          ? params.protocolVersion
          : DEFAULT_PROTOCOL_VERSION;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: requestedVersion,
          capabilities: {
            tools: {},
          },
          serverInfo: {
            name: SERVER_NAME,
            version: SERVER_VERSION,
          },
        },
      };
    }

    case "ping":
      return { jsonrpc: "2.0", id, result: {} };

    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: TOOLS,
        },
      };

    case "tools/call": {
      const toolName = params && typeof params.name === "string" ? params.name : "";
      const toolArgs =
        params && params.arguments && typeof params.arguments === "object"
          ? (params.arguments as Record<string, unknown>)
          : {};
      return {
        jsonrpc: "2.0",
        id,
        result: callTool(toolName, toolArgs),
      };
    }

    default:
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32601,
          message: `Method not found: ${String(method ?? "")}`,
        },
      };
  }
}

type FramingMode = "ndjson" | "content-length";

function writeResponse(payload: Record<string, unknown>, mode: FramingMode): void {
  const serialized = JSON.stringify(payload);
  if (mode === "content-length") {
    const len = Buffer.byteLength(serialized, "utf8");
    process.stdout.write(`Content-Length: ${len}\r\n\r\n${serialized}`);
  } else {
    process.stdout.write(`${serialized}\n`);
  }
}

export function startStdioMcpServer(): void {
  let buffer = Buffer.alloc(0);

  const processBuffer = (): void => {
    while (buffer.length > 0) {
      // Skip leading whitespace/newlines when idle
      const asAsciiStart = buffer.subarray(0, Math.min(32, buffer.length)).toString("utf8");

      if (/^Content-Length:/i.test(asAsciiStart)) {
        const headerEnd = buffer.indexOf("\r\n\r\n");
        const altHeaderEnd = headerEnd === -1 ? buffer.indexOf("\n\n") : headerEnd;
        const sepLen = headerEnd !== -1 ? 4 : 2;
        if (altHeaderEnd === -1) return;

        const headerText = buffer.subarray(0, altHeaderEnd).toString("utf8");
        const lenMatch = /Content-Length:\s*(\d+)/i.exec(headerText);
        if (!lenMatch) {
          buffer = buffer.subarray(altHeaderEnd + sepLen);
          continue;
        }
        const contentLen = Number(lenMatch[1]);
        const bodyStart = altHeaderEnd + sepLen;
        if (buffer.length < bodyStart + contentLen) return;

        const bodyText = buffer.subarray(bodyStart, bodyStart + contentLen).toString("utf8");
        buffer = buffer.subarray(bodyStart + contentLen);
        dispatchRaw(bodyText, "content-length");
        continue;
      }

      const nlIdx = buffer.indexOf("\n");
      if (nlIdx === -1) return;
      const line = buffer.subarray(0, nlIdx).toString("utf8").trim();
      buffer = buffer.subarray(nlIdx + 1);
      if (!line) continue;
      dispatchRaw(line, "ndjson");
    }
  };

  const dispatchRaw = (raw: string, mode: FramingMode): void => {
    try {
      const msg = JSON.parse(raw) as JsonRpcRequest;
      const reply = handleJsonRpcMessage(msg);
      if (reply) {
        writeResponse(reply, mode);
      }
    } catch (err) {
      writeResponse(
        {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32700,
            message: `Parse error: ${err instanceof Error ? err.message : String(err)}`,
          },
        },
        mode
      );
    }
  };

  process.stdin.on("data", (chunk: Buffer | string) => {
    const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
    buffer = Buffer.concat([buffer, buf]);
    processBuffer();
  });

  process.stdin.resume();
}

// Run automatically only when dist/mcp/server.js itself is executed directly.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startStdioMcpServer();
}
