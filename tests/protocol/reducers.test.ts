import { describe, test, expect } from "vitest";
import { rootReducer, sessionReducer } from "../../src/protocol/reducers.js";
import { ActionType } from "../../src/protocol/actions.js";
import {
  SessionLifecycle,
  SessionStatus,
  TurnState,
  ToolCallStatus,
  ToolCallConfirmationReason,
  ToolCallCancellationReason,
  ResponsePartKind,
  PendingMessageKind,
} from "../../src/protocol/state.js";

const SESSION_URI = "opencode:/test-session" as const;

function makeSession(
  overrides?: Partial<{
    lifecycle: SessionLifecycle;
    status: SessionStatus;
    activeTurn: unknown;
    turns: unknown[];
  }>,
): ReturnType<typeof sessionReducer> {
  return {
    summary: {
      resource: SESSION_URI,
      provider: "opencode",
      title: "Test",
      status: SessionStatus.Idle,
      createdAt: 0,
      modifiedAt: 0,
    },
    lifecycle: SessionLifecycle.Ready,
    turns: [],
    ...overrides,
  } as ReturnType<typeof sessionReducer>;
}

function makeToolCallResponsePart(
  status: ToolCallStatus,
  confirmed?: ToolCallConfirmationReason,
) {
  return {
    kind: ResponsePartKind.ToolCall as const,
    toolCall: {
      toolCallId: "call-1",
      toolName: "bash",
      displayName: "Bash",
      status,
      confirmed,
      invocationMessage: "",
    },
  };
}

describe("rootReducer", () => {
  test("initial state has agents and activeSessions", () => {
    const state = rootReducer(
      { agents: [], activeSessions: 0 },
      { type: ActionType.RootAgentsChanged, agents: [] },
    );
    expect(state.agents).toEqual([]);
    expect(state.activeSessions).toBe(0);
  });

  test("RootAgentsChanged updates agents", () => {
    const agents = [
      {
        provider: "opencode",
        displayName: "OpenCode",
        description: "",
        models: [],
      },
    ];
    const state = rootReducer(
      { agents: [], activeSessions: 0 },
      { type: ActionType.RootAgentsChanged, agents },
    );
    expect(state.agents).toEqual(agents);
  });

  test("RootActiveSessionsChanged updates activeSessions", () => {
    const state = rootReducer(
      { agents: [], activeSessions: 0 },
      { type: ActionType.RootActiveSessionsChanged, activeSessions: 5 },
    );
    expect(state.activeSessions).toBe(5);
  });
});

describe("sessionReducer", () => {
  test("SessionReady transitions lifecycle to Ready and status to Idle", () => {
    const initial = makeSession({ lifecycle: SessionLifecycle.Creating });
    const result = sessionReducer(initial, {
      type: ActionType.SessionReady,
      session: SESSION_URI,
    });
    expect(result.lifecycle).toBe(SessionLifecycle.Ready);
    expect(result.summary.status).toBe(SessionStatus.Idle);
  });

  test("SessionCreationFailed transitions lifecycle to CreationFailed", () => {
    const initial = makeSession({ lifecycle: SessionLifecycle.Creating });
    const result = sessionReducer(initial, {
      type: ActionType.SessionCreationFailed,
      session: SESSION_URI,
      error: { errorType: "init-failed", message: "boom" },
    });
    expect(result.lifecycle).toBe(SessionLifecycle.CreationFailed);
    expect(result.creationError).toEqual({
      errorType: "init-failed",
      message: "boom",
    });
  });

  test("SessionTurnStarted creates activeTurn and sets status to InProgress", () => {
    const initial = makeSession();
    const result = sessionReducer(initial, {
      type: ActionType.SessionTurnStarted,
      session: SESSION_URI,
      turnId: "turn-1",
      userMessage: { text: "hello" },
    });
    expect(result.summary.status).toBe(SessionStatus.InProgress);
    expect(result.activeTurn).toBeDefined();
    expect(result.activeTurn!.id).toBe("turn-1");
    expect(result.activeTurn!.userMessage.text).toBe("hello");
    expect(result.activeTurn!.responseParts).toEqual([]);
  });

  test("SessionTurnStarted with queuedMessageId clears matching steeringMessage", () => {
    const initial = makeSession({
      steeringMessage: { id: "queued-1", userMessage: { text: "steer" } },
    }) as ReturnType<typeof sessionReducer> & {
      steeringMessage: { id: string; userMessage: { text: string } };
    };
    const result = sessionReducer(initial, {
      type: ActionType.SessionTurnStarted,
      session: SESSION_URI,
      turnId: "turn-1",
      userMessage: { text: "hello" },
      queuedMessageId: "queued-1",
    });
    expect(result.steeringMessage).toBeUndefined();
  });

  test("SessionTurnComplete moves activeTurn to turns and sets status to Idle", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionTurnComplete,
      session: SESSION_URI,
      turnId: "turn-1",
    });
    expect(result.activeTurn).toBeUndefined();
    expect(result.turns.length).toBe(1);
    expect(result.turns[0]!.state).toBe(TurnState.Complete);
    expect(result.summary.status).toBe(SessionStatus.Idle);
  });

  test("SessionTurnComplete ignores wrong turnId", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionTurnComplete,
      session: SESSION_URI,
      turnId: "turn-wrong",
    });
    expect(result.activeTurn).toBeDefined();
    expect(result.turns.length).toBe(0);
  });

  test("SessionTurnCancelled moves activeTurn to turns with Cancelled state", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionTurnCancelled,
      session: SESSION_URI,
      turnId: "turn-1",
    });
    expect(result.turns[0]!.state).toBe(TurnState.Cancelled);
    expect(result.summary.status).toBe(SessionStatus.Idle);
  });

  test("SessionError moves activeTurn to turns with Error state", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionError,
      session: SESSION_URI,
      turnId: "turn-1",
      error: { errorType: "oops", message: "something failed" },
    });
    expect(result.turns[0]!.state).toBe(TurnState.Error);
    expect(result.turns[0]!.error).toEqual({
      errorType: "oops",
      message: "something failed",
    });
    expect(result.summary.status).toBe(SessionStatus.Error);
  });

  test("SessionToolCallStart appends toolCall part to activeTurn", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionToolCallStart,
      session: SESSION_URI,
      turnId: "turn-1",
      toolCallId: "call-1",
      toolName: "bash",
      displayName: "Bash",
    });
    expect(result.activeTurn!.responseParts.length).toBe(1);
    expect(result.activeTurn!.responseParts[0]!.kind).toBe(
      ResponsePartKind.ToolCall,
    );
    expect(
      (
        result.activeTurn!.responseParts[0] as {
          toolCall: { toolCallId: string; status: string };
        }
      ).toolCall.toolCallId,
    ).toBe("call-1");
    expect(
      (result.activeTurn!.responseParts[0] as { toolCall: { status: string } })
        .toolCall.status,
    ).toBe(ToolCallStatus.Streaming);
  });

  test("SessionToolCallDelta updates partialInput on streaming tool call", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [makeToolCallResponsePart(ToolCallStatus.Streaming)],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionToolCallDelta,
      session: SESSION_URI,
      turnId: "turn-1",
      toolCallId: "call-1",
      content: "more text",
    });
    const tc = (
      result.activeTurn!.responseParts[0] as {
        toolCall: { partialInput?: string };
      }
    ).toolCall;
    expect(tc.partialInput).toBe("more text");
  });

  test("SessionToolCallReady transitions to PendingConfirmation without confirmed flag", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [makeToolCallResponsePart(ToolCallStatus.Streaming)],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionToolCallReady,
      session: SESSION_URI,
      turnId: "turn-1",
      toolCallId: "call-1",
      invocationMessage: "Running bash",
      confirmationTitle: "Bash",
    });
    const tc = (
      result.activeTurn!.responseParts[0] as { toolCall: { status: string } }
    ).toolCall;
    expect(tc.status).toBe(ToolCallStatus.PendingConfirmation);
  });

  test("SessionToolCallReady transitions to Running with confirmed=true", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [makeToolCallResponsePart(ToolCallStatus.Streaming)],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionToolCallReady,
      session: SESSION_URI,
      turnId: "turn-1",
      toolCallId: "call-1",
      invocationMessage: "Running bash",
      confirmed: ToolCallConfirmationReason.UserAction,
    });
    const tc = (
      result.activeTurn!.responseParts[0] as { toolCall: { status: string } }
    ).toolCall;
    expect(tc.status).toBe(ToolCallStatus.Running);
  });

  test("SessionToolCallConfirmed approves PendingConfirmation → Running", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [
          makeToolCallResponsePart(ToolCallStatus.PendingConfirmation),
        ],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionToolCallConfirmed,
      session: SESSION_URI,
      turnId: "turn-1",
      toolCallId: "call-1",
      approved: true,
      confirmed: ToolCallConfirmationReason.UserAction,
    } as Parameters<typeof sessionReducer>[1]);
    const tc = (
      result.activeTurn!.responseParts[0] as { toolCall: { status: string } }
    ).toolCall;
    expect(tc.status).toBe(ToolCallStatus.Running);
  });

  test("SessionToolCallConfirmed denies PendingConfirmation → Cancelled", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [
          makeToolCallResponsePart(ToolCallStatus.PendingConfirmation),
        ],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionToolCallConfirmed,
      session: SESSION_URI,
      turnId: "turn-1",
      toolCallId: "call-1",
      approved: false,
      reason: ToolCallCancellationReason.Denied,
    } as Parameters<typeof sessionReducer>[1]);
    const tc = (
      result.activeTurn!.responseParts[0] as {
        toolCall: { status: string; reason?: string };
      }
    ).toolCall;
    expect(tc.status).toBe(ToolCallStatus.Cancelled);
    expect(tc.reason).toBe(ToolCallCancellationReason.Denied);
  });

  test("SessionToolCallComplete transitions Running → Completed", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [
          makeToolCallResponsePart(
            ToolCallStatus.Running,
            ToolCallConfirmationReason.UserAction,
          ),
        ],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionToolCallComplete,
      session: SESSION_URI,
      turnId: "turn-1",
      toolCallId: "call-1",
      result: {
        success: true,
        pastTenseMessage: "Tool executed",
        content: [{ type: "text" as const, text: "output" }],
      },
    });
    const tc = (
      result.activeTurn!.responseParts[0] as { toolCall: { status: string } }
    ).toolCall;
    expect(tc.status).toBe(ToolCallStatus.Completed);
  });

  test("SessionToolCallComplete transitions PendingConfirmation → Completed (auto-approve on complete)", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [
          makeToolCallResponsePart(ToolCallStatus.PendingConfirmation),
        ],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionToolCallComplete,
      session: SESSION_URI,
      turnId: "turn-1",
      toolCallId: "call-1",
      result: {
        success: true,
        pastTenseMessage: "Tool ran",
        content: [{ type: "text" as const, text: "ok" }],
      },
    });
    const tc = (
      result.activeTurn!.responseParts[0] as { toolCall: { status: string } }
    ).toolCall;
    expect(tc.status).toBe(ToolCallStatus.Completed);
  });

  test("SessionToolCallResultConfirmed approves PendingResultConfirmation → Completed", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [
          {
            kind: ResponsePartKind.ToolCall,
            toolCall: {
              toolCallId: "call-1",
              toolName: "bash",
              displayName: "Bash",
              status: ToolCallStatus.PendingResultConfirmation,
              invocationMessage: "",
              confirmed: ToolCallConfirmationReason.UserAction,
              success: true,
              pastTenseMessage: "Ran",
              content: [{ type: "text" as const, text: "result" }],
            },
          },
        ],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionToolCallResultConfirmed,
      session: SESSION_URI,
      turnId: "turn-1",
      toolCallId: "call-1",
      approved: true,
    });
    const tc = (
      result.activeTurn!.responseParts[0] as { toolCall: { status: string } }
    ).toolCall;
    expect(tc.status).toBe(ToolCallStatus.Completed);
  });

  test("SessionToolCallResultConfirmed denies PendingResultConfirmation → Cancelled with ResultDenied", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [
          {
            kind: ResponsePartKind.ToolCall,
            toolCall: {
              toolCallId: "call-1",
              toolName: "bash",
              displayName: "Bash",
              status: ToolCallStatus.PendingResultConfirmation,
              invocationMessage: "",
              confirmed: ToolCallConfirmationReason.UserAction,
            },
          },
        ],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionToolCallResultConfirmed,
      session: SESSION_URI,
      turnId: "turn-1",
      toolCallId: "call-1",
      approved: false,
    });
    const tc = (
      result.activeTurn!.responseParts[0] as {
        toolCall: { status: string; reason?: string };
      }
    ).toolCall;
    expect(tc.status).toBe(ToolCallStatus.Cancelled);
    expect(tc.reason).toBe(ToolCallCancellationReason.ResultDenied);
  });

  test("SessionTitleChanged updates title", () => {
    const initial = makeSession();
    const result = sessionReducer(initial, {
      type: ActionType.SessionTitleChanged,
      session: SESSION_URI,
      title: "New Title",
    });
    expect(result.summary.title).toBe("New Title");
  });

  test("SessionModelChanged updates model", () => {
    const initial = makeSession();
    const result = sessionReducer(initial, {
      type: ActionType.SessionModelChanged,
      session: SESSION_URI,
      model: "claude-sonnet-4-5",
    });
    expect(result.summary.model).toBe("claude-sonnet-4-5");
  });

  test("SessionServerToolsChanged replaces serverTools", () => {
    const initial = makeSession();
    const tools = [
      { id: "bash", name: "bash", description: "", inputSchema: {} },
    ];
    const result = sessionReducer(initial, {
      type: ActionType.SessionServerToolsChanged,
      session: SESSION_URI,
      tools: tools as Parameters<typeof sessionReducer>[1] extends {
        tools: infer T;
      }
        ? T
        : never,
    });
    expect(result.serverTools).toEqual(tools);
  });

  test("SessionActiveClientChanged sets activeClient", () => {
    const initial = makeSession();
    const result = sessionReducer(initial, {
      type: ActionType.SessionActiveClientChanged,
      session: SESSION_URI,
      activeClient: { clientId: "vscode", name: "VSCode" },
    });
    expect(result.activeClient).toEqual({ clientId: "vscode", name: "VSCode" });
  });

  test("SessionActiveClientChanged with null clears activeClient", () => {
    const initial = makeSession({
      activeClient: { clientId: "vscode", name: "VSCode" },
    } as ReturnType<typeof sessionReducer>);
    const result = sessionReducer(initial, {
      type: ActionType.SessionActiveClientChanged,
      session: SESSION_URI,
      activeClient: null,
    });
    expect(result.activeClient).toBeUndefined();
  });

  test("SessionPendingMessageSet with Steering kind sets steeringMessage", () => {
    const initial = makeSession();
    const result = sessionReducer(initial, {
      type: ActionType.SessionPendingMessageSet,
      session: SESSION_URI,
      kind: PendingMessageKind.Steering,
      id: "steer-1",
      userMessage: { text: "be helpful" },
    });
    expect(result.steeringMessage).toEqual({
      id: "steer-1",
      userMessage: { text: "be helpful" },
    });
  });

  test("SessionPendingMessageSet with Queued kind appends to queuedMessages", () => {
    const initial = makeSession();
    const result = sessionReducer(initial, {
      type: ActionType.SessionPendingMessageSet,
      session: SESSION_URI,
      kind: PendingMessageKind.Queued,
      id: "queue-1",
      userMessage: { text: "follow up" },
    });
    expect(result.queuedMessages).toEqual([
      { id: "queue-1", userMessage: { text: "follow up" } },
    ]);
  });

  test("SessionPendingMessageSet replaces existing queued message with same id", () => {
    const initial = makeSession({
      queuedMessages: [{ id: "queue-1", userMessage: { text: "old" } }],
    } as ReturnType<typeof sessionReducer> & {
      queuedMessages: Array<{ id: string; userMessage: { text: string } }>;
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionPendingMessageSet,
      session: SESSION_URI,
      kind: PendingMessageKind.Queued,
      id: "queue-1",
      userMessage: { text: "new" },
    });
    expect(result.queuedMessages!.length).toBe(1);
    expect(result.queuedMessages![0].userMessage.text).toBe("new");
  });

  test("SessionPendingMessageRemoved with Steering kind clears steeringMessage", () => {
    const initial = makeSession({
      steeringMessage: { id: "steer-1", userMessage: { text: "be helpful" } },
    } as ReturnType<typeof sessionReducer> & {
      steeringMessage: { id: string; userMessage: { text: string } };
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionPendingMessageRemoved,
      session: SESSION_URI,
      kind: PendingMessageKind.Steering,
      id: "steer-1",
    });
    expect(result.steeringMessage).toBeUndefined();
  });

  test("SessionPendingMessageRemoved with Queued kind removes from queuedMessages", () => {
    const initial = makeSession({
      queuedMessages: [
        { id: "queue-1", userMessage: { text: "a" } },
        { id: "queue-2", userMessage: { text: "b" } },
      ],
    } as ReturnType<typeof sessionReducer> & {
      queuedMessages: Array<{ id: string; userMessage: { text: string } }>;
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionPendingMessageRemoved,
      session: SESSION_URI,
      kind: PendingMessageKind.Queued,
      id: "queue-1",
    });
    expect(result.queuedMessages!.length).toBe(1);
    expect(result.queuedMessages![0].id).toBe("queue-2");
  });

  test("SessionReasoning updates existing reasoning part by partId", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [
          {
            kind: ResponsePartKind.Reasoning,
            id: "reason-1",
            content: "thinking...",
          },
        ],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionReasoning,
      session: SESSION_URI,
      turnId: "turn-1",
      partId: "reason-1",
      content: " more",
    });
    const part = result.activeTurn!.responseParts[0] as {
      kind: string;
      content: string;
    };
    expect(part.content).toBe("thinking... more");
  });

  test("SessionUsage sets usage on activeTurn", () => {
    const initial = makeSession({
      activeTurn: {
        id: "turn-1",
        userMessage: { text: "hello" },
        responseParts: [],
        usage: undefined,
      },
    });
    const result = sessionReducer(initial, {
      type: ActionType.SessionUsage,
      session: SESSION_URI,
      turnId: "turn-1",
      usage: { totalTokens: 1000, promptTokens: 500, completionTokens: 500 },
    });
    expect(result.activeTurn!.usage).toEqual({
      totalTokens: 1000,
      promptTokens: 500,
      completionTokens: 500,
    });
  });
});

describe("softAssertNever", () => {
  test("rootReducer returns state unchanged for unknown action", () => {
    const state = { agents: [], activeSessions: 0 };
    const warnings: string[] = [];
    // @ts-expect-error - intentionally passing bad action to test handler
    const result = rootReducer(state, { type: "root/unknown" }, (m) =>
      warnings.push(m),
    );
    expect(result).toEqual(state);
    expect(warnings.length).toBeGreaterThan(0);
  });

  test("sessionReducer returns state unchanged for unknown action", () => {
    const state = makeSession();
    const warnings: string[] = [];
    // @ts-expect-error - intentionally passing bad action to test handler
    const result = sessionReducer(state, { type: "session/unknown" }, (m) =>
      warnings.push(m),
    );
    expect(result).toEqual(state);
    expect(warnings.length).toBeGreaterThan(0);
  });
});
