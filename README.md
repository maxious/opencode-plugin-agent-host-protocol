# opencode-agent-host-protocol

An [opencode](https://opencode.ai) plugin that implements the **VSCode Agent Host Protocol (AHP)** over WebSocket, allowing VSCode's AI Customization view to use opencode as a backend agent.

> **Status**: Not implemented. This README is the full specification and TODO list.

## What this does

```
┌─────────────────────────────────────────────────────────────────────┐
│                         VSCode (AI Customization View)               │
│                                                                      │
│   AI Chat UI  ──WebSocket JSON-RPC──→  opencode-agent-host plugin   │
│                              ↕                                     │
│                    AHP Protocol (state/actions)                      │
│                              ↕                                     │
│                         opencode                                    │
│                   (sessions, tools, LLM)                            │
└─────────────────────────────────────────────────────────────────────┘
```

VSCode connects via WebSocket, creates sessions, sends messages, and receives streaming responses — all through the AHP state machine. opencode runs the actual agent loop (LLM calls, tool execution, permissions).

## Protocol Reference

This plugin implements [VSCode's Agent Host Protocol v1](https://github.com/microsoft/vscode/tree/main/src/vs/platform/agentHost/common/state).

### Core Concepts

- **State tree**: Immutable, Redux-like state mutated exclusively by actions flowing through pure reducers
- **Sessions**: URI-addressed state objects (e.g. `opencode:/<uuid>`)
- **Actions**: Discriminated union state mutations. Some are server-only, some are client-dispatchable
- **Write-ahead**: Clients optimistically apply their own actions locally, reconcile when server echoes back
- **Notifications**: Ephemeral broadcasts (sessionAdded, sessionRemoved) not stored in state

### URI Schemes

| URI                | Description                                   |
| ------------------ | --------------------------------------------- |
| `agenthost:/root`  | Root state: available agents and their models |
| `opencode:/<uuid>` | Per-session state                             |

### State Types

```typescript
// Root state (subscribed at agenthost:/root)
interface IRootState {
  agents: IAgentInfo[];
  activeSessions?: number;
}

interface IAgentInfo {
  provider: string; // e.g. "opencode"
  displayName: string;
  description: string;
  models: ISessionModelInfo[];
  protectedResources?: IProtectedResourceMetadata[];
  customizations?: ICustomizationRef[];
}

interface ISessionModelInfo {
  id: string;
  provider: string;
  name: string;
  maxContextWindow?: number;
  supportsVision?: boolean;
  policyState?: PolicyState;
}

// Session state (subscribed at opencode:/<uuid>)
interface ISessionState {
  summary: ISessionSummary;
  lifecycle: "creating" | "ready" | "creationFailed";
  creationError?: IErrorInfo;
  serverTools?: IToolDefinition[]; // tools opencode provides
  activeClient?: ISessionActiveClient; // tools the client (VSCode) provides
  workingDirectory?: URI;
  turns: ITurn[]; // completed turns
  activeTurn?: IActiveTurn; // in-progress turn
  steeringMessage?: IPendingMessage;
  queuedMessages?: IPendingMessage[];
  customizations?: ISessionCustomization[];
}

interface ISessionSummary {
  resource: URI;
  provider: string;
  title: string;
  status: "idle" | "in-progress" | "error";
  createdAt: number;
  modifiedAt: number;
  model?: string;
  workingDirectory?: URI;
}
```

### Tool Call State Machine

```
LM streams params
      ↓
[streaming] ──────────→ [pending-confirmation] ←──── user denies
      ↓                      ↓
      │                      ↓ user approves
      ↓                      ↓
[pending-confirmation] ───→ [running] ────→ [completed]
      ↑                           ↓
      └─────── mid-exec perm ────┘

Also: [running] → [pending-result-confirmation] → [completed]
      [any] → [cancelled] (user denies / turn cancelled)
```

Tool call statuses:

- `streaming` — LM streaming parameters
- `pending-confirmation` — awaiting user approval
- `running` — executing
- `pending-result-confirmation` — result needs user approval
- `completed` — finished successfully
- `cancelled` — aborted

### Actions (25 total)

**Client-dispatchable** (client sends `dispatchAction` notification):
| Action | Effect |
|--------|--------|
| `session/turnStarted` | Start a new turn (send message) |
| `session/permissionResolved` | Approve/deny a tool call |
| `session/turnCancelled` | Abort in-progress turn |
| `session/modelChanged` | Change selected model |
| `session/titleChanged` | Rename session |
| `session/activeClientChanged` | Claim/release active client role |
| `session/activeClientToolsChanged` | Update client's tool list |
| `session/pendingMessageSet` | Set steering/queued message |
| `session/pendingMessageRemoved` | Remove pending message |
| `session/queuedMessagesReordered` | Reorder queued messages |
| `session/customizationToggled` | Toggle a customization |

**Server-only** (server dispatches, client observes):
| Action | When |
|--------|------|
| `root/agentsChanged` | Agent list changed |
| `session/ready` | Session initialized |
| `session/creationFailed` | Session init failed |
| `session/delta` | Streaming text chunk |
| `session/responsePart` | Structured content (markdown, contentRef, toolCall, reasoning) |
| `session/toolCallStart` | Tool call began |
| `session/toolCallDelta` | Tool call params streaming |
| `session/toolCallReady` | Tool call params complete |
| `session/toolComplete` | Tool execution finished |
| `session/toolResultConfirmed` | User approved/denied tool result |
| `session/turnComplete` | Turn finished |
| `session/error` | Error during turn |
| `session/usage` | Token usage report |
| `session/reasoning` | Reasoning text chunk |
| `session/serverToolsChanged` | Server's tool list changed |
| `session/customizationsChanged` | Customizations changed |

### Notifications (ephemeral, not stored in state)

| Type                    | Payload              |
| ----------------------- | -------------------- |
| `notify/sessionAdded`   | `ISessionSummary`    |
| `notify/sessionRemoved` | `session: URI`       |
| `notify/authRequired`   | `resource`, `reason` |

### Commands (JSON-RPC requests)

| Command           | Params                                                   | Result                                                                 |
| ----------------- | -------------------------------------------------------- | ---------------------------------------------------------------------- |
| `initialize`      | `{ protocolVersion, clientId, initialSubscriptions? }`   | `{ protocolVersion, serverSeq, snapshots[], defaultDirectory? }`       |
| `reconnect`       | `{ clientId, lastSeenServerSeq, subscriptions }`         | `{ type: "replay", actions[] }` or `{ type: "snapshot", snapshots[] }` |
| `subscribe`       | `{ resource: URI }`                                      | `{ snapshot: ISnapshot }`                                              |
| `unsubscribe`     | `{ resource: URI }`                                      | — (notification)                                                       |
| `createSession`   | `{ session: URI, provider?, model?, workingDirectory? }` | `null`                                                                 |
| `disposeSession`  | `{ session: URI }`                                       | `null`                                                                 |
| `listSessions`    | `{ filter? }`                                            | `{ items: ISessionSummary[] }`                                         |
| `fetchTurns`      | `{ session, before?, limit? }`                           | `{ turns: ITurn[], hasMore }`                                          |
| `fetchContent`    | `{ uri, encoding? }`                                     | `{ data, encoding, contentType? }`                                     |
| `writeFile`       | `{ uri, data, encoding, contentType?, createOnly? }`     | `{}`                                                                   |
| `browseDirectory` | `{ uri }`                                                | `{ entries: { name, type }[] }`                                        |
| `authenticate`    | `{ resource, token }`                                    | `{}`                                                                   |

### JSON-RPC 2.0 Message Types

```typescript
// Request
{ "jsonrpc": "2.0", "id": 1, "method": "subscribe", "params": { "resource": "opencode:/abc" } }

// Response
{ "jsonrpc": "2.0", "id": 1, "result": { "snapshot": { "resource": "...", "state": {...}, "fromSeq": 5 } } }
{ "jsonrpc": "2.0", "id": 2, "error": { "code": -32001, "message": "Session not found" } }

// Server → client notification
{ "jsonrpc": "2.0", "method": "action", "params": { "envelope": { "action": {...}, "serverSeq": 6, "origin": undefined } } }
{ "jsonrpc": "2.0", "method": "notification", "params": { "notification": { "type": "notify/sessionAdded", "summary": {...} } } }

// Client → server notification (fire-and-forget)
{ "jsonrpc": "2.0", "method": "dispatchAction", "params": { "clientSeq": 1, "action": {...} } }
```

### Error Codes

| Code     | Name                       | Meaning                                  |
| -------- | -------------------------- | ---------------------------------------- |
| `-32700` | ParseError                 | Invalid JSON                             |
| `-32603` | InternalError              | Server error                             |
| `-32001` | SessionNotFound            | URI doesn't exist                        |
| `-32002` | ProviderNotFound           | Unknown agent provider                   |
| `-32003` | SessionAlreadyExists       | URI already created                      |
| `-32004` | TurnInProgress             | Can't start new turn while one is active |
| `-32005` | UnsupportedProtocolVersion | Client/server version mismatch           |
| `-32006` | ContentNotFound            | ContentRef URI not found                 |
| `-32007` | AuthRequired               | No token for protected resource          |

## File Structure

```
src/
├── index.ts                    # Re-exports protocol types + WsServer/createServer
├── plugin.ts                   # opencode plugin entry — starts WsServer on load
├── opencode-plugin.ts           # Local stub types matching opencode PluginInput/Hooks
├── tool-bridge.ts               # Static IToolDefinition[] for built-in opencode tools
├── json-rpc.ts                  # JSON-RPC 2.0 codec
├── ws-client.ts                 # WsClientState: write-ahead reconciliation
├── session-manager.ts           # SessionManager: bridges AHP sessions ↔ opencode REST API
└── ws-server.ts                 # WsServer: Bun WebSocket, request routing
├── protocol/
│   ├── index.ts
│   ├── state.ts
│   ├── actions.ts
│   ├── commands.ts
│   ├── notifications.ts
│   ├── errors.ts
│   ├── messages.ts
│   ├── reducers.ts
│   └── capabilities.ts

tests/                        # (Phase 11)
```

## Architecture

```
WsServer (Bun WebSocket)
    │
    ├── WsClient[]  (one per connected VSCode instance)
    │       │
    │       └── WsClientState (write-ahead reconciliation)
    │               │
    │               └── protocolReducer(state, action) → newState
    │
    └── SessionManager  (NOT YET WIRED — in-memory sessions used for now)
            │
            ├── opencode sessions ↔ AHP sessions
            ├── opencode tools → AHP IToolDefinition
            └── opencode prompt loop ↔ AHP turn lifecycle
```

## TODO List

### Phase 1: Protocol Foundation ✅

- [x] **DONE: Port protocol types** (`src/protocol/state.ts`)
  - All types ported: `URI`, `StringOrMarkdown`, `IRootState`, `ISessionState`, `ITurn`, `IActiveTurn`, `IUserMessage`, `IToolCallState` (all 6 variants), `IToolDefinition`, `IToolResult`, `IToolResultContent`, `IAgentInfo`, `ISessionModelInfo`, `IErrorInfo`, `IUsageInfo`, `IContentRef`, `ISnapshot`, `IPendingMessage`, `ISessionActiveClient`, `ISessionCustomization`, `ICustomizationRef`, `Icon`, `IProtectedResourceMetadata`
  - All enums ported: `SessionLifecycle`, `SessionStatus`, `TurnState`, `ToolCallStatus`, `ToolCallConfirmationReason`, `ToolCallCancellationReason`, `ResponsePartKind`, `PendingMessageKind`, `PolicyState`, `CustomizationStatus`, `AttachmentType`, `ToolResultContentType`
- [x] **DONE: Port protocol actions** (`src/protocol/actions.ts`)
  - `ActionType` enum (25 action types)
  - All action interfaces, `IActionEnvelope`, `IActionOrigin`
  - Discriminated unions: `IStateAction`, `ISessionAction`, `IRootAction`, `IClientSessionAction`, `IServerSessionAction`
  - `CLIENT_DISPATCHABLE` map, `isClientDispatchable()`, `isRootAction()`, `isSessionAction()`
- [x] **DONE: Port protocol commands** (`src/protocol/commands.ts`)
  - All command params/results: `IInitializeParams/Result`, `IReconnectParams/Result`, `ISubscribeParams/Result`, `ICreateSessionParams`, `IDisposeSessionParams`, `IListSessionsParams/Result`, `IFetchTurnsParams/Result`, `IFetchContentParams/Result`, `IWriteFileParams/Result`, `IBrowseDirectoryParams/Result`, `IAuthenticateParams/Result`
  - `ReconnectResultType` enum, `ContentEncoding` enum, `ICommandMap`
- [x] **DONE: Port protocol notifications** (`src/protocol/notifications.ts`)
  - `NotificationType` enum, `ISessionAddedNotification`, `ISessionRemovedNotification`, `IAuthRequiredNotification`, `AuthRequiredReason` enum, `IProtocolNotification`
- [x] **DONE: Port protocol messages** (`src/protocol/messages.ts`)
  - JSON-RPC base types, `ICommandMap`, `IClientNotificationMap`, `IServerNotificationMap`, all message unions
  - Type guards: `isJsonRpcRequest()`, `isJsonRpcNotification()`, `isJsonRpcResponse()`
- [x] **DONE: Port protocol errors** (`src/protocol/errors.ts`)
  - `AhpErrorCodes` / `JsonRpcErrorCodes` enums, all error code constants
- [x] **DONE: Port protocol reducers** (`src/protocol/reducers.ts`)
  - `rootReducer()` and `sessionReducer()` with exhaustive switch statements
  - Helper functions: `endTurn()`, `updateToolCallInParts()`, `updateResponsePart()`, `softAssertNever()`
- [x] **DONE: Port protocol capabilities** (`src/protocol/capabilities.ts`)
  - `PROTOCOL_VERSION = 1`, `MIN_PROTOCOL_VERSION = 1`, `ProtocolCapabilities`, `capabilitiesForVersion()`
- [x] **DONE: Port client-side state** (`src/ws-client.ts`)
  - `WsClientState` class with write-ahead reconciliation
  - `confirmedState`/`optimisticState` dual state, `pendingActions[]` queue
  - `handleSnapshot()`, `applyAction()`, `receiveEnvelope()`, `receiveNotification()`
  - `actionReplay[]` buffer (cap 100) for reconnection

### Phase 2: WebSocket Server ✅

- [x] **DONE: Implement WebSocket server** (`src/ws-server.ts`)
  - Bun's native WebSocket API (`Bun.serve`), configurable port (default 4097)
  - Multiple client connections, JSON-RPC 2.0 framing
  - Request routing, action notifications, graceful disconnections
- [x] **DONE: Implement JSON-RPC codec** (`src/json-rpc.ts`)
  - `parse()` — parse string/ArrayBuffer → `IProtocolMessage | IJsonRpcErrorResponse`
  - `serializeResponse()`, `serializeError()`, `serializeNotification()`
  - `validateRequest()` — method lookup in `ICommandMap` keys
- [x] **DONE: Implement initialize handshake** (`src/ws-server.ts`)
  - Protocol version validation, `UnsupportedProtocolVersion` (-32005) error
  - `serverSeq` generation, root state snapshots for `initialSubscriptions`
  - Client ID registration
- [x] **DONE: Implement reconnect** (`src/ws-server.ts`)
  - Gap ≤ 100 → `replay` result with buffered actions
  - Gap > 100 → `snapshot` result with fresh snapshots
- [x] **DONE: Implement subscribe/unsubscribe** (`src/ws-server.ts`)
  - `subscribe` → snapshot with `fromSeq`, subscription tracking
  - `unsubscribe` → remove from subscriptions
  - Actions routed to subscribed clients only
- [x] **DONE: Implement action dispatch validation** (`src/ws-server.ts`)
  - `isClientDispatchable()` validation, `serverSeq` attachment
  - Echo back to originating client for write-ahead confirmation
- [x] **DONE: Implement server sequence tracking** (`src/ws-server.ts`)
  - Monotonic `serverSeq`, `replayBuffer[]` (cap 100), `fromSeq` in snapshots

### Phase 3: Session Management

- [x] **DONE: SessionManager class** (`src/session-manager.ts`)
  - `createSession(uri, onAction, opts?)` → POST /session/, maps AHP URI ↔ opencode sessionID, emits `session/ready`
  - `disposeSession(uri)` → DELETE /session/:id, cleans up AbortController
  - `listSessions()` → GET /session/ → ISessionSummary[]
  - `fetchTurns(uri, before?, limit?)` → GET /session/:id/message → ITurn[]
  - `sendMessage(uri, userMessage, onAction)` → POST /session/:id/message with NDJSON streaming, emits full AHP turn lifecycle actions (turnStarted, responsePart/markdown, reasoning, toolCallStart/Ready/Complete, turnComplete)
  - `cancelTurn(uri)` → AbortController.abort()
  - `browseDirectory(dirUri)` → /fs/directory → entries
  - `applyAction(uri, action)` → updates internal ISessionState via sessionReducer
  - `getSessionState(uri)` → current ISessionState
  - `getOpencodeSessionID(uri)` → opencode session ID string

- [x] **DONE: NDJSON streaming → AHP actions** (`src/session-manager.ts`)
  - Text delta → `session/responsePart` (Markdown)
  - Reasoning → `session/reasoning`
  - Tool call detected → `session/toolCallStart`
  - Tool call result → `session/toolCallReady` + `session/toolCallComplete`
  - Turn complete → `session/turnComplete`
  - Error/abort → `session/error` / `session/turnCancelled`

- [x] **DONE: Turn cancellation** (`src/session-manager.ts`)
  - `cancelTurn(uri)` aborts in-flight streaming request

- [x] **DONE: Browse directory** (`src/session-manager.ts`)
  - `browseDirectory(dirUri)` → opencode `/fs/directory` API → `{ entries: { name, type }[] }`

- [x] **DONE: Wire SessionManager into WsServer** (`src/ws-server.ts`)
  - `WsServer` constructor accepts `serverUrl: URL` (defaults to `http://localhost:3000`), instantiates `SessionManager`
  - `handleCreateSession` → `manager.createSession()` with `onAction` callback → `this.dispatchAction()`
  - `handleDisposeSession` → `manager.disposeSession()`
  - `handleListSessions` → `manager.listSessions()`
  - `handleFetchTurns` → `manager.fetchTurns()`
  - `handleBrowseDirectory` → `manager.browseDirectory()`
  - `handleDispatchAction` routes: `session/turnStarted` → `manager.sendMessage()`, `session/turnCancelled` → `manager.cancelTurn()`, other session actions → `manager.applyAction()`
  - `stateFor(resource)` → delegates to `manager.getSessionState()` for session resources
  - `WsServer` no longer maintains its own `sessions: Map` — all session state lives in `SessionManager`

- [ ] **TODO: Implement `fetchContent`** (`src/session-manager.ts`)
  - Resolve `ContentRef` URIs (e.g. `opencode:/<uuid>/content/<id>`)
  - Return content bytes with encoding

- [ ] **TODO: Implement `writeFile`** (`src/session-manager.ts`)
  - Write content to opencode workspace filesystem
  - Validate URI is within session's working directory

### Phase 4: Tool Bridge

- [x] **DONE: Static tool definitions** (`src/tool-bridge.ts`)
  - `OPENCODE_TOOLS: IToolDefinition[]` — hardcoded AHP definitions for all built-in opencode tools: `bash`, `read`, `write`, `edit`, `grep`, `glob`
  - Full `inputSchema` with properties, descriptions for each parameter
  - `annotations` — `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`
  - `_meta.toolKind: "terminal"` for bash
  - `toolResult()` helper — maps opencode tool output (`{ output: string }`) to AHP `ToolResultContentType.Text`

- [x] **DONE: Emit `session/serverToolsChanged` on session creation** (`src/session-manager.ts`)
  - `createSession` now includes `serverTools: OPENCODE_TOOLS` in initial `ISessionState`
  - After `session/ready`, emits `session/serverToolsChanged` with full tool list via `onAction` callback

- [x] **DONE: Plugin entry point** (`src/plugin.ts`)
  - Exports default `plugin(input: PluginInput)` function
  - Starts `WsServer` on port from `OPENCODE_AHP_PORT` env (default 4097), host from `OPENCODE_AHP_HOST` (default localhost)
  - Passes `input.serverUrl` as `serverUrl` to `createServer()` so `SessionManager` can reach opencode REST API
  - Returns `Hooks` with `unload()` to stop server on plugin unload

- [ ] **TODO: Dynamic tool discovery** (`src/tool-bridge.ts`)
  - Tool definitions currently hardcoded; should use opencode's `ToolRegistry` when plugin runs inside opencode process
  - Map opencode Zod-based `Tool.Def.parameters` → AHP `inputSchema` using `zod-to-json-schema`

- [ ] **TODO: Client-provided tools** (`src/tool-bridge.ts`)
  - Track `ISessionActiveClient` (which client is providing tools)
  - Handle `session/activeClientChanged` (client claims active role)
  - Handle `session/activeClientToolsChanged` (client updates its tools)
  - When a client tool is called: emit `session/toolCallStart` with `toolClientId`
  - Route tool execution to the owning client (VSCode)

- [ ] **TODO: Permission bridge** (`src/tool-bridge.ts`)
  - opencode `permission.ask` hook → AHP `session/toolCallReady` (pending-confirmation)
  - AHP `session/toolCallConfirmed` → opencode permission resolution
  - `session/toolResultConfirmed` → transition to completed

### Phase 5: Agent Bridge

- [ ] **TODO: Map AHP `session/turnStarted` → opencode prompt** (`src/agent-bridge.ts`)
  - `session/turnStarted { session, turnId, userMessage }` → `POST /session/:id/message`
  - Convert `IUserMessage` (text + attachments) → opencode prompt format
  - Handle attachments (file, directory, selection) → opencode file references

- [ ] **TODO: Stream opencode responses → AHP actions**
  - opencode streams LLM output via SSE/bus events
  - Map to AHP actions:
    - Text delta → `session/delta` + `session/responsePart` (markdown)
    - Reasoning → `session/reasoning` action
    - Tool call detected → `session/toolCallStart`
    - Tool call streaming → `session/toolCallDelta`
    - Tool call complete → `session/toolCallReady` + `session/toolCallComplete`
    - Usage → `session/usage`
    - Turn complete → `session/turnComplete`
  - Assign `partId` for markdown/reasoning parts, track for delta targeting

### Phase 5: Agent Bridge

- [x] **DONE: `session/turnStarted` → opencode prompt** (`src/ws-server.ts`)
  - `handleDispatchAction` routes `SessionTurnStarted` → `manager.sendMessage(uri, userMessage, onAction→dispatchAction)`
  - opencode streams NDJSON → AHP turn lifecycle actions (turnStarted, delta, toolCall\*, turnComplete)

- [x] **DONE: Turn cancellation** (`src/ws-server.ts`, `src/session-manager.ts`)
  - `session/turnCancelled` → `manager.cancelTurn(uri)` → AbortController.abort()

- [x] **DONE: `root/agentsChanged` announcement** (`src/ws-server.ts`, `src/tool-bridge.ts`)
  - `WsServer.start()` dispatches `root/agentsChanged` with `[OPENCODE_AGENT]`
  - `OPENCODE_AGENT` includes 5 models: Claude Sonnet 4.5, Claude Haiku 4, GPT 4.5, Gemini 2.5 Pro, OpenCode Default
  - Static for now; can be extended to query opencode provider config dynamically

- [x] **DONE: Model selection** (`src/protocol/reducers.ts`)
  - `session/modelChanged` handled by `sessionReducer` — updates `state.summary.model`
  - Routed via `manager.applyAction(uri, sessAction)` in `handleDispatchAction`

### Phase 6: Permission Bridge

- [x] **DONE: Permission bridge** (`src/permission-bridge.ts`, `src/session-manager.ts`, `src/ws-server.ts`)
  - `PermissionBridge` class subscribes to opencode SSE event stream (`GET /event`) to intercept `permission.Asked` and `permission.Replied` Bus events
  - NDJSON `tool-call` event → `bridge.onToolCallStart()` → emits `toolCallStart` + `toolCallReady` (pending-confirmation) immediately (opencode publishes `Permission.Asked` before tool execution begins)
  - NDJSON `tool-result` event → `bridge.onToolResult()` → emits `toolCallComplete`
  - SSE `permission.Replied` → `bridge.onPermissionRepliedSSE()` → emits `toolCallConfirmed` (approved/denied) to VSCode, calls `POST /permission/:requestID/reply` to reply to opencode
  - If tool result arrives before permission reply: buffers result and emits confirmed+complete when reply arrives
  - `WsServer.handleDispatchAction` routes `session/toolCallConfirmed` → `manager.confirmToolCall()` → `bridge.onVSCodeConfirmed()` → `Permission.reply()` REST call
  - `SessionManager.confirmToolCall(uri, turnId, toolCallId, approved, reason)` bridges VSCode confirmation → opencode permission reply

- [x] **DONE: Permission patterns** (`src/permission-bridge.ts`)
  - `ToolCallConfirmationReason.UserAction` mapped from approved permission replies
  - `ToolCallCancellationReason.Denied` mapped from rejected permission replies
  - `confirmationTitle` set to tool name for pending-confirmation UI in VSCode

### Phase 7: Protocol Notifications

- [x] **DONE: `notify/sessionAdded`** (`src/session-manager.ts`, `src/ws-server.ts`)
  - `SessionManager` constructor accepts `onNotification` callback
  - `createSession` emits `notify/sessionAdded { summary }` via `onNotification`
  - `WsServer` passes `broadcastNotification` as the callback

- [x] **DONE: `notify/sessionRemoved`** (`src/session-manager.ts`, `src/ws-server.ts`)
  - `disposeSession` emits `notify/sessionRemoved { session: uri }` via `onNotification`
  - Broadcast to all connected clients via `broadcastNotification`

- [ ] **TODO: `notify/authRequired`** (future)
  - When opencode agent requires auth → emit notification

### Phase 8: Root State

- [x] **DONE: Track `root/activeSessions`** (`src/ws-server.ts`, `src/session-manager.ts`)
  - `WsServer.rootState` now includes `activeSessions: number`
  - `handleCreateSession` → after session created → dispatches `root/activeSessionsChanged` with new count
  - `handleDisposeSession` → after session disposed → dispatches `root/activeSessionsChanged` with new count
  - `SessionManager.getActiveSessionCount()` returns `this.sessions.size`

### Phase 9: Advanced Features

- [x] **DONE: Working directory** (`src/session-manager.ts`, `src/ws-server.ts`)
  - `createSession` accepts `workingDirectory` param → stored in `ISessionSummary.workingDirectory`
  - `browseDirectory` operates on the provided directory URI
  - SessionManager stores `workingDirectory` in session summary

- [ ] **TODO: Steering messages** (`IPendingMessage` with `PendingMessageKind.Steering`)
  - Would require opencode-side support to inject message into current LLM turn
  - Not implementable via REST API alone

- [ ] **TODO: Queued messages** (`IPendingMessage` with `PendingMessageKind.Queued`)
  - Would require tracking `session/turnComplete` and auto-starting new turns
  - Complex state management; not implementable via REST API alone

- [ ] **TODO: Customizations (Open Plugins)**
  - Would require opencode Open Plugins integration
  - Not implementable via REST API alone

- [ ] **TODO: Result confirmation** (`ToolCallStatus.PendingResultConfirmation`)
  - AHP state machine supports `PendingResultConfirmation` status
  - `session/toolCallResultConfirmed` handled by sessionReducer
  - Note: tool results from opencode are already finalized; confirmation is recorded in state

- [ ] **TODO: Content refs for large outputs**
  - Would require implementing a content storage/retrieval system
  - Tool outputs are currently inlined in session state

### Phase 10: Plugin Integration

- [x] **DONE: Plugin entry point** (`src/plugin.ts`)
  - Implements `Plugin` function: `(input: PluginInput) => Promise<Hooks>`
  - Reads `OPENCODE_AHP_PORT` (default 4097) and `OPENCODE_AHP_HOST` (default localhost)
  - Returns Hooks with `unload()` to stop WsServer on plugin unload
  - Passes `input.serverUrl` to SessionManager for REST API access

- [ ] **TODO: Config hook — read AHP settings from opencode config**
  - Currently uses env vars; could read from opencode config system via `input.client`
  - PluginInput does not directly expose config — env vars remain the primary config method

- [ ] **TODO: Event hooks — subscribe to opencode Bus events**
  - Could subscribe to opencode Bus for additional events (session status, etc.)
  - Currently uses SSE stream for permission events

- [ ] **TODO: Tool hooks — expose opencode tools as AHP server tools**
  - `OPENCODE_TOOLS` provides static AHP definitions
  - Dynamic tool discovery from opencode ToolRegistry not yet implemented

- [ ] **TODO: Graceful shutdown**
  - WsServer.stop() already cleans up WebSocket connections on unload
  - Could add session cleanup on shutdown

- [ ] **TODO: Logging**
  - Could use opencode `Log` service for structured logging
  - Currently uses console.log for debugging

### Phase 11: Testing

- [x] **DONE: Reducer tests** (`tests/protocol/reducers.test.ts`)
  - 35 tests covering `rootReducer` and `sessionReducer`
  - Tests for all 25+ action types: session lifecycle, turn lifecycle, tool call state machine, pending messages, customizations
  - Tests for `softAssertNever` unknown-action handling
  - Tests use vitest with type checking

- [x] **DONE: Action type guard tests** (`tests/protocol/actions.test.ts`)
  - 25 tests covering `CLIENT_DISPATCHABLE`, `isRootAction`, `isSessionAction`, `isClientDispatchable`
  - Verifies server-only vs client-dispatchable action classification

- [ ] **TODO: Session lifecycle integration tests** (`tests/integration/session.test.ts`)
  - `initialize` → `subscribe` → `createSession` → `session/ready`
  - Multiple concurrent sessions
  - `disposeSession` → `session/removed` notification
  - Requires HTTP mock setup for SessionManager REST calls

- [ ] **TODO: Turn lifecycle integration tests** (`tests/integration/turn.test.ts`)
  - `session/turnStarted` → streaming `session/delta` → `session/turnComplete`
  - Tool call flow: `toolCallStart` → `toolCallDelta` → `toolCallReady` → `toolCallComplete`
  - Permission flow: `toolCallReady` (pending-confirm) → `session/toolCallConfirmed` (approve) → `toolCallComplete`
  - Turn cancellation: `session/turnCancelled` → turn aborts
  - Requires HTTP mock + SSE mock setup

- [ ] **TODO: Reconnection tests** (`tests/integration/reconnect.test.ts`)
  - Disconnect → reconnect → receive missed actions (within buffer)
  - Disconnect → long gap → receive fresh snapshots
  - Reconnect with different subscriptions

- [ ] **TODO: Write-ahead reconciliation tests** (`tests/integration/reconciliation.test.ts`)
  - Client applies optimistic action, server echoes back
  - Foreign actions interleave correctly
  - Rejected actions are reverted

- [ ] **TODO: Tool bridge tests** (`tests/tool-bridge.test.ts`)
  - opencode tool → AHP `IToolDefinition` mapping for each tool
  - opencode tool result → AHP `IToolResult` content types

## Key Design Decisions

### 1. Protocol types are manually maintained

VSCode auto-generates types from a separate `agent-host-protocol` repo. We manually port them here since there's no separate package. Keep in sync with VSCode v1 protocol.

### 2. Pure reducers are identical to VSCode

The `rootReducer` and `sessionReducer` are copied verbatim from VSCode (MIT licensed). They're pure functions with no dependencies on opencode internals — they operate only on the AHP state/action types.

### 3. opencode ↔ AHP mapping happens outside the reducer

The reducer handles only AHP state. The `SessionManager` is responsible for translating between opencode concepts and AHP concepts. This keeps the protocol layer clean and testable.

### 4. Tool execution uses opencode's permission system

AHP models permission as a state machine transition (`pending-confirmation` → `running`). opencode models it as a hook. The `PermissionBridge` maps between them.

### 5. Client-provided tools (VSCode-side) not implemented in Phase 1

Phase 1 focuses on opencode as the agent backend with opencode tools. VSCode providing tools to the session is a future phase.

### 6. No filesystem virtualization in Phase 1

`writeFile` and `browseDirectory` operate on the real opencode workspace. Content refs are a Phase 9 feature.

## References

- [VSCode Agent Host Protocol](https://github.com/microsoft/vscode/tree/main/src/vs/platform/agentHost/common/state)
- [VSCode Agent Host Testing Instructions](https://github.com/microsoft/vscode/blob/main/.github/instructions/agentHostTesting.instructions.md)
- [opencode Plugin SDK](https://github.com/anomalyco/opencode/tree/main/packages/plugin)
- [AHP Protocol Specification](https://github.com/microsoft/vscode/blob/main/src/vs/platform/agentHost/common/state/protocol.md)
- [AHP Design Document](https://github.com/microsoft/vscode/blob/main/src/vs/platform/agentHost/common/state/design.md)

## License

MIT — same as VSCode and opencode.
