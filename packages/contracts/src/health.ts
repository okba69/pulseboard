export const HEALTH_LIVE_RESPONSE = { status: 'ok' } as const;
export const HEALTH_READY_RESPONSE = { status: 'ready' } as const;

export type HealthLiveResponse = typeof HEALTH_LIVE_RESPONSE;
export type HealthReadyResponse = typeof HEALTH_READY_RESPONSE;
export type HealthResponse = HealthLiveResponse | HealthReadyResponse;
