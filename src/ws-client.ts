import type {
  URI,
  IRootState,
  ISessionState,
  ISnapshot,
} from "./protocol/state.js";
import type {
  IStateAction,
  IActionEnvelope,
  ISessionAction,
  IRootAction,
} from "./protocol/actions.js";
import { isRootAction, isSessionAction } from "./protocol/actions.js";
import { rootReducer, sessionReducer } from "./protocol/reducers.js";
import type { IAhpServerNotification } from "./protocol/messages.js";

const ROOT: URI = "agenthost:/root";
const REPLAY_CAP = 100;

interface PendingAction {
  clientSeq: number;
  action: IStateAction;
}

function sessionUri(action: ISessionAction): URI {
  return (action as { session: URI }).session;
}

function cloneMap<K, V>(map: Map<K, V>): Map<K, V> {
  return new Map(map);
}

export class WsClientState {
  clientId: string;
  confirmedRoot: IRootState;
  confirmedSessions: Map<URI, ISessionState>;
  optimisticRoot: IRootState;
  optimisticSessions: Map<URI, ISessionState>;
  pendingActions: PendingAction[];
  serverSeq: number;
  clientSeq: number;
  subscriptions: Set<URI>;
  actionReplay: IActionEnvelope[];

  constructor(id: string, root: IRootState) {
    this.clientId = id;
    this.confirmedRoot = root;
    this.confirmedSessions = new Map();
    this.optimisticRoot = root;
    this.optimisticSessions = new Map();
    this.pendingActions = [];
    this.serverSeq = 0;
    this.clientSeq = 0;
    this.subscriptions = new Set();
    this.actionReplay = [];
  }

  applyAction(action: IStateAction): void {
    this.clientSeq++;
    this.pendingActions.push({ clientSeq: this.clientSeq, action });

    if (isRootAction(action)) {
      this.optimisticRoot = rootReducer(this.optimisticRoot, action);
      return;
    }

    if (isSessionAction(action)) {
      const uri = sessionUri(action);
      const state = this.optimisticSessions.get(uri);
      if (state) {
        this.optimisticSessions.set(uri, sessionReducer(state, action));
      }
    }
  }

  receiveEnvelope(envelope: IActionEnvelope): void {
    const ours =
      envelope.origin !== undefined &&
      envelope.origin.clientId === this.clientId;

    if (ours) {
      this.pendingActions = this.pendingActions.filter(
        (p) => p.clientSeq !== envelope.origin!.clientSeq,
      );
      this.applyConfirmed(envelope.action);
      this.rebuildOptimistic();
    } else {
      this.applyConfirmed(envelope.action);
      this.applyOptimistic(envelope.action);
    }

    this.serverSeq = envelope.serverSeq;
    this.actionReplay.push(envelope);
    if (this.actionReplay.length > REPLAY_CAP) {
      this.actionReplay = this.actionReplay.slice(-REPLAY_CAP);
    }
  }

  receiveNotification(_notification: IAhpServerNotification): void {
    // Notifications are ephemeral broadcasts (sessionAdded, sessionRemoved, authRequired).
    // They do not mutate state and are not routed through reducers.
  }

  handleSnapshot(snapshot: ISnapshot): void {
    const uri = snapshot.resource;

    if (uri === ROOT) {
      this.confirmedRoot = snapshot.state as IRootState;
      this.optimisticRoot = snapshot.state as IRootState;
    } else {
      this.confirmedSessions.set(uri, snapshot.state as ISessionState);
      this.optimisticSessions.set(uri, snapshot.state as ISessionState);
    }

    this.pendingActions = this.pendingActions.filter((p) => {
      if (isSessionAction(p.action)) {
        return sessionUri(p.action) !== uri;
      }
      if (isRootAction(p.action)) {
        return uri !== ROOT;
      }
      return true;
    });

    this.serverSeq = snapshot.fromSeq;
    this.rebuildOptimistic();
  }

  getState(resource: URI): IRootState | ISessionState | undefined {
    if (resource === ROOT) return this.confirmedRoot;
    return this.confirmedSessions.get(resource);
  }

  getOptimisticState(resource: URI): IRootState | ISessionState | undefined {
    if (resource === ROOT) return this.optimisticRoot;
    return this.optimisticSessions.get(resource);
  }

  addSubscription(resource: URI): void {
    this.subscriptions.add(resource);
  }

  removeSubscription(resource: URI): void {
    this.subscriptions.delete(resource);
  }

  isSubscribed(resource: URI): boolean {
    return this.subscriptions.has(resource);
  }

  takePendingAction(seq: number): PendingAction | undefined {
    const idx = this.pendingActions.findIndex((p) => p.clientSeq === seq);
    if (idx < 0) return undefined;
    return this.pendingActions.splice(idx, 1)[0];
  }

  prunePendingActions(throughSeq: number): void {
    this.pendingActions = this.pendingActions.filter(
      (p) => p.clientSeq > throughSeq,
    );
  }

  private applyConfirmed(action: IStateAction): void {
    if (isRootAction(action)) {
      this.confirmedRoot = rootReducer(this.confirmedRoot, action);
      return;
    }
    if (isSessionAction(action)) {
      const uri = sessionUri(action);
      const state = this.confirmedSessions.get(uri);
      if (state) {
        this.confirmedSessions.set(uri, sessionReducer(state, action));
      }
    }
  }

  private applyOptimistic(action: IStateAction): void {
    if (isRootAction(action)) {
      this.optimisticRoot = rootReducer(this.optimisticRoot, action);
      return;
    }
    if (isSessionAction(action)) {
      const uri = sessionUri(action);
      const state = this.optimisticSessions.get(uri);
      if (state) {
        this.optimisticSessions.set(uri, sessionReducer(state, action));
      }
    }
  }

  private rebuildOptimistic(): void {
    this.optimisticRoot = this.confirmedRoot;
    this.optimisticSessions = cloneMap(this.confirmedSessions);

    for (const pending of this.pendingActions) {
      if (isRootAction(pending.action)) {
        this.optimisticRoot = rootReducer(
          this.optimisticRoot,
          pending.action as IRootAction,
        );
      } else if (isSessionAction(pending.action)) {
        const uri = sessionUri(pending.action as ISessionAction);
        const state = this.optimisticSessions.get(uri);
        if (state) {
          this.optimisticSessions.set(
            uri,
            sessionReducer(state, pending.action as ISessionAction),
          );
        }
      }
    }
  }
}
