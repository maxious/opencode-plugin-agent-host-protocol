import type { URI, ISnapshot, ISessionSummary, ITurn } from "./state.js";
import type { IActionEnvelope } from "./actions.js";

export const enum ReconnectResultType {
  Replay = "replay",
  Snapshot = "snapshot",
}

export const enum ContentEncoding {
  Base64 = "base64",
  Utf8 = "utf-8",
}

export interface IInitializeParams {
  protocolVersion: number;
  clientId: string;
  initialSubscriptions?: URI[];
}

export interface IInitializeResult {
  protocolVersion: number;
  serverSeq: number;
  snapshots: ISnapshot[];
  defaultDirectory?: URI;
}

export interface IReconnectParams {
  clientId: string;
  lastSeenServerSeq: number;
  subscriptions: URI[];
}

export interface IReconnectReplayResult {
  type: ReconnectResultType.Replay;
  actions: IActionEnvelope[];
}

export interface IReconnectSnapshotResult {
  type: ReconnectResultType.Snapshot;
  snapshots: ISnapshot[];
}

export type IReconnectResult =
  | IReconnectReplayResult
  | IReconnectSnapshotResult;

export interface ISubscribeParams {
  resource: URI;
}

export interface ISubscribeResult {
  snapshot: ISnapshot;
}

export interface ICreateSessionParams {
  session: URI;
  provider?: string;
  model?: string;
  workingDirectory?: URI;
}

export interface IDisposeSessionParams {
  session: URI;
}

export interface IListSessionsParams {
  filter?: object;
}

export interface IListSessionsResult {
  items: ISessionSummary[];
}

export interface IFetchContentParams {
  uri: string;
  encoding?: ContentEncoding;
}

export interface IFetchContentResult {
  data: string;
  encoding: ContentEncoding;
  contentType?: string;
}

export interface IWriteFileParams {
  uri: URI;
  data: string;
  encoding: ContentEncoding;
  contentType?: string;
  createOnly?: boolean;
}

export interface IWriteFileResult {}

export interface IBrowseDirectoryParams {
  uri: URI;
}

export interface IDirectoryEntry {
  name: string;
  type: "file" | "directory";
}

export interface IBrowseDirectoryResult {
  entries: IDirectoryEntry[];
}

export interface IFetchTurnsParams {
  session: URI;
  before?: string;
  limit?: number;
}

export interface IFetchTurnsResult {
  turns: ITurn[];
  hasMore: boolean;
}

export interface IUnsubscribeParams {
  resource: URI;
}

export interface IDispatchActionParams {
  clientSeq: number;
  action: import("./actions.js").IStateAction;
}

export interface IAuthenticateParams {
  resource: string;
  token: string;
}

export interface IAuthenticateResult {}

export interface ICommandMap {
  initialize: { params: IInitializeParams; result: IInitializeResult };
  reconnect: { params: IReconnectParams; result: IReconnectResult };
  subscribe: { params: ISubscribeParams; result: ISubscribeResult };
  createSession: { params: ICreateSessionParams; result: null };
  disposeSession: { params: IDisposeSessionParams; result: null };
  listSessions: { params: IListSessionsParams; result: IListSessionsResult };
  fetchContent: { params: IFetchContentParams; result: IFetchContentResult };
  writeFile: { params: IWriteFileParams; result: IWriteFileResult };
  browseDirectory: {
    params: IBrowseDirectoryParams;
    result: IBrowseDirectoryResult;
  };
  fetchTurns: { params: IFetchTurnsParams; result: IFetchTurnsResult };
  authenticate: { params: IAuthenticateParams; result: IAuthenticateResult };
}
