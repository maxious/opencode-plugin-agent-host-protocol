import type { Plugin } from "./opencode-plugin.js";
import { WsServer } from "./ws-server.js";

let server: WsServer | undefined;

export const AgentHostPlugin: Plugin = async (_input) => {
  const port = 4097;
  const host = "localhost";

  server = new WsServer(port, host);
  server.start();

  return {};
};

export { WsServer };
