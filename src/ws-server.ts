import type { Server, ServerWebSocket } from "bun";
import type {
  URI,
  IRootState,
  ISessionState,
  ISnapshot,
  ISessionSummary,
  SessionLifecycle,
  SessionStatus,
} from "./protocol/state.js";
import {
  SessionLifecycle as Lifecycle,
  SessionStatus as Status,
} from "./protocol/state.js";
import type {
  IStateAction,
  IActionEnvelope,
  IActionOrigin,
  ISessionAction,
  IRootAction,
} from "./protocol/actions.js";
import {
  isClientDispatchable,
  isRootAction,
  isSessionAction,
} from "./protocol/actions.js";
import { ActionType } from "./protocol/actions.js";
import { rootReducer, sessionReducer } from "./protocol/reducers.js";
import {
  PROTOCOL_VERSION,
  MIN_PROTOCOL_VERSION,
} from "./protocol/capabilities.js";
import type {
  IInitializeParams,
  IReconnectParams,
  ISubscribeParams,
  ICreateSessionParams,
  IDisposeSessionParams,
  IListSessionsParams,
  IFetchTurnsParams,
  IUnsubscribeParams,
  IDispatchActionParams,
} from "./protocol/commands.js";
import { ReconnectResultType } from "./protocol/commands.js";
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
import { NotificationType } from "./protocol/notifications.js";
import { AhpErrorCodes, JsonRpcErrorCodes } from "./protocol/errors.js";
import {
  parse,
  serializeResponse,
  serializeError,
  serializeNotification,
  validateRequest,
} from "./json-rpc.js";
import { WsClientState } from "./ws-client.js";

const ROOT: URI = "agenthost:/root";
const REPLAY_CAP = 100;
const DEFAULT_PORT = 4097;
const DEFAULT_HOST = "localhost";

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

function sessionUri(action: ISessionAction): URI {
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
  rootState: IRootState = { agents: [] };
  sessions: Map<URI, ISessionState> = new Map();
  serverSeq = 0;
  replayBuffer: Array<IActionEnvelope> = [];

  port: number;
  host: string;

  private server: Server<WsData> | undefined;
  private pending: Map<string, ServerWebSocket<WsData>> = new Map();

  constructor(port?: number, host?: string) {
    this.port = port ?? DEFAULT_PORT;
    this.host = host ?? DEFAULT_HOST;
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
    const id = params.clientId;
    const gap = this.serverSeq - params.lastSeenServerSeq;

    const existing = this.clients.get(id);
    const client = existing?.state ?? new WsClientState(id, this.rootState);

    for (const resource of params.subscriptions) {
      client.addSubscription(resource);
    }

    if (gap >= 0 && gap <= REPLAY_CAP) {
      const start = this.replayBuffer.length - gap;
      const actions =
        start >= 0 ? this.replayBuffer.slice(start) : this.replayBuffer.slice();

      this.pending.delete(ws.data.id);
      ws.data.id = id;
      this.clients.set(id, { ws, state: client });
      client.serverSeq = this.serverSeq;

      ws.send(
        serializeResponse(req.id, {
          type: ReconnectResultType.Replay,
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
    ws.data.id = id;
    this.clients.set(id, { ws, state: client });
    client.serverSeq = this.serverSeq;

    ws.send(
      serializeResponse(req.id, {
        type: ReconnectResultType.Snapshot,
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

    if (isSessionAction(action) && !isClientDispatchable(action)) return;

    this.serverSeq++;

    const origin: IActionOrigin = {
      clientId: entry.state.clientId,
      clientSeq: notif.params.clientSeq,
    };

    const envelope: IActionEnvelope = {
      action,
      serverSeq: this.serverSeq,
      origin,
    };

    this.applyToState(action);
    this.bufferEnvelope(envelope);
    this.broadcastEnvelope(envelope);
  }

  dispatchAction(action: IStateAction): void {
    this.serverSeq++;

    const envelope: IActionEnvelope = {
      action,
      serverSeq: this.serverSeq,
      origin: undefined,
    };

    this.applyToState(action);
    this.bufferEnvelope(envelope);
    this.broadcastEnvelope(envelope);
  }

  broadcastNotification(notification: IProtocolNotification): void {
    const msg = serializeNotification("notification", { notification });
    for (const [, entry] of this.clients) {
      entry.ws.send(msg);
    }
  }

  handleCreateSession(
    ws: ServerWebSocket<WsData>,
    req: IAhpRequest<"createSession">,
  ): void {
    const params = req.params;

    if (this.sessions.has(params.session)) {
      ws.send(
        serializeError(
          req.id,
          AhpErrorCodes.SessionAlreadyExists,
          `Session already exists: ${params.session}`,
        ),
      );
      return;
    }

    this.createSession(
      params.session,
      params.provider,
      params.model,
      params.workingDirectory,
    );
    ws.send(serializeResponse(req.id, null));
  }

  handleDisposeSession(
    ws: ServerWebSocket<WsData>,
    req: IAhpRequest<"disposeSession">,
  ): void {
    const uri = req.params.session;

    if (!this.sessions.has(uri)) {
      ws.send(
        serializeError(
          req.id,
          AhpErrorCodes.SessionNotFound,
          `Session not found: ${uri}`,
        ),
      );
      return;
    }

    this.disposeSession(uri);
    ws.send(serializeResponse(req.id, null));
  }

  handleListSessions(
    _ws: ServerWebSocket<WsData>,
    req: IAhpRequest<"listSessions">,
  ): void {
    const items: ISessionSummary[] = [];
    for (const [, session] of this.sessions) {
      items.push(session.summary);
    }
    _ws.send(serializeResponse(req.id, { items }));
  }

  handleFetchTurns(
    ws: ServerWebSocket<WsData>,
    req: IAhpRequest<"fetchTurns">,
  ): void {
    const params = req.params;
    const session = this.sessions.get(params.session);

    if (!session) {
      ws.send(
        serializeError(
          req.id,
          AhpErrorCodes.SessionNotFound,
          `Session not found: ${params.session}`,
        ),
      );
      return;
    }

    const limit = params.limit ?? 50;
    let turns = session.turns;

    if (params.before) {
      const idx = turns.findIndex((t) => t.id === params.before);
      if (idx > 0) turns = turns.slice(0, idx);
    }

    const sliced = turns.slice(-limit);
    const more = sliced.length < turns.length;

    ws.send(serializeResponse(req.id, { turns: sliced, hasMore: more }));
  }

  createSession(uri: URI, provider?: string, model?: string, dir?: URI): void {
    const now = Date.now();
    const session: ISessionState = {
      summary: {
        resource: uri,
        provider: provider ?? "opencode",
        title: "New Session",
        status: "idle" as SessionStatus,
        createdAt: now,
        modifiedAt: now,
        model,
        workingDirectory: dir,
      },
      lifecycle: "creating" as SessionLifecycle,
      turns: [],
      workingDirectory: dir,
    };

    this.sessions.set(uri, session);

    this.dispatchAction({
      type: ActionType.SessionReady,
      session: uri,
    });

    this.broadcastNotification({
      type: NotificationType.SessionAdded,
      summary: this.sessions.get(uri)!.summary,
    });
  }

  disposeSession(uri: URI): void {
    this.sessions.delete(uri);

    for (const [, entry] of this.clients) {
      entry.state.removeSubscription(uri);
    }

    this.broadcastNotification({
      type: NotificationType.SessionRemoved,
      session: uri,
    });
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
    return this.sessions.get(resource);
  }

  private applyToState(action: IStateAction): void {
    if (isRootAction(action)) {
      this.rootState = rootReducer(this.rootState, action);
      return;
    }
    if (isSessionAction(action)) {
      const uri = sessionUri(action);
      const state = this.sessions.get(uri);
      if (state) {
        this.sessions.set(uri, sessionReducer(state, action));
      }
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
    if (isSessionAction(action)) return sessionUri(action);
    return ROOT;
  }
}
