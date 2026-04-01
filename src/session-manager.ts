import {
  type URI,
  type ISessionState,
  type ISessionSummary,
  type IUserMessage,
  SessionStatus,
  SessionLifecycle,
  ResponsePartKind,
  ToolCallConfirmationReason,
  ToolCallCancellationReason,
} from "./protocol/state.js";
import type { IStateAction, ISessionAction } from "./protocol/actions.js";
import type { IProtocolNotification } from "./protocol/notifications.js";
import { NotificationType } from "./protocol/notifications.js";
import { ActionType } from "./protocol/actions.js";
import { sessionReducer } from "./protocol/reducers.js";
import { OPENCODE_TOOLS } from "./tool-bridge.js";
import { PermissionBridge } from "./permission-bridge.js";

export class SessionManager {
  private serverUrl: URL;
  private uriToSession: Map<URI, string> = new Map();
  private sessionToUri: Map<string, URI> = new Map();
  private sessions: Map<URI, ISessionState> = new Map();
  private activePrompts: Map<URI, AbortController> = new Map();
  private activeBridges: Map<URI, PermissionBridge> = new Map();
  private onNotification?: (n: IProtocolNotification) => void;

  constructor(
    serverUrl: URL,
    onNotification?: (n: IProtocolNotification) => void,
  ) {
    this.serverUrl = serverUrl;
    this.onNotification = onNotification;
  }

  private async request<T>(path: string, options?: RequestInit): Promise<T> {
    const url = new URL(path, this.serverUrl);
    const resp = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
      },
    });
    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      throw new Error(
        `SessionManager ${options?.method ?? "GET"} ${path} → ${resp.status} ${resp.statusText}${text ? ` — ${text}` : ""}`,
      );
    }
    return resp.json() as Promise<T>;
  }

  async createSession(
    uri: URI,
    onAction: (action: IStateAction) => void,
    opts?: { provider?: string; model?: string; workingDirectory?: URI },
  ): Promise<void> {
    const result = await this.request<{ id: string }>("/session/", {
      method: "POST",
    });

    this.uriToSession.set(uri, result.id);
    this.sessionToUri.set(result.id, uri);

    const info = await this.request<{
      id: string;
      title: string;
      directory: string;
      time: { created: number; updated: number };
    }>(`/session/${result.id}`);

    const summary: ISessionSummary = {
      resource: uri,
      provider: "opencode",
      title: info.title,
      status: SessionStatus.Idle,
      createdAt: info.time.created,
      modifiedAt: info.time.updated,
      workingDirectory: opts?.workingDirectory,
    };

    const state: ISessionState = {
      summary,
      lifecycle: SessionLifecycle.Ready,
      turns: [],
      serverTools: OPENCODE_TOOLS,
    };

    this.sessions.set(uri, state);
    onAction({ type: ActionType.SessionReady, session: uri });
    onAction({
      type: ActionType.SessionServerToolsChanged,
      session: uri,
      tools: OPENCODE_TOOLS,
    });
    this.onNotification?.({
      type: NotificationType.SessionAdded,
      summary,
    });
  }

  async disposeSession(uri: URI): Promise<void> {
    const sessionID = this.uriToSession.get(uri);
    if (sessionID) {
      await this.request(`/session/${sessionID}`, { method: "DELETE" });
      this.uriToSession.delete(uri);
      this.sessionToUri.delete(sessionID);
    }
    this.sessions.delete(uri);
    const ctrl = this.activePrompts.get(uri);
    if (ctrl) {
      ctrl.abort();
      this.activePrompts.delete(uri);
    }
    this.onNotification?.({
      type: NotificationType.SessionRemoved,
      session: uri,
    });
  }

  async listSessions(): Promise<ISessionSummary[]> {
    const sessions = await this.request<
      Array<{
        id: string;
        title: string;
        time: { created: number; updated: number };
      }>
    >("/session/");

    return sessions.map((s) => ({
      resource: `opencode:/${s.id}` as URI,
      provider: "opencode",
      title: s.title,
      status: SessionStatus.Idle,
      createdAt: s.time.created,
      modifiedAt: s.time.updated,
    }));
  }

  async fetchTurns(
    uri: URI,
    _before?: string,
    limit?: number,
  ): Promise<{ turns: Array<unknown>; hasMore: boolean }> {
    const sessionID = this.uriToSession.get(uri);
    if (!sessionID) return { turns: [], hasMore: false };

    const path = `/session/${sessionID}/message${limit ? `?_limit=${limit}` : ""}`;
    const messages = await this.request<
      Array<{
        info: { id: string; role: string };
        parts: unknown[];
      }>
    >(path);

    const turns = [];
    for (const msg of messages) {
      if (msg.info.role !== "user") continue;
      turns.push({
        id: msg.info.id,
        userMessage: { text: "" },
        responseParts: [],
        usage: undefined,
        state: "complete",
      });
    }

    return { turns, hasMore: false };
  }

  getSessionState(uri: URI): ISessionState | undefined {
    return this.sessions.get(uri);
  }

  applyAction(uri: URI, action: ISessionAction): void {
    const state = this.sessions.get(uri);
    if (!state) return;
    this.sessions.set(uri, sessionReducer(state, action));
  }

  async sendMessage(
    uri: URI,
    userMessage: IUserMessage,
    onAction: (action: IStateAction) => void,
  ): Promise<void> {
    const sessionID = this.uriToSession.get(uri);
    if (!sessionID) return;

    const ctrl = new AbortController();
    this.activePrompts.set(uri, ctrl);

    const assistantTurnId = crypto.randomUUID();

    const cur = this.sessions.get(uri);
    if (cur) {
      this.sessions.set(uri, {
        ...cur,
        summary: {
          ...cur.summary,
          status: SessionStatus.InProgress,
          modifiedAt: Date.now(),
        },
        activeTurn: {
          id: assistantTurnId,
          userMessage,
          responseParts: [],
          usage: undefined,
        },
      });
    }

    onAction({
      type: ActionType.SessionTurnStarted,
      session: uri,
      turnId: assistantTurnId,
      userMessage,
    });

    const bridge = new PermissionBridge(this.serverUrl, {
      action: onAction,
      replyPermission: async (requestID, reply) => {
        await this.request(`/permission/${requestID}/reply`, {
          method: "POST",
          body: JSON.stringify({ reply }),
        });
      },
    });

    bridge.start();
    this.activeBridges.set(uri, bridge);

    try {
      const resp = await fetch(
        `${this.serverUrl}/session/${sessionID}/message`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: { role: "user", content: userMessage.text },
          }),
          signal: ctrl.signal,
        },
      );

      if (!resp.ok || !resp.body) {
        throw new Error(`HTTP ${resp.status}`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      let currentPartId = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (!data || data === "[DONE]") continue;

          try {
            const parsed = JSON.parse(data) as {
              parts?: Array<{
                type?: string;
                text?: string;
                tool?: { name: string; toolCallId: string };
                toolResult?: { toolCallId: string; result?: string };
                reasoning?: string;
              }>;
            };

            if (!parsed.parts) continue;

            for (const part of parsed.parts) {
              if (part.type === "text" && part.text) {
                currentPartId = crypto.randomUUID();
                const partAction: IStateAction = {
                  type: ActionType.SessionResponsePart,
                  session: uri,
                  turnId: assistantTurnId,
                  part: {
                    kind: ResponsePartKind.Markdown,
                    id: currentPartId,
                    content: part.text,
                  },
                };
                this.applyAction(uri, partAction as ISessionAction);
                onAction(partAction);
              } else if (part.type === "reasoning" && part.text) {
                const reasoningPartId = crypto.randomUUID();
                const reasoningAction: IStateAction = {
                  type: ActionType.SessionReasoning,
                  session: uri,
                  turnId: assistantTurnId,
                  partId: reasoningPartId,
                  content: part.text,
                };
                this.applyAction(uri, reasoningAction as ISessionAction);
                onAction(reasoningAction);
              } else if (part.tool) {
                bridge.onToolCallStart(
                  uri,
                  assistantTurnId,
                  part.tool.toolCallId,
                  part.tool.name,
                );
              } else if (part.toolResult) {
                bridge.onToolResult(uri, part.toolResult.toolCallId, {
                  output: part.toolResult.result,
                });
              }
            }
          } catch {}
        }
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (
        errMsg.includes("abort") ||
        (err as { name?: string }).name === "AbortError"
      ) {
        onAction({
          type: ActionType.SessionTurnCancelled,
          session: uri,
          turnId: assistantTurnId,
        });
      } else {
        onAction({
          type: ActionType.SessionError,
          session: uri,
          turnId: assistantTurnId,
          error: { errorType: "unknown", message: errMsg },
        });
      }
      bridge.stop();
      this.activeBridges.delete(uri);
      this.activePrompts.delete(uri);
      return;
    } finally {
      bridge.stop();
      this.activeBridges.delete(uri);
    }

    const final = this.sessions.get(uri);
    if (final) {
      this.sessions.set(uri, {
        ...final,
        summary: {
          ...final.summary,
          status: SessionStatus.Idle,
          modifiedAt: Date.now(),
        },
        activeTurn: undefined,
      });
    }

    onAction({
      type: ActionType.SessionTurnComplete,
      session: uri,
      turnId: assistantTurnId,
    });
  }

  cancelTurn(uri: URI): void {
    const ctrl = this.activePrompts.get(uri);
    if (ctrl) {
      ctrl.abort();
      this.activePrompts.delete(uri);
    }
    const bridge = this.activeBridges.get(uri);
    if (bridge) {
      bridge.stop();
      this.activeBridges.delete(uri);
    }
  }

  confirmToolCall(
    uri: URI,
    turnId: string,
    toolCallId: string,
    approved: boolean,
    reason: string,
  ): void {
    const bridge = this.activeBridges.get(uri);
    if (bridge) {
      bridge.onVSCodeConfirmed(
        uri,
        turnId,
        toolCallId,
        approved,
        (approved ? reason : reason) as
          | ToolCallConfirmationReason
          | ToolCallCancellationReason,
      );
    }
  }

  async browseDirectory(
    dirUri: URI,
  ): Promise<{ entries: Array<{ name: string; type: "file" | "directory" }> }> {
    const uriStr = dirUri.replace(/^file:\/\//, "");
    try {
      const entries = await this.request<Array<{ name: string; type: string }>>(
        `/fs/directory?path=${encodeURIComponent(uriStr)}`,
      );
      return {
        entries: entries.map((e) => ({
          name: e.name,
          type: e.type === "directory" ? "directory" : "file",
        })),
      };
    } catch {
      return { entries: [] };
    }
  }

  getOpencodeSessionID(uri: URI): string | undefined {
    return this.uriToSession.get(uri);
  }

  getActiveSessionCount(): number {
    return this.sessions.size;
  }
}
