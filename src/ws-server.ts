import type { Server, ServerWebSocket } from "bun";
import type {
  URI,
  IRootState,
  ISnapshot,
  ISessionState,
} from "./protocol/state.js";
import type {
  IStateAction,
  IActionEnvelope,
  IActionOrigin,
  ISessionAction,
  IRootAction,
} from "./protocol/actions.js";
import {
  isRootAction,
  isSessionAction,
  CLIENT_DISPATCHABLE,
} from "./protocol/actions.js";
import { ActionType } from "./protocol/actions.js";
import { rootReducer } from "./protocol/reducers.js";
import {
  PROTOCOL_VERSION,
  MIN_PROTOCOL_VERSION,
} from "./protocol/capabilities.js";
import type {
  IAhpRequest,
  IAhpClientNotification,
  IProtocolMessage,
} from "./protocol/messages.js";
import {
  isJsonRpcRequest,
  isJsonRpcNotification,
} from "./protocol/messages.js";
import type { IProtocolNotification } from "./protocol/notifications.js";
import { AhpErrorCodes, JsonRpcErrorCodes } from "./protocol/errors.js";
import {
  parse,
  serializeResponse,
  serializeError,
  serializeNotification,
} from "./json-rpc.js";
import { WsClientState } from "./ws-client.js";
import { SessionManager } from "./session-manager.js";
import { OPENCODE_AGENT } from "./tool-bridge.js";

const ROOT: URI = "agenthost:/root";
const REPLAY_CAP = 100;
const DEFAULT_PORT = 4097;
const DEFAULT_HOST = "localhost";
const DEFAULT_SERVER_URL = "http://localhost:3000";

interface WsData {
  id: string;
}

interface ClientEntry {
  ws: ServerWebSocket<WsData>;
  state: WsClientState;
}

function uid(): string {
  return crypto.randomUUID();
}

function sessionUriFromAction(action: ISessionAction): URI {
  return (action as { session: URI }).session;
}

function snap(
  resource: URI,
  state: IRootState | ISessionState,
  seq: number,
): ISnapshot {
  return { resource, state, fromSeq: seq };
}

export class WsServer {
  clients: Map<string, ClientEntry> = new Map();
  rootState: IRootState = { agents: [], activeSessions: 0 };
  serverSeq = 0;
  replayBuffer: Array<IActionEnvelope> = [];

  port: number;
  host: string;
  manager: SessionManager;

  private server: Server<WsData> | undefined;
  private pending: Map<string, ServerWebSocket<WsData>> = new Map();

  constructor(port?: number, host?: string, serverUrl?: URL) {
    this.port = port ?? DEFAULT_PORT;
    this.host = host ?? DEFAULT_HOST;
    this.manager = new SessionManager(
      serverUrl ?? new URL(DEFAULT_SERVER_URL),
      (n) => this.broadcastNotification(n),
    );
  }

  start(): void {
    const self = this;
    this.server = Bun.serve<WsData>({
      port: this.port,
      hostname: this.host,
      websocket: {
        open(ws) {
          self.handleConnection(ws);
        },
        message(ws, msg) {
          self.handleMessage(ws, msg);
        },
        close(ws) {
          self.handleClose(ws);
        },
      },
      fetch(req, server) {
        const url = new URL(req.url);
        if (
          url.pathname === "/ws" ||
          req.headers.get("upgrade") === "websocket"
        ) {
          const id = uid();
          if (server.upgrade(req, { data: { id } })) return undefined;
          return new Response("WebSocket upgrade failed", { status: 500 });
        }
        return new Response("AHP WebSocket server", { status: 200 });
      },
    });

    this.dispatchAction({
      type: ActionType.RootAgentsChanged,
      agents: [OPENCODE_AGENT],
    });
  }

  stop(): void {
    for (const [, entry] of this.clients) {
      entry.ws.close(1001, "server shutdown");
    }
    for (const [, ws] of this.pending) {
      ws.close(1001, "server shutdown");
    }
    this.clients.clear();
    this.pending.clear();
    this.server?.stop();
    this.server = undefined;
  }

  handleConnection(ws: ServerWebSocket<WsData>): void {
    this.pending.set(ws.data.id, ws);
  }

  handleMessage(
    ws: ServerWebSocket<WsData>,
    raw: string | Buffer<ArrayBuffer>,
  ): void {
    const str = typeof raw === "string" ? raw : raw.toString();
    const msg = parse(str);

    if ("error" in msg && !("method" in msg)) {
      ws.send(JSON.stringify(msg));
      return;
    }

    const proto = msg as IProtocolMessage;

    if (isJsonRpcRequest(proto)) {
      this.handleRequest(ws, proto as IAhpRequest);
      return;
    }

    if (isJsonRpcNotification(proto)) {
      this.handleNotification(ws, proto as IAhpClientNotification);
      return;
    }

    ws.send(
      serializeError(
        (proto as { id?: number }).id ?? 0,
        JsonRpcErrorCodes.InvalidRequest,
        "Invalid request",
      ),
    );
  }

  handleRequest(ws: ServerWebSocket<WsData>, req: IAhpRequest): void {
    switch (req.method) {
      case "initialize":
        this.handleInitialize(ws, req as IAhpRequest<"initialize">);
        return;
      case "reconnect":
        this.handleReconnect(ws, req as IAhpRequest<"reconnect">);
        return;
      case "subscribe":
        this.handleSubscribe(ws, req as IAhpRequest<"subscribe">);
        return;
      case "createSession":
        this.handleCreateSession(ws, req as IAhpRequest<"createSession">);
        return;
      case "disposeSession":
        this.handleDisposeSession(ws, req as IAhpRequest<"disposeSession">);
        return;
      case "listSessions":
        this.handleListSessions(ws, req as IAhpRequest<"listSessions">);
        return;
      case "fetchTurns":
        this.handleFetchTurns(ws, req as IAhpRequest<"fetchTurns">);
        return;
      case "browseDirectory":
        this.handleBrowseDirectory(ws, req as IAhpRequest<"browseDirectory">);
        return;
      default:
        ws.send(
          serializeError(
            req.id,
            JsonRpcErrorCodes.MethodNotFound,
            `Method not found: ${req.method}`,
          ),
        );
    }
  }

  handleNotification(
    ws: ServerWebSocket<WsData>,
    notif: IAhpClientNotification,
  ): void {
    switch (notif.method) {
      case "dispatchAction":
        this.handleDispatchAction(
          ws,
          notif as IAhpClientNotification<"dispatchAction">,
        );
        return;
      case "unsubscribe":
        this.handleUnsubscribe(
          ws,
          notif as IAhpClientNotification<"unsubscribe">,
        );
        return;
    }
  }

  handleInitialize(
    ws: ServerWebSocket<WsData>,
    req: IAhpRequest<"initialize">,
  ): void {
    const params = req.params;

    if (
      params.protocolVersion < MIN_PROTOCOL_VERSION ||
      params.protocolVersion > PROTOCOL_VERSION
    ) {
      ws.send(
        serializeError(
          req.id,
          AhpErrorCodes.UnsupportedProtocolVersion,
          `Unsupported protocol version: ${params.protocolVersion}. Server supports ${MIN_PROTOCOL_VERSION}-${PROTOCOL_VERSION}`,
        ),
      );
      return;
    }

    const id = params.clientId || uid();
    const client = new WsClientState(id, this.rootState);

    const snapshots: ISnapshot[] = [];
    if (params.initialSubscriptions) {
      for (const resource of params.initialSubscriptions) {
        client.addSubscription(resource);
        const state = this.stateFor(resource);
        if (state) {
          const s = snap(resource, state, this.serverSeq);
          snapshots.push(s);
          client.handleSnapshot(s);
        }
      }
    }

    this.serverSeq++;

    this.pending.delete(ws.data.id);
    ws.data.id = id;
    this.clients.set(id, { ws, state: client });
    client.serverSeq = this.serverSeq;

    ws.send(
      serializeResponse(req.id, {
        protocolVersion: PROTOCOL_VERSION,
        serverSeq: this.serverSeq,
        snapshots,
      }),
    );
  }

  handleReconnect(
    ws: ServerWebSocket<WsData>,
    req: IAhpRequest<"reconnect">,
  ): void {
    const params = req.params;
    const gap = this.serverSeq - params.lastSeenServerSeq;

    const existing = this.clients.get(params.clientId);
    const client =
      existing?.state ?? new WsClientState(params.clientId, this.rootState);

    for (const resource of params.subscriptions) {
      client.addSubscription(resource);
    }

    if (gap >= 0 && gap <= REPLAY_CAP) {
      const start = this.replayBuffer.length - gap;
      const actions =
        start >= 0 ? this.replayBuffer.slice(start) : this.replayBuffer.slice();

      this.pending.delete(ws.data.id);
      ws.data.id = params.clientId;
      this.clients.set(params.clientId, { ws, state: client });
      client.serverSeq = this.serverSeq;

      ws.send(
        serializeResponse(req.id, {
          type: "replay" as const,
          actions,
        }),
      );
      return;
    }

    const snapshots: ISnapshot[] = [];
    for (const resource of params.subscriptions) {
      const state = this.stateFor(resource);
      if (state) {
        const s = snap(resource, state, this.serverSeq);
        snapshots.push(s);
        client.handleSnapshot(s);
      }
    }

    this.pending.delete(ws.data.id);
    ws.data.id = params.clientId;
    this.clients.set(params.clientId, { ws, state: client });
    client.serverSeq = this.serverSeq;

    ws.send(
      serializeResponse(req.id, {
        type: "snapshot" as const,
        snapshots,
      }),
    );
  }

  handleSubscribe(
    ws: ServerWebSocket<WsData>,
    req: IAhpRequest<"subscribe">,
  ): void {
    const entry = this.clientFor(ws);
    if (!entry) {
      ws.send(
        serializeError(
          req.id,
          JsonRpcErrorCodes.InternalError,
          "Client not initialized",
        ),
      );
      return;
    }

    const resource = req.params.resource;
    const state = this.stateFor(resource);

    if (!state) {
      ws.send(
        serializeError(
          req.id,
          AhpErrorCodes.SessionNotFound,
          `Resource not found: ${resource}`,
        ),
      );
      return;
    }

    const s = snap(resource, state, this.serverSeq);
    entry.state.addSubscription(resource);
    entry.state.handleSnapshot(s);

    ws.send(serializeResponse(req.id, { snapshot: s }));
  }

  handleUnsubscribe(
    ws: ServerWebSocket<WsData>,
    notif: IAhpClientNotification<"unsubscribe">,
  ): void {
    const entry = this.clientFor(ws);
    if (!entry) return;
    entry.state.removeSubscription(notif.params.resource);
  }

  handleDispatchAction(
    ws: ServerWebSocket<WsData>,
    notif: IAhpClientNotification<"dispatchAction">,
  ): void {
    const entry = this.clientFor(ws);
    if (!entry) return;

    const action = notif.params.action as IStateAction;
    const t = action.type as ActionType;

    if (t.startsWith("session/") && !CLIENT_DISPATCHABLE[t]) return;

    this.serverSeq++;

    const origin: IActionOrigin = {
      clientId: entry.state.clientId,
      clientSeq: notif.params.clientSeq,
    };

    if (t.startsWith("root/")) {
      const a = action as IRootAction;
      const env: IActionEnvelope = {
        action: a,
        serverSeq: this.serverSeq,
        origin,
      };
      this.applyToRootState(a);
      this.bufferEnvelope(env);
      this.broadcastEnvelope(env);
    } else {
      const sessAction = action as ISessionAction;
      const uri = sessionUriFromAction(sessAction);

      if (t === ActionType.SessionTurnStarted) {
        const a = sessAction as ISessionAction & {
          type: ActionType.SessionTurnStarted;
        };
        const env: IActionEnvelope = {
          action: a,
          serverSeq: this.serverSeq,
          origin,
        };
        this.bufferEnvelope(env);
        this.broadcastEnvelope(env);
        this.manager.sendMessage(uri, a.userMessage, (na) =>
          this.dispatchAction(na),
        );
      } else if (t === ActionType.SessionTurnCancelled) {
        const env: IActionEnvelope = {
          action: sessAction,
          serverSeq: this.serverSeq,
          origin,
        };
        this.bufferEnvelope(env);
        this.broadcastEnvelope(env);
        this.manager.cancelTurn(uri);
      } else if (t === ActionType.SessionToolCallConfirmed) {
        const confirmedAction = sessAction as ISessionAction & {
          type: ActionType.SessionToolCallConfirmed;
        };
        const env: IActionEnvelope = {
          action: sessAction,
          serverSeq: this.serverSeq,
          origin,
        };
        this.bufferEnvelope(env);
        this.broadcastEnvelope(env);
        this.manager.confirmToolCall(
          uri,
          confirmedAction.turnId,
          confirmedAction.toolCallId,
          confirmedAction.approved,
          (confirmedAction as { reason?: string }).reason ?? "",
        );
      } else {
        const env: IActionEnvelope = {
          action: sessAction,
          serverSeq: this.serverSeq,
          origin,
        };
        this.manager.applyAction(uri, sessAction);
        this.bufferEnvelope(env);
        this.broadcastEnvelope(env);
      }
    }
  }

  dispatchAction(action: IStateAction): void {
    this.serverSeq++;

    const envelope: IActionEnvelope = {
      action,
      serverSeq: this.serverSeq,
      origin: undefined,
    };

    this.applyToRootState(action);
    this.bufferEnvelope(envelope);
    this.broadcastEnvelope(envelope);
  }

  broadcastNotification(notification: IProtocolNotification): void {
    const msg = serializeNotification("notification", { notification });
    for (const [, entry] of this.clients) {
      entry.ws.send(msg);
    }
  }

  async handleCreateSession(
    ws: ServerWebSocket<WsData>,
    req: IAhpRequest<"createSession">,
  ): Promise<void> {
    const params = req.params;
    const uri = params.session;

    if (this.manager.getSessionState(uri)) {
      ws.send(
        serializeError(
          req.id,
          AhpErrorCodes.SessionAlreadyExists,
          `Session already exists: ${uri}`,
        ),
      );
      return;
    }

    try {
      await this.manager.createSession(
        uri,
        (action) => {
          this.dispatchAction(action);
        },
        {
          provider: params.provider,
          model: params.model,
          workingDirectory: params.workingDirectory,
        },
      );
      this.dispatchAction({
        type: ActionType.RootActiveSessionsChanged,
        activeSessions: this.manager.getActiveSessionCount(),
      });
      ws.send(serializeResponse(req.id, null));
    } catch (err) {
      ws.send(
        serializeError(
          req.id,
          JsonRpcErrorCodes.InternalError,
          `Failed to create session: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    }
  }

  async handleDisposeSession(
    ws: ServerWebSocket<WsData>,
    req: IAhpRequest<"disposeSession">,
  ): Promise<void> {
    const uri = req.params.session;

    if (!this.manager.getSessionState(uri)) {
      ws.send(
        serializeError(
          req.id,
          AhpErrorCodes.SessionNotFound,
          `Session not found: ${uri}`,
        ),
      );
      return;
    }

    try {
      await this.manager.disposeSession(uri);
      this.dispatchAction({
        type: ActionType.RootActiveSessionsChanged,
        activeSessions: this.manager.getActiveSessionCount(),
      });
      ws.send(serializeResponse(req.id, null));
    } catch (err) {
      ws.send(
        serializeError(
          req.id,
          JsonRpcErrorCodes.InternalError,
          `Failed to dispose session: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    }
  }

  async handleListSessions(
    ws: ServerWebSocket<WsData>,
    req: IAhpRequest<"listSessions">,
  ): Promise<void> {
    try {
      const items = await this.manager.listSessions();
      ws.send(serializeResponse(req.id, { items }));
    } catch (err) {
      ws.send(
        serializeError(
          req.id,
          JsonRpcErrorCodes.InternalError,
          `Failed to list sessions: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    }
  }

  async handleFetchTurns(
    ws: ServerWebSocket<WsData>,
    req: IAhpRequest<"fetchTurns">,
  ): Promise<void> {
    const params = req.params;

    if (!this.manager.getSessionState(params.session)) {
      ws.send(
        serializeError(
          req.id,
          AhpErrorCodes.SessionNotFound,
          `Session not found: ${params.session}`,
        ),
      );
      return;
    }

    try {
      const result = await this.manager.fetchTurns(
        params.session,
        params.before,
        params.limit,
      );
      ws.send(serializeResponse(req.id, result));
    } catch (err) {
      ws.send(
        serializeError(
          req.id,
          JsonRpcErrorCodes.InternalError,
          `Failed to fetch turns: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    }
  }

  async handleBrowseDirectory(
    ws: ServerWebSocket<WsData>,
    req: IAhpRequest<"browseDirectory">,
  ): Promise<void> {
    try {
      const result = await this.manager.browseDirectory(req.params.uri);
      ws.send(serializeResponse(req.id, result));
    } catch (err) {
      ws.send(
        serializeError(
          req.id,
          JsonRpcErrorCodes.InternalError,
          `Failed to browse directory: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    }
  }

  private handleClose(ws: ServerWebSocket<WsData>): void {
    this.pending.delete(ws.data.id);
    this.clients.delete(ws.data.id);
  }

  private clientFor(ws: ServerWebSocket<WsData>): ClientEntry | undefined {
    return this.clients.get(ws.data.id);
  }

  private stateFor(resource: URI): IRootState | ISessionState | undefined {
    if (resource === ROOT) return this.rootState;
    return this.manager.getSessionState(resource);
  }

  private applyToRootState(action: IStateAction): void {
    if (isRootAction(action)) {
      this.rootState = rootReducer(this.rootState, action);
    }
  }

  private bufferEnvelope(envelope: IActionEnvelope): void {
    this.replayBuffer.push(envelope);
    if (this.replayBuffer.length > REPLAY_CAP) {
      this.replayBuffer = this.replayBuffer.slice(-REPLAY_CAP);
    }
  }

  private broadcastEnvelope(envelope: IActionEnvelope): void {
    const resource = this.resourceFor(envelope.action);
    const msg = serializeNotification("action", { envelope });

    for (const [, entry] of this.clients) {
      if (entry.state.isSubscribed(resource)) {
        entry.ws.send(msg);
      }
    }
  }

  private resourceFor(action: IStateAction): URI {
    if (isRootAction(action)) return ROOT;
    if (isSessionAction(action)) return sessionUriFromAction(action);
    return ROOT;
  }
}
