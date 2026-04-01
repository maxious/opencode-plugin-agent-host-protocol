/**
 * opencode-agent-host-protocol
 *
 * VSCode Agent Host Protocol (AHP) plugin for opencode.
 * See README.md for full specification.
 */

export * from "./protocol/state.js";
export * from "./protocol/actions.js";
export * from "./protocol/commands.js";
export * from "./protocol/notifications.js";
export * from "./protocol/messages.js";
export * from "./protocol/errors.js";
export * from "./protocol/reducers.js";
export * from "./protocol/capabilities.js";
export { WsClientState } from "./ws-client.js";
export { WsServer } from "./ws-server.js";

import { WsServer } from "./ws-server.js";

export function createServer(
  port?: number,
  host?: string,
  serverUrl?: URL,
): WsServer {
  const server = new WsServer(port, host, serverUrl);
  server.start();
  return server;
}
