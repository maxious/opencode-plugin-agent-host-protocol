export const PROTOCOL_VERSION = 1;
export const MIN_PROTOCOL_VERSION = 1;

export interface ProtocolCapabilities {
  readonly sessions: true;
  readonly tools: true;
  readonly permissions: true;
}

export function capabilitiesForVersion(version: number): ProtocolCapabilities {
  if (version < 1) {
    throw new Error(`Unsupported protocol version: ${version}`);
  }

  return {
    sessions: true,
    tools: true,
    permissions: true,
  };
}
