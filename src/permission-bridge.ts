import type { URI } from "./protocol/state.js";
import type { IStateAction } from "./protocol/actions.js";
import { ActionType } from "./protocol/actions.js";
import {
  ToolCallConfirmationReason,
  ToolCallCancellationReason,
  ToolResultContentType,
} from "./protocol/state.js";

interface PendingRequest {
  state: "waiting-result" | "waiting-confirmation" | "done";
  permissionRequestID: string;
  turnId: string;
  toolName: string;
  pendingResult?: { output?: string; error?: string };
}

type PermissionEvent = {
  type: string;
  properties: Record<string, unknown>;
};

type PermissionBridgeEvents = {
  action: (action: IStateAction) => void;
  replyPermission: (
    requestID: string,
    reply: "once" | "always" | "reject",
    message?: string,
  ) => Promise<void>;
};

export class PermissionBridge {
  private pendingRequests: Map<string, PendingRequest> = new Map();
  private es: EventSource | undefined;
  private serverUrl: URL;
  private events: PermissionBridgeEvents;

  constructor(serverUrl: URL, events: PermissionBridgeEvents) {
    this.serverUrl = serverUrl;
    this.events = events;
  }

  start(): void {
    this.stop();
    const eventUrl = new URL("/event", this.serverUrl);
    this.es = new EventSource(eventUrl);
    const handler = (e: { data: string }) => {
      try {
        const event = JSON.parse(e.data) as PermissionEvent;
        const props = (event as { properties: Record<string, unknown> })
          .properties;
        if (event.type === "permission.Asked") {
          this.onPermissionAsked("", props);
        } else if (event.type === "permission.Replied") {
          this.onPermissionReplied("", props);
        }
      } catch {}
    };
    (
      this.es as unknown as { onmessage: (e: { data: string }) => void }
    ).onmessage = handler;
  }

  stop(): void {
    this.es?.close();
    this.es = undefined;
  }

  /**
   * Called when NDJSON stream shows a tool-call event.
   * Emits toolCallStart immediately, toolCallReady (pending-confirmation) immediately,
   * because Permission.Asked is always published before tool execution begins.
   */
  onToolCallStart(
    uri: URI,
    turnId: string,
    callID: string,
    toolName: string,
  ): void {
    const pending: PendingRequest = {
      state: "waiting-result",
      permissionRequestID: "",
      turnId,
      toolName,
    };
    this.pendingRequests.set(callID, pending);

    const startAction: IStateAction = {
      type: ActionType.SessionToolCallStart,
      session: uri,
      turnId,
      toolCallId: callID,
      toolName,
      displayName: toolName,
    };
    this.events.action(startAction);

    const readyAction: IStateAction = {
      type: ActionType.SessionToolCallReady,
      session: uri,
      turnId,
      toolCallId: callID,
      invocationMessage: "",
      confirmationTitle: toolName,
      confirmed: ToolCallConfirmationReason.UserAction,
    };
    this.events.action(readyAction);
  }

  /**
   * Called when NDJSON stream shows a tool-result event.
   * If permission was already confirmed via SSE → emit toolCallConfirmed first.
   * Always emit toolCallComplete.
   */
  onToolResult(
    uri: URI,
    callID: string,
    result: { output?: string; error?: string },
  ): void {
    const pending = this.pendingRequests.get(callID);
    if (!pending) return;

    if (pending.state === "waiting-confirmation") {
      pending.pendingResult = result;
      return;
    }

    const toolResultContent =
      result.output !== undefined
        ? [{ type: ToolResultContentType.Text as const, text: result.output }]
        : undefined;

    if (pending.state === "done") {
      const confirmedAction: IStateAction = {
        type: ActionType.SessionToolCallConfirmed,
        session: uri,
        turnId: pending.turnId,
        toolCallId: callID,
        approved: true,
        confirmed: ToolCallConfirmationReason.UserAction,
      } as IStateAction;
      this.events.action(confirmedAction);
    }

    const completeAction: IStateAction = {
      type: ActionType.SessionToolCallComplete,
      session: uri,
      turnId: pending.turnId,
      toolCallId: callID,
      result: {
        success: result.error === undefined,
        pastTenseMessage:
          result.error !== undefined ? "Tool failed" : "Tool executed",
        content: toolResultContent,
      },
    };
    this.events.action(completeAction);
    this.pendingRequests.delete(callID);
  }

  /**
   * Called when the SSE stream receives a Permission.Replied event.
   * If tool result already arrived → emit confirmed + complete.
   * If still waiting → mark done and wait for tool result.
   */
  async onPermissionRepliedSSE(
    uri: URI,
    callID: string,
    requestID: string,
    reply: "once" | "always" | "reject",
  ): Promise<void> {
    const pending = this.pendingRequests.get(callID);
    if (!pending) return;

    if (reply === "reject") {
      pending.state = "done";

      const deniedAction: IStateAction = {
        type: ActionType.SessionToolCallConfirmed,
        session: uri,
        turnId: pending.turnId,
        toolCallId: callID,
        approved: false,
        reason: ToolCallCancellationReason.Denied,
      } as IStateAction;
      this.events.action(deniedAction);

      await this.events.replyPermission(requestID, reply);

      const completeAction: IStateAction = {
        type: ActionType.SessionToolCallComplete,
        session: uri,
        turnId: pending.turnId,
        toolCallId: callID,
        result: {
          success: false,
          pastTenseMessage: "Tool denied",
          content: [
            {
              type: ToolResultContentType.Text as const,
              text: "Permission denied by user",
            },
          ],
        },
      };
      this.events.action(completeAction);
      this.pendingRequests.delete(callID);
      return;
    }

    if (pending.state === "waiting-result") {
      pending.state = "waiting-confirmation";
      pending.permissionRequestID = requestID;

      const approvedAction: IStateAction = {
        type: ActionType.SessionToolCallConfirmed,
        session: uri,
        turnId: pending.turnId,
        toolCallId: callID,
        approved: true,
        confirmed: ToolCallConfirmationReason.UserAction,
      } as IStateAction;
      this.events.action(approvedAction);

      await this.events.replyPermission(requestID, reply);

      return;
    }

    if (pending.state === "waiting-confirmation" && pending.pendingResult) {
      pending.state = "done";
      const confirmedAction: IStateAction = {
        type: ActionType.SessionToolCallConfirmed,
        session: uri,
        turnId: pending.turnId,
        toolCallId: callID,
        approved: true,
        confirmed: ToolCallConfirmationReason.UserAction,
      } as IStateAction;
      this.events.action(confirmedAction);

      await this.events.replyPermission(requestID, reply);

      const toolResultContent =
        pending.pendingResult.output !== undefined
          ? [
              {
                type: ToolResultContentType.Text as const,
                text: pending.pendingResult.output,
              },
            ]
          : undefined;

      const completeAction: IStateAction = {
        type: ActionType.SessionToolCallComplete,
        session: uri,
        turnId: pending.turnId,
        toolCallId: callID,
        result: {
          success: pending.pendingResult.error === undefined,
          pastTenseMessage:
            pending.pendingResult.error !== undefined
              ? "Tool failed"
              : "Tool executed",
          content: toolResultContent,
        },
      };
      this.events.action(completeAction);
      this.pendingRequests.delete(callID);
    }
  }

  /**
   * When VSCode sends session/toolCallConfirmed from its own permission UI.
   * We reply to opencode's permission request and emit the confirmed action.
   */
  async onVSCodeConfirmed(
    uri: URI,
    turnId: string,
    callID: string,
    approved: boolean,
    reason: ToolCallConfirmationReason | ToolCallCancellationReason,
  ): Promise<void> {
    const pending = this.pendingRequests.get(callID);
    if (!pending) return;

    if (!pending.permissionRequestID) return;

    const confirmedAction: IStateAction = {
      type: ActionType.SessionToolCallConfirmed,
      session: uri,
      turnId,
      toolCallId: callID,
      approved,
      confirmed: approved
        ? (reason as ToolCallConfirmationReason)
        : ToolCallCancellationReason.Denied,
    } as IStateAction;
    this.events.action(confirmedAction);

    const reply = approved ? "once" : "reject";
    await this.events.replyPermission(pending.permissionRequestID, reply);
  }

  private onPermissionAsked(
    sessionID: string,
    props: Record<string, unknown>,
  ): void {
    const tool = props.tool as { callID: string } | undefined;
    if (!tool) return;
  }

  private onPermissionReplied(
    sessionID: string,
    props: Record<string, unknown>,
  ): void {
    const requestID = props.requestID as string;
    const reply = props.reply as "once" | "always" | "reject";
    if (!requestID || !reply) return;
  }
}
