import { describe, test, expect } from "vitest";
import {
  CLIENT_DISPATCHABLE,
  isClientDispatchable,
  isRootAction,
  isSessionAction,
} from "../../src/protocol/actions.js";
import { ActionType } from "../../src/protocol/actions.js";

describe("CLIENT_DISPATCHABLE", () => {
  test("SessionTurnStarted is client dispatchable", () => {
    expect(CLIENT_DISPATCHABLE[ActionType.SessionTurnStarted]).toBe(true);
  });

  test("SessionToolCallConfirmed is client dispatchable", () => {
    expect(CLIENT_DISPATCHABLE[ActionType.SessionToolCallConfirmed]).toBe(true);
  });

  test("SessionToolCallComplete is client dispatchable", () => {
    expect(CLIENT_DISPATCHABLE[ActionType.SessionToolCallComplete]).toBe(true);
  });

  test("SessionToolCallResultConfirmed is client dispatchable", () => {
    expect(CLIENT_DISPATCHABLE[ActionType.SessionToolCallResultConfirmed]).toBe(
      true,
    );
  });

  test("SessionTurnCancelled is client dispatchable", () => {
    expect(CLIENT_DISPATCHABLE[ActionType.SessionTurnCancelled]).toBe(true);
  });

  test("SessionTitleChanged is client dispatchable", () => {
    expect(CLIENT_DISPATCHABLE[ActionType.SessionTitleChanged]).toBe(true);
  });

  test("SessionModelChanged is client dispatchable", () => {
    expect(CLIENT_DISPATCHABLE[ActionType.SessionModelChanged]).toBe(true);
  });

  test("SessionActiveClientChanged is client dispatchable", () => {
    expect(CLIENT_DISPATCHABLE[ActionType.SessionActiveClientChanged]).toBe(
      true,
    );
  });

  test("SessionActiveClientToolsChanged is client dispatchable", () => {
    expect(
      CLIENT_DISPATCHABLE[ActionType.SessionActiveClientToolsChanged],
    ).toBe(true);
  });

  test("SessionPendingMessageSet is client dispatchable", () => {
    expect(CLIENT_DISPATCHABLE[ActionType.SessionPendingMessageSet]).toBe(true);
  });

  test("SessionPendingMessageRemoved is client dispatchable", () => {
    expect(CLIENT_DISPATCHABLE[ActionType.SessionPendingMessageRemoved]).toBe(
      true,
    );
  });

  test("SessionQueuedMessagesReordered is client dispatchable", () => {
    expect(CLIENT_DISPATCHABLE[ActionType.SessionQueuedMessagesReordered]).toBe(
      true,
    );
  });

  test("SessionCustomizationToggled is client dispatchable", () => {
    expect(CLIENT_DISPATCHABLE[ActionType.SessionCustomizationToggled]).toBe(
      true,
    );
  });

  test("SessionReady is NOT client dispatchable", () => {
    expect(CLIENT_DISPATCHABLE[ActionType.SessionReady]).toBeUndefined();
  });

  test("SessionToolCallStart is NOT client dispatchable", () => {
    expect(
      CLIENT_DISPATCHABLE[ActionType.SessionToolCallStart],
    ).toBeUndefined();
  });

  test("SessionResponsePart is NOT client dispatchable", () => {
    expect(CLIENT_DISPATCHABLE[ActionType.SessionResponsePart]).toBeUndefined();
  });
});

describe("isRootAction", () => {
  test("root/agentsChanged is a root action", () => {
    expect(
      isRootAction({ type: ActionType.RootAgentsChanged, agents: [] }),
    ).toBe(true);
  });

  test("root/activeSessionsChanged is a root action", () => {
    expect(
      isRootAction({
        type: ActionType.RootActiveSessionsChanged,
        activeSessions: 0,
      }),
    ).toBe(true);
  });

  test("session/ready is NOT a root action", () => {
    expect(
      isRootAction({
        type: ActionType.SessionReady,
        session: "opencode:/test",
      }),
    ).toBe(false);
  });
});

describe("isSessionAction", () => {
  test("session/ready is a session action", () => {
    expect(
      isSessionAction({
        type: ActionType.SessionReady,
        session: "opencode:/test",
      }),
    ).toBe(true);
  });

  test("session/turnStarted is a session action", () => {
    expect(
      isSessionAction({
        type: ActionType.SessionTurnStarted,
        session: "opencode:/test",
        turnId: "t1",
        userMessage: { text: "hi" },
      }),
    ).toBe(true);
  });

  test("root/agentsChanged is NOT a session action", () => {
    expect(
      isSessionAction({ type: ActionType.RootAgentsChanged, agents: [] }),
    ).toBe(false);
  });
});

describe("isClientDispatchable", () => {
  test("SessionTurnStarted is client dispatchable via type guard", () => {
    expect(
      isClientDispatchable({
        type: ActionType.SessionTurnStarted,
        session: "opencode:/test",
        turnId: "t1",
        userMessage: { text: "hi" },
      }),
    ).toBe(true);
  });

  test("SessionReady is NOT client dispatchable via type guard", () => {
    expect(
      isClientDispatchable({
        type: ActionType.SessionReady,
        session: "opencode:/test",
      }),
    ).toBe(false);
  });

  test("SessionToolCallStart is NOT client dispatchable via type guard", () => {
    expect(
      isClientDispatchable({
        type: ActionType.SessionToolCallStart,
        session: "opencode:/test",
        turnId: "t1",
        toolCallId: "c1",
        toolName: "bash",
        displayName: "Bash",
      }),
    ).toBe(false);
  });
});
