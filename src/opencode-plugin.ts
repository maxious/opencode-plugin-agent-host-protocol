export type Plugin = (input: PluginInput) => Promise<Hooks>;

export interface PluginInput {
  directory: string;
  worktree: string;
  serverUrl: URL;
}

export interface Hooks {
  unload?(): Promise<void>;
  event?: (input: { event: unknown }) => Promise<void>;
  config?: (input: Record<string, unknown>) => Promise<void>;
  tool?: Record<string, ToolDefinition>;
  "chat.message"?: (
    input: { sessionID: string },
    output: { message: unknown; parts: unknown[] },
  ) => Promise<void>;
  "chat.params"?: (
    input: { sessionID: string },
    output: {
      temperature: number;
      topP: number;
      topK: number;
      options: Record<string, unknown>;
    },
  ) => Promise<void>;
  "permission.ask"?: (
    input: { tool: string; sessionID: string; callID: string },
    output: { status: "ask" | "deny" | "allow" },
  ) => Promise<void>;
  "tool.execute.before"?: (
    input: { tool: string; sessionID: string; callID: string },
    output: { args: unknown },
  ) => Promise<void>;
  "tool.execute.after"?: (
    input: { tool: string; sessionID: string; callID: string; args: unknown },
    output: { title: string; output: string; metadata: unknown },
  ) => Promise<void>;
}

export type ToolDefinition = {
  description?: string;
  parameters?: Record<string, unknown>;
};
