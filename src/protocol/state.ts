export type URI = string;

export type StringOrMarkdown = string | { markdown: string };

export const enum PolicyState {
  Enabled = "enabled",
  Disabled = "disabled",
  Unconfigured = "unconfigured",
}

export const enum SessionLifecycle {
  Creating = "creating",
  Ready = "ready",
  CreationFailed = "creationFailed",
}

export const enum SessionStatus {
  Idle = "idle",
  InProgress = "in-progress",
  Error = "error",
}

export const enum TurnState {
  Complete = "complete",
  Cancelled = "cancelled",
  Error = "error",
}

export const enum AttachmentType {
  File = "file",
  Directory = "directory",
  Selection = "selection",
}

export const enum ResponsePartKind {
  Markdown = "markdown",
  ContentRef = "contentRef",
  ToolCall = "toolCall",
  Reasoning = "reasoning",
}

export const enum ToolCallStatus {
  Streaming = "streaming",
  PendingConfirmation = "pending-confirmation",
  Running = "running",
  PendingResultConfirmation = "pending-result-confirmation",
  Completed = "completed",
  Cancelled = "cancelled",
}

export const enum ToolCallConfirmationReason {
  NotNeeded = "not-needed",
  UserAction = "user-action",
  Setting = "setting",
}

export const enum ToolCallCancellationReason {
  Denied = "denied",
  Skipped = "skipped",
  ResultDenied = "result-denied",
}

export const enum PendingMessageKind {
  Steering = "steering",
  Queued = "queued",
}

export const enum ToolResultContentType {
  Text = "text",
  Binary = "binary",
  FileEdit = "fileEdit",
}

export const enum CustomizationStatus {
  Loading = "loading",
  Loaded = "loaded",
  Degraded = "degraded",
  Error = "error",
}

export interface Icon {
  src: URI;
  contentType?: string;
  sizes?: string[];
  theme?: "light" | "dark";
}

export interface IProtectedResourceMetadata {
  resource: string;
  resource_name?: string;
  authorization_servers?: string[];
  jwks_uri?: string;
  scopes_supported?: string[];
  bearer_methods_supported?: string[];
  resource_signing_alg_values_supported?: string[];
  resource_encryption_alg_values_supported?: string[];
  resource_encryption_enc_values_supported?: string[];
  resource_documentation?: string;
  resource_policy_uri?: string;
  resource_tos_uri?: string;
  required?: boolean;
}

export interface IAgentInfo {
  provider: string;
  displayName: string;
  description: string;
  models: ISessionModelInfo[];
  protectedResources?: IProtectedResourceMetadata[];
  customizations?: ICustomizationRef[];
}

export interface ISessionModelInfo {
  id: string;
  provider: string;
  name: string;
  maxContextWindow?: number;
  supportsVision?: boolean;
  policyState?: PolicyState;
}

export interface IRootState {
  agents: IAgentInfo[];
  activeSessions?: number;
}

export interface IPendingMessage {
  id: string;
  userMessage: IUserMessage;
}

export interface ISessionSummary {
  resource: URI;
  provider: string;
  title: string;
  status: SessionStatus;
  createdAt: number;
  modifiedAt: number;
  model?: string;
  workingDirectory?: URI;
}

export interface IMessageAttachment {
  type: AttachmentType;
  path: string;
  displayName?: string;
}

export interface IUserMessage {
  text: string;
  attachments?: IMessageAttachment[];
}

export interface IUsageInfo {
  inputTokens?: number;
  outputTokens?: number;
  model?: string;
  cacheReadTokens?: number;
}

export interface IErrorInfo {
  errorType: string;
  message: string;
  stack?: string;
}

export interface ISessionActiveClient {
  clientId: string;
  displayName?: string;
  tools: IToolDefinition[];
  customizations?: ICustomizationRef[];
}

export interface ICustomizationRef {
  uri: URI;
  displayName: string;
  description?: string;
  icons?: Icon[];
  nonce?: string;
}

export interface ISessionCustomization {
  customization: ICustomizationRef;
  enabled: boolean;
  status?: CustomizationStatus;
  statusMessage?: string;
}

export interface ISessionState {
  summary: ISessionSummary;
  lifecycle: SessionLifecycle;
  creationError?: IErrorInfo;
  serverTools?: IToolDefinition[];
  activeClient?: ISessionActiveClient;
  workingDirectory?: URI;
  turns: ITurn[];
  activeTurn?: IActiveTurn;
  steeringMessage?: IPendingMessage;
  queuedMessages?: IPendingMessage[];
  customizations?: ISessionCustomization[];
}

export interface ITurn {
  id: string;
  userMessage: IUserMessage;
  responseParts: IResponsePart[];
  usage: IUsageInfo | undefined;
  state: TurnState;
  error?: IErrorInfo;
}

export interface IActiveTurn {
  id: string;
  userMessage: IUserMessage;
  responseParts: IResponsePart[];
  usage: IUsageInfo | undefined;
}

export interface IMarkdownResponsePart {
  kind: ResponsePartKind.Markdown;
  id: string;
  content: string;
}

export interface IContentRef {
  kind: ResponsePartKind.ContentRef;
  uri: string;
  sizeHint?: number;
  contentType?: string;
}

export interface IReasoningResponsePart {
  kind: ResponsePartKind.Reasoning;
  id: string;
  content: string;
}

export interface IToolCallResponsePart {
  kind: ResponsePartKind.ToolCall;
  toolCall: IToolCallState;
}

export type IResponsePart =
  | IMarkdownResponsePart
  | IContentRef
  | IToolCallResponsePart
  | IReasoningResponsePart;

export interface IToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface IToolDefinition {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: {
    type: "object";
    properties?: Record<string, object>;
    required?: string[];
  };
  outputSchema?: {
    type: "object";
    properties?: Record<string, object>;
    required?: string[];
  };
  annotations?: IToolAnnotations;
  _meta?: Record<string, unknown>;
}

export interface IToolResultTextContent {
  type: ToolResultContentType.Text;
  text: string;
}

export interface IToolResultBinaryContent {
  type: ToolResultContentType.Binary;
  data: string;
  contentType: string;
}

export interface IToolResultFileEditContent {
  type: ToolResultContentType.FileEdit;
  beforeURI: URI;
  afterURI: URI;
  diff?: {
    added?: number;
    removed?: number;
  };
}

export type IToolResultContent =
  | IToolResultTextContent
  | IToolResultBinaryContent
  | IToolResultFileEditContent
  | IContentRef;

export interface IToolCallResult {
  success: boolean;
  pastTenseMessage: StringOrMarkdown;
  content?: IToolResultContent[];
  structuredContent?: Record<string, unknown>;
  error?: { message: string; code?: string };
}

interface IToolCallBase {
  toolCallId: string;
  toolName: string;
  displayName: string;
  toolClientId?: string;
  _meta?: Record<string, unknown>;
}

interface IToolCallParameterFields {
  invocationMessage: StringOrMarkdown;
  toolInput?: string;
}

export interface IToolCallStreamingState extends IToolCallBase {
  status: ToolCallStatus.Streaming;
  partialInput?: string;
  invocationMessage?: StringOrMarkdown;
}

export interface IToolCallPendingConfirmationState
  extends IToolCallBase, IToolCallParameterFields {
  status: ToolCallStatus.PendingConfirmation;
  confirmationTitle?: StringOrMarkdown;
}

export interface IToolCallRunningState
  extends IToolCallBase, IToolCallParameterFields {
  status: ToolCallStatus.Running;
  confirmed: ToolCallConfirmationReason;
}

export interface IToolCallPendingResultConfirmationState
  extends IToolCallBase, IToolCallParameterFields, IToolCallResult {
  status: ToolCallStatus.PendingResultConfirmation;
  confirmed: ToolCallConfirmationReason;
}

export interface IToolCallCompletedState
  extends IToolCallBase, IToolCallParameterFields, IToolCallResult {
  status: ToolCallStatus.Completed;
  confirmed: ToolCallConfirmationReason;
}

export interface IToolCallCancelledState
  extends IToolCallBase, IToolCallParameterFields {
  status: ToolCallStatus.Cancelled;
  reason: ToolCallCancellationReason;
  reasonMessage?: StringOrMarkdown;
  userSuggestion?: IUserMessage;
}

export type IToolCallState =
  | IToolCallStreamingState
  | IToolCallPendingConfirmationState
  | IToolCallRunningState
  | IToolCallPendingResultConfirmationState
  | IToolCallCompletedState
  | IToolCallCancelledState;

export interface ISnapshot {
  resource: URI;
  state: IRootState | ISessionState;
  fromSeq: number;
}
