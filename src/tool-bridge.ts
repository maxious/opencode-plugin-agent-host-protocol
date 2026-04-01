import type {
  IToolDefinition,
  IToolAnnotations,
  IAgentInfo,
  ISessionModelInfo,
} from "./protocol/state.js";
import { ToolResultContentType } from "./protocol/state.js";

function ann(overrides?: Partial<IToolAnnotations>): IToolAnnotations {
  return {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
    ...overrides,
  };
}

export const OPENCODE_TOOLS: IToolDefinition[] = [
  {
    name: "bash",
    description:
      "Execute a bash/shell command. Use for running scripts, git commands, npm, file operations, and any shell tasks.",
    inputSchema: {
      type: "object",
      properties: {
        command: {
          type: "string",
          description: "The shell command to execute",
        },
        timeout: {
          type: "number",
          description: "Timeout in milliseconds (default: 120000)",
        },
        workdir: {
          type: "string",
          description: "Working directory for the command",
        },
        description: {
          type: "string",
          description: "Clear, concise description of what this command does",
        },
      },
      required: ["command"],
    },
    annotations: ann({ openWorldHint: false }),
    _meta: { toolKind: "terminal" },
  },
  {
    name: "read",
    description:
      "Read the contents of a file or directory. Returns file contents as text. For directories, lists contents.",
    inputSchema: {
      type: "object",
      properties: {
        filePath: {
          type: "string",
          description: "Absolute path to the file or directory to read",
        },
        offset: {
          type: "number",
          description: "Line number to start reading from (1-indexed)",
        },
        limit: {
          type: "number",
          description: "Maximum number of lines to read (default: 2000)",
        },
      },
      required: ["filePath"],
    },
    annotations: ann({ readOnlyHint: true }),
  },
  {
    name: "write",
    description:
      "Write content to a file. Creates the file if it doesn't exist, or overwrites existing content.",
    inputSchema: {
      type: "object",
      properties: {
        filePath: {
          type: "string",
          description: "Absolute path to the file to write",
        },
        content: {
          type: "string",
          description: "Content to write to the file",
        },
      },
      required: ["filePath", "content"],
    },
    annotations: ann({ destructiveHint: true, idempotentHint: false }),
  },
  {
    name: "edit",
    description:
      "Make a targeted edit to a file by replacing text. Use for modifying specific sections of a file while preserving surrounding content.",
    inputSchema: {
      type: "object",
      properties: {
        filePath: {
          type: "string",
          description: "Absolute path to the file to modify",
        },
        oldString: {
          type: "string",
          description:
            "The exact text to replace (must match the file contents exactly)",
        },
        newString: {
          type: "string",
          description: "The replacement text",
        },
        replaceAll: {
          type: "boolean",
          description: "Replace all occurrences of oldString (default: false)",
        },
      },
      required: ["filePath", "oldString", "newString"],
    },
    annotations: ann({ destructiveHint: true, idempotentHint: false }),
  },
  {
    name: "grep",
    description:
      "Search for a regex pattern in file contents. Returns matching lines with context.",
    inputSchema: {
      type: "object",
      properties: {
        pattern: {
          type: "string",
          description: "Regex pattern to search for in file contents",
        },
        path: {
          type: "string",
          description:
            "Directory to search in (defaults to current working directory)",
        },
        include: {
          type: "string",
          description: 'File pattern to include (e.g. "*.js", "*.{ts,tsx}")',
        },
      },
      required: ["pattern"],
    },
    annotations: ann({ readOnlyHint: true }),
  },
  {
    name: "glob",
    description:
      "Find files matching a glob pattern. Useful for discovering project structure and locating files.",
    inputSchema: {
      type: "object",
      properties: {
        pattern: {
          type: "string",
          description: "Glob pattern to match files against",
        },
        path: {
          type: "string",
          description:
            "Directory to search in (defaults to current working directory)",
        },
      },
      required: ["pattern"],
    },
    annotations: ann({ readOnlyHint: true }),
  },
];

export type ToolResult =
  | { type: ToolResultContentType.Text; text: string }
  | {
      type: ToolResultContentType.Binary;
      data: string;
      contentType: string;
    };

export function toolResult(result: unknown): ToolResult | undefined {
  if (typeof result === "string") {
    return { type: ToolResultContentType.Text, text: result };
  }
  if (result && typeof result === "object") {
    const r = result as Record<string, unknown>;
    if (typeof r.output === "string") {
      return { type: ToolResultContentType.Text, text: r.output };
    }
  }
  return undefined;
}

const MODELS: ISessionModelInfo[] = [
  {
    id: "anthropic/claude-sonnet-4-5",
    provider: "anthropic",
    name: "Claude Sonnet 4.5",
    maxContextWindow: 200000,
    supportsVision: true,
  },
  {
    id: "anthropic/claude-haiku-4",
    provider: "anthropic",
    name: "Claude Haiku 4",
    maxContextWindow: 200000,
    supportsVision: true,
  },
  {
    id: "openai/gpt-4.5",
    provider: "openai",
    name: "GPT 4.5",
    maxContextWindow: 128000,
    supportsVision: true,
  },
  {
    id: "google/gemini-2-5-pro",
    provider: "google",
    name: "Gemini 2.5 Pro",
    maxContextWindow: 1000000,
    supportsVision: true,
  },
  {
    id: "opencode/default",
    provider: "opencode",
    name: "OpenCode Default",
    maxContextWindow: 200000,
    supportsVision: true,
  },
];

export const OPENCODE_AGENT: IAgentInfo = {
  provider: "opencode",
  displayName: "OpenCode",
  description:
    "OpenCode AI coding agent — supports code completion, editing, search, and shell execution",
  models: MODELS,
};
