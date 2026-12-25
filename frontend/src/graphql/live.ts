// The live subscriptions a signed-in page keeps open, over the WebSocket at /api/graphql.
//   workflowEvents         background work starting or ending; a cue to refresh quietly
//   workflowNotifications  the same work as a sentence to show (not sent to whoever caused it)
//   notificationCreated    something addressed to this person, such as a comment assigned to them
import { watch } from "../api";

export type WebNotification = {
  id: string;
  legalEntityId: string;
  eventType: string;
  name: string;
  displayKey: string;
  targetAction: string;
  assetLink: string;
  status: string;
  message: string;
  createdAt: number;
};
export type WorkflowEvent = { workflowId: string; definitionName: string; eventKind: "Started" | "Completed" | "Failed"; timestamp: number; businessOutcome: string };
export type WorkflowNotification = {
  workflowNotificationID: string;
  workflowID: string;
  definitionName: string;
  createdAt: number;
  message: string;
  kind: "Success" | "Warning";
  notificationType: string;
  targetAction: string;
};

/** Fired on `window` when the books changed somewhere else, for pages that keep their own lists. */
export const LIVE_CHANGE_EVENT = "kira-live-change";
const LEGAL_ENTITY = "kira-default";

/** Starts all three; the returned function stops them. */
export function watchLive(handlers: {
  onNotification: (n: WebNotification) => void;
  onWorkflowEvent: (e: WorkflowEvent) => void;
  onWorkflowNotification: (n: WorkflowNotification) => void;
}): () => void {
  const stops = [
    watch<{ notificationCreated: WebNotification }>(
      `subscription NotificationCreated { notificationCreated { id legalEntityId eventType name displayKey targetAction assetLink status message createdAt } }`,
      {},
      (d) => handlers.onNotification(d.notificationCreated)
    ),
    watch<{ workflowEvents: WorkflowEvent }>(
      `subscription WorkflowEvents($legalEntityId: String) { workflowEvents(legalEntityId: $legalEntityId) { workflowId definitionName eventKind timestamp businessOutcome } }`,
      { legalEntityId: LEGAL_ENTITY },
      (d) => handlers.onWorkflowEvent(d.workflowEvents)
    ),
    watch<{ workflowNotifications: WorkflowNotification }>(
      `subscription WorkflowNotifications($legalEntityID: String) { workflowNotifications(legalEntityID: $legalEntityID) { workflowNotificationID workflowID definitionName createdAt message kind notificationType targetAction } }`,
      { legalEntityID: LEGAL_ENTITY },
      (d) => handlers.onWorkflowNotification(d.workflowNotifications)
    ),
  ];
  return () => stops.forEach((stop) => stop());
}
