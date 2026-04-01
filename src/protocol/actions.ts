import type {
  URI,
  StringOrMarkdown,
  IAgentInfo,
  IErrorInfo,
  IUserMessage,
  IResponsePart,
  IToolCallResult,
  IToolDefinition,
  ISessionActiveClient,
  IUsageInfo,
  ISessionCustomization,
} from "./state.js";

export const enum ActionType {
  RootAgentsChanged = "root/agentsChanged",
  RootActiveSessionsChanged = "root/activeSessionsChanged",
  SessionReady = "session/ready",
  SessionCreationFailed = "session/creationFailed",
  SessionTurnStarted = "session/turnStarted",
  SessionDelta = "session/delta",
  SessionResponsePart = "session/responsePart",
  SessionToolCallStart = "session/toolCallStart",
  SessionToolCallDelta = "session/toolCallDelta",
  SessionToolCallReady = "session/toolCallReady",
  SessionToolCallConfirmed = "session/toolCallConfirmed",
  SessionToolCallComplete = "session/toolCallComplete",
  SessionToolCallResultConfirmed = "session/toolCallResultConfirmed",
  SessionTurnComplete = "session/turnComplete",
  SessionTurnCancelled = "session/turnCancelled",
  SessionError = "session/error",
  SessionTitleChanged = "session/titleChanged",
  SessionUsage = "session/usage",
  SessionReasoning = "session/reasoning",
  SessionModelChanged = "session/modelChanged",
  SessionServerToolsChanged = "session/serverToolsChanged",
  SessionActiveClientChanged = "session/activeClientChanged",
  SessionActiveClientToolsChanged = "session/activeClientToolsChanged",
  SessionPendingMessageSet = "session/pendingMessageSet",
  SessionPendingMessageRemoved = "session/pendingMessageRemoved",
  SessionQueuedMessagesReordered = "session/queuedMessagesReordered",
  SessionCustomizationsChanged = "session/customizationsChanged",
  SessionCustomizationToggled = "session/customizationToggled",
}

export interface IActionOrigin {
  clientId: string;
  clientSeq: number;
}

export interface IActionEnvelope {
  readonly action: IStateAction;
  readonly serverSeq: number;
  readonly origin: IActionOrigin | undefined;
  readonly rejectionReason?: string;
}

interface IToolCallActionBase {
  session: URI;
  turnId: string;
  toolCallId: string;
  _meta?: Record<string, unknown>;
}

export interface IRootAgentsChangedAction {
  type: ActionType.RootAgentsChanged;
  agents: IAgentInfo[];
}

export interface IRootActiveSessionsChangedAction {
  type: ActionType.RootActiveSessionsChanged;
  activeSessions: number;
}

export interface ISessionReadyAction {
  type: ActionType.SessionReady;
  session: URI;
}

export interface ISessionCreationFailedAction {
  type: ActionType.SessionCreationFailed;
  session: URI;
  error: IErrorInfo;
}

export interface ISessionTurnStartedAction {
  type: ActionType.SessionTurnStarted;
  session: URI;
  turnId: string;
  userMessage: IUserMessage;
  queuedMessageId?: string;
}

export interface ISessionDeltaAction {
  type: ActionType.SessionDelta;
  session: URI;
  turnId: string;
  partId: string;
  content: string;
}

export interface ISessionResponsePartAction {
  type: ActionType.SessionResponsePart;
  session: URI;
  turnId: string;
  part: IResponsePart;
}

export interface ISessionToolCallStartAction extends IToolCallActionBase {
  type: ActionType.SessionToolCallStart;
  toolName: string;
  displayName: string;
  toolClientId?: string;
}

export interface ISessionToolCallDeltaAction extends IToolCallActionBase {
  type: ActionType.SessionToolCallDelta;
  content: string;
  invocationMessage?: StringOrMarkdown;
}

export interface ISessionToolCallReadyAction extends IToolCallActionBase {
  type: ActionType.SessionToolCallReady;
  invocationMessage: StringOrMarkdown;
  toolInput?: string;
  confirmationTitle?: StringOrMarkdown;
  confirmed?: import("./state.js").ToolCallConfirmationReason;
}

export interface ISessionToolCallApprovedAction extends IToolCallActionBase {
  type: ActionType.SessionToolCallConfirmed;
  approved: true;
  confirmed: import("./state.js").ToolCallConfirmationReason;
}

export interface ISessionToolCallDeniedAction extends IToolCallActionBase {
  type: ActionType.SessionToolCallConfirmed;
  approved: false;
  reason:
    | import("./state.js").ToolCallCancellationReason.Denied
    | import("./state.js").ToolCallCancellationReason.Skipped;
  userSuggestion?: IUserMessage;
  reasonMessage?: StringOrMarkdown;
}

export type ISessionToolCallConfirmedAction =
  | ISessionToolCallApprovedAction
  | ISessionToolCallDeniedAction;

export interface ISessionToolCallCompleteAction extends IToolCallActionBase {
  type: ActionType.SessionToolCallComplete;
  result: IToolCallResult;
  requiresResultConfirmation?: boolean;
}

export interface ISessionToolCallResultConfirmedAction extends IToolCallActionBase {
  type: ActionType.SessionToolCallResultConfirmed;
  approved: boolean;
}

export interface ISessionTurnCompleteAction {
  type: ActionType.SessionTurnComplete;
  session: URI;
  turnId: string;
}

export interface ISessionTurnCancelledAction {
  type: ActionType.SessionTurnCancelled;
  session: URI;
  turnId: string;
}

export interface ISessionErrorAction {
  type: ActionType.SessionError;
  session: URI;
  turnId: string;
  error: IErrorInfo;
}

export interface ISessionTitleChangedAction {
  type: ActionType.SessionTitleChanged;
  session: URI;
  title: string;
}

export interface ISessionUsageAction {
  type: ActionType.SessionUsage;
  session: URI;
  turnId: string;
  usage: IUsageInfo;
}

export interface ISessionReasoningAction {
  type: ActionType.SessionReasoning;
  session: URI;
  turnId: string;
  partId: string;
  content: string;
}

export interface ISessionModelChangedAction {
  type: ActionType.SessionModelChanged;
  session: URI;
  model: string;
}

export interface ISessionServerToolsChangedAction {
  type: ActionType.SessionServerToolsChanged;
  session: URI;
  tools: IToolDefinition[];
}

export interface ISessionActiveClientChangedAction {
  type: ActionType.SessionActiveClientChanged;
  session: URI;
  activeClient: ISessionActiveClient | null;
}

export interface ISessionActiveClientToolsChangedAction {
  type: ActionType.SessionActiveClientToolsChanged;
  session: URI;
  tools: IToolDefinition[];
}

export interface ISessionCustomizationsChangedAction {
  type: ActionType.SessionCustomizationsChanged;
  session: URI;
  customizations: ISessionCustomization[];
}

export interface ISessionCustomizationToggledAction {
  type: ActionType.SessionCustomizationToggled;
  session: URI;
  uri: URI;
  enabled: boolean;
}

export interface ISessionPendingMessageSetAction {
  type: ActionType.SessionPendingMessageSet;
  session: URI;
  kind: import("./state.js").PendingMessageKind;
  id: string;
  userMessage: IUserMessage;
}

export interface ISessionPendingMessageRemovedAction {
  type: ActionType.SessionPendingMessageRemoved;
  session: URI;
  kind: import("./state.js").PendingMessageKind;
  id: string;
}

export interface ISessionQueuedMessagesReorderedAction {
  type: ActionType.SessionQueuedMessagesReordered;
  session: URI;
  order: string[];
}

export type IStateAction =
  | IRootAgentsChangedAction
  | IRootActiveSessionsChangedAction
  | ISessionReadyAction
  | ISessionCreationFailedAction
  | ISessionTurnStartedAction
  | ISessionDeltaAction
  | ISessionResponsePartAction
  | ISessionToolCallStartAction
  | ISessionToolCallDeltaAction
  | ISessionToolCallReadyAction
  | ISessionToolCallConfirmedAction
  | ISessionToolCallCompleteAction
  | ISessionToolCallResultConfirmedAction
  | ISessionTurnCompleteAction
  | ISessionTurnCancelledAction
  | ISessionErrorAction
  | ISessionTitleChangedAction
  | ISessionUsageAction
  | ISessionReasoningAction
  | ISessionModelChangedAction
  | ISessionServerToolsChangedAction
  | ISessionActiveClientChangedAction
  | ISessionActiveClientToolsChangedAction
  | ISessionPendingMessageSetAction
  | ISessionPendingMessageRemovedAction
  | ISessionQueuedMessagesReorderedAction
  | ISessionCustomizationsChangedAction
  | ISessionCustomizationToggledAction;

export type IRootAction =
  | IRootAgentsChangedAction
  | IRootActiveSessionsChangedAction;

export type ISessionAction =
  | ISessionReadyAction
  | ISessionCreationFailedAction
  | ISessionTurnStartedAction
  | ISessionDeltaAction
  | ISessionResponsePartAction
  | ISessionToolCallStartAction
  | ISessionToolCallDeltaAction
  | ISessionToolCallReadyAction
  | ISessionToolCallConfirmedAction
  | ISessionToolCallCompleteAction
  | ISessionToolCallResultConfirmedAction
  | ISessionTurnCompleteAction
  | ISessionTurnCancelledAction
  | ISessionErrorAction
  | ISessionTitleChangedAction
  | ISessionUsageAction
  | ISessionReasoningAction
  | ISessionModelChangedAction
  | ISessionServerToolsChangedAction
  | ISessionActiveClientChangedAction
  | ISessionActiveClientToolsChangedAction
  | ISessionPendingMessageSetAction
  | ISessionPendingMessageRemovedAction
  | ISessionQueuedMessagesReorderedAction
  | ISessionCustomizationsChangedAction
  | ISessionCustomizationToggledAction;

export const CLIENT_DISPATCHABLE: Record<string, boolean> = {
  [ActionType.SessionTurnStarted]: true,
  [ActionType.SessionToolCallConfirmed]: true,
  [ActionType.SessionToolCallComplete]: true,
  [ActionType.SessionToolCallResultConfirmed]: true,
  [ActionType.SessionTurnCancelled]: true,
  [ActionType.SessionTitleChanged]: true,
  [ActionType.SessionModelChanged]: true,
  [ActionType.SessionActiveClientChanged]: true,
  [ActionType.SessionActiveClientToolsChanged]: true,
  [ActionType.SessionPendingMessageSet]: true,
  [ActionType.SessionPendingMessageRemoved]: true,
  [ActionType.SessionQueuedMessagesReordered]: true,
  [ActionType.SessionCustomizationToggled]: true,
};

export type IClientSessionAction = Extract<
  ISessionAction,
  {
    type: (typeof CLIENT_DISPATCHABLE)[keyof typeof CLIENT_DISPATCHABLE] extends true
      ? keyof typeof CLIENT_DISPATCHABLE
      : never;
  }
>;

export type IServerSessionAction = Exclude<
  ISessionAction,
  IClientSessionAction
>;

export function isClientDispatchable(
  action: ISessionAction,
): action is IClientSessionAction {
  return CLIENT_DISPATCHABLE[action.type] === true;
}

export function isRootAction(action: IStateAction): action is IRootAction {
  return action.type.startsWith("root/");
}

export function isSessionAction(
  action: IStateAction,
): action is ISessionAction {
  return action.type.startsWith("session/");
}
