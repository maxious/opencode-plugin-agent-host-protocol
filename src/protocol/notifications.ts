import type { URI, ISessionSummary } from "./state.js";

export const enum AuthRequiredReason {
  Required = "required",
  Expired = "expired",
}

export const enum NotificationType {
  SessionAdded = "notify/sessionAdded",
  SessionRemoved = "notify/sessionRemoved",
  AuthRequired = "notify/authRequired",
}

export interface ISessionAddedNotification {
  type: NotificationType.SessionAdded;
  summary: ISessionSummary;
}

export interface ISessionRemovedNotification {
  type: NotificationType.SessionRemoved;
  session: URI;
}

export interface IAuthRequiredNotification {
  type: NotificationType.AuthRequired;
  resource: string;
  reason?: AuthRequiredReason;
}

export type IProtocolNotification =
  | ISessionAddedNotification
  | ISessionRemovedNotification
  | IAuthRequiredNotification;
