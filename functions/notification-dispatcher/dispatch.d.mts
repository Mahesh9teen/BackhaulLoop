export interface DispatchStats {
  verifications_sent: number;
  verification_failures: number;
  notifications: number;
  sent: number;
  retry: number;
  gone: number;
}

export interface RpcClient {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;
}

export interface EmailMessage { to: string; subject: string; text: string; html: string }
export interface PushMessage { subscription: { endpoint: string; keys: { p256dh: string; auth: string } }; payload: string }

export interface WebhookMessage { url: string; secret: string; notification: { id: string; kind: string; created_at?: string; request_id?: string | null; payload?: Record<string, unknown> } }

export function runDispatch(options: {
  admin: RpcClient;
  sendEmail: (message: EmailMessage) => Promise<void>;
  sendPush: (message: PushMessage) => Promise<void>;
  sendWebhook?: (message: WebhookMessage) => Promise<void>;
  appUrl: string;
  log?: (line: string) => void;
  limit?: number;
}): Promise<DispatchStats>;
