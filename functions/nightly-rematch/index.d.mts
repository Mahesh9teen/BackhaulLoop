export interface NightlyResult {
  recurring: { schedules: number; created: number } | null;
  rematch: { legs_closed: number; requests_considered: number; loops_proposed: number; sender_saves_usd: number } | null;
  rollups: { business_months: number; network_months: number } | null;
}

export interface RpcClient {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;
}

export function runNightlyJob(admin: RpcClient, log?: (line: string) => void): Promise<NightlyResult>;
export function handler(): Promise<NightlyResult>;
