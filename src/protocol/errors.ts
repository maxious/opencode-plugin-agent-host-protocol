export const enum AhpErrorCodes {
  SessionNotFound = -32001,
  ProviderNotFound = -32002,
  SessionAlreadyExists = -32003,
  TurnInProgress = -32004,
  UnsupportedProtocolVersion = -32005,
  ContentNotFound = -32006,
  AuthRequired = -32007,
}

export const enum JsonRpcErrorCodes {
  ParseError = -32700,
  InvalidRequest = -32600,
  MethodNotFound = -32601,
  InvalidParams = -32602,
  InternalError = -32603,
}

export const JSON_RPC_PARSE_ERROR = JsonRpcErrorCodes.ParseError;
export const JSON_RPC_INTERNAL_ERROR = JsonRpcErrorCodes.InternalError;
export const AHP_SESSION_NOT_FOUND = AhpErrorCodes.SessionNotFound;
export const AHP_PROVIDER_NOT_FOUND = AhpErrorCodes.ProviderNotFound;
export const AHP_SESSION_ALREADY_EXISTS = AhpErrorCodes.SessionAlreadyExists;
export const AHP_TURN_IN_PROGRESS = AhpErrorCodes.TurnInProgress;
export const AHP_UNSUPPORTED_PROTOCOL_VERSION =
  AhpErrorCodes.UnsupportedProtocolVersion;
export const AHP_CONTENT_NOT_FOUND = AhpErrorCodes.ContentNotFound;
export const AHP_AUTH_REQUIRED = AhpErrorCodes.AuthRequired;
