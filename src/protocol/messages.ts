import type { ICommandMap } from "./commands.js";
import type { IActionEnvelope } from "./actions.js";
import type { IProtocolNotification } from "./notifications.js";

export interface IJsonRpcRequest {
  readonly jsonrpc: "2.0";
  readonly id: number;
  readonly method: string;
  readonly params?: unknown;
}

export interface IJsonRpcSuccessResponse {
  readonly jsonrpc: "2.0";
  readonly id: number;
  readonly result: unknown;
}

export interface IJsonRpcErrorResponse {
  readonly jsonrpc: "2.0";
  readonly id: number;
  readonly error: {
    readonly code: number;
    readonly message: string;
    readonly data?: unknown;
  };
}

export type IJsonRpcResponse = IJsonRpcSuccessResponse | IJsonRpcErrorResponse;

export interface IJsonRpcNotification {
  readonly jsonrpc: "2.0";
  readonly method: string;
  readonly params?: unknown;
}

export interface INotificationMethodParams {
  notification: IProtocolNotification;
}

export interface IClientNotificationMap {
  unsubscribe: { params: { resource: string } };
  dispatchAction: { params: { clientSeq: number; action: unknown } };
}

export interface IServerNotificationMap {
  action: { params: { envelope: IActionEnvelope } };
  notification: { params: INotificationMethodParams };
}

export type INotificationMap = IClientNotificationMap & IServerNotificationMap;

export type IAhpRequest<M extends keyof ICommandMap = keyof ICommandMap> =
  M extends unknown
    ? {
        readonly jsonrpc: "2.0";
        readonly id: number;
        readonly method: M;
        readonly params: ICommandMap[M]["params"];
      }
    : never;

export type IAhpSuccessResponse<
  M extends keyof ICommandMap = keyof ICommandMap,
> = M extends unknown
  ? {
      readonly jsonrpc: "2.0";
      readonly id: number;
      readonly result: ICommandMap[M]["result"];
    }
  : never;

export type IAhpResponse<M extends keyof ICommandMap = keyof ICommandMap> =
  | IAhpSuccessResponse<M>
  | IJsonRpcErrorResponse;

export type IAhpNotification<
  M extends keyof INotificationMap = keyof INotificationMap,
> = M extends unknown
  ? {
      readonly jsonrpc: "2.0";
      readonly method: M;
      readonly params: INotificationMap[M]["params"];
    }
  : never;

export type IAhpClientNotification<
  M extends keyof IClientNotificationMap = keyof IClientNotificationMap,
> = M extends unknown
  ? {
      readonly jsonrpc: "2.0";
      readonly method: M;
      readonly params: IClientNotificationMap[M]["params"];
    }
  : never;

export type IAhpServerNotification<
  M extends keyof IServerNotificationMap = keyof IServerNotificationMap,
> = M extends unknown
  ? {
      readonly jsonrpc: "2.0";
      readonly method: M;
      readonly params: IServerNotificationMap[M]["params"];
    }
  : never;

export type IProtocolMessage =
  | IAhpRequest
  | IAhpSuccessResponse
  | IJsonRpcErrorResponse
  | IAhpNotification;

export function isJsonRpcRequest(msg: IProtocolMessage): msg is IAhpRequest {
  return "method" in msg && "id" in msg;
}

export function isJsonRpcNotification(
  msg: IProtocolMessage,
): msg is IAhpNotification {
  return "method" in msg && !("id" in msg);
}

export function isJsonRpcResponse(
  msg: IProtocolMessage,
): msg is IAhpSuccessResponse | IJsonRpcErrorResponse {
  return "id" in msg && !("method" in msg);
}
