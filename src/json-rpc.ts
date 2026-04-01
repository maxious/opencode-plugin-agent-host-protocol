import type { ICommandMap } from "./protocol/commands.js";
import type {
  IJsonRpcErrorResponse,
  IProtocolMessage,
  IAhpRequest,
} from "./protocol/messages.js";
import { isJsonRpcRequest } from "./protocol/messages.js";
import { JSON_RPC_PARSE_ERROR } from "./protocol/errors.js";

const JSONRPC = "2.0" as const;

const COMMANDS: ReadonlySet<string> = new Set<keyof ICommandMap>([
  "initialize",
  "reconnect",
  "subscribe",
  "createSession",
  "disposeSession",
  "listSessions",
  "fetchContent",
  "writeFile",
  "browseDirectory",
  "fetchTurns",
  "authenticate",
]);

type Parsed = { ok: true; value: unknown } | { ok: false };

function safeParse(raw: string): Parsed {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false };
  }
  return { ok: true, value };
}

function parseError(): IJsonRpcErrorResponse {
  return {
    jsonrpc: JSONRPC,
    id: null as unknown as number,
    error: { code: JSON_RPC_PARSE_ERROR, message: "Parse error" },
  };
}

function invalidRequest(id: number | null): IJsonRpcErrorResponse {
  return {
    jsonrpc: JSONRPC,
    id: (id ?? null) as unknown as number,
    error: { code: -32600 as const, message: "Invalid request" },
  };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

export function parse(
  raw: string | ArrayBuffer,
): IProtocolMessage | IJsonRpcErrorResponse {
  const str = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  const result = safeParse(str);
  if (!result.ok) return parseError();

  const msg = result.value;
  if (!isObject(msg)) return parseError();
  if (msg["jsonrpc"] !== JSONRPC) return invalidRequest(null);

  const id = msg["id"];
  const method = msg["method"];
  const hasId = typeof id === "number";
  const hasMethod = typeof method === "string";

  if (hasId && hasMethod)
    return {
      jsonrpc: JSONRPC,
      id: id as number,
      method: method as string,
      params: msg["params"],
    } as IProtocolMessage;

  if (hasMethod && !hasId)
    return {
      jsonrpc: JSONRPC,
      method: method as string,
      params: msg["params"],
    } as IProtocolMessage;

  if (hasId && "result" in msg)
    return {
      jsonrpc: JSONRPC,
      id: id as number,
      result: msg["result"],
    } as IProtocolMessage;

  if (hasId && "error" in msg && isObject(msg["error"]))
    return {
      jsonrpc: JSONRPC,
      id: id as number,
      error: msg["error"],
    } as IProtocolMessage;

  return invalidRequest(hasId ? (id as number) : null);
}

export function serializeResponse(id: number, result: unknown): string {
  return JSON.stringify({ jsonrpc: JSONRPC, id, result });
}

export function serializeError(
  id: number,
  code: number,
  message: string,
  data?: unknown,
): string {
  const err: { code: number; message: string; data?: unknown } = {
    code,
    message,
  };
  if (data !== undefined) err.data = data;
  return JSON.stringify({ jsonrpc: JSONRPC, id, error: err });
}

export function serializeNotification(method: string, params: unknown): string {
  return JSON.stringify({ jsonrpc: JSONRPC, method, params });
}

export function validateRequest(msg: IProtocolMessage): IAhpRequest | null {
  if (!isJsonRpcRequest(msg)) return null;
  if (!COMMANDS.has(msg.method)) return null;
  return msg as IAhpRequest;
}
