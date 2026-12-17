export interface NotificationMessage { id?: string; kind: string; payload?: Record<string, unknown> }
export function describeNotification(notification: NotificationMessage): { title: string; body: string };
export function notificationEmail(notification: NotificationMessage, appUrl: string): { subject: string; text: string; html: string };
export function verificationEmail(token: string, appUrl: string): { subject: string; text: string; html: string };
export function pushPayload(notification: NotificationMessage): string;
