import type { Plugin, PluginInput } from "./opencode-plugin.js";
import { createServer } from "./index.js";

let server: ReturnType<typeof createServer> | undefined;

const plugin: Plugin = async (input: PluginInput) => {
  const host = process.env["OPENCODE_AHP_HOST"] ?? "localhost";
  const port = parseInt(process.env["OPENCODE_AHP_PORT"] ?? "4097", 10);
  const serverUrl = input.serverUrl;

  server = createServer(port, host, serverUrl);

  return {
    async unload() {
      server?.stop();
    },
  };
};

export default plugin;
