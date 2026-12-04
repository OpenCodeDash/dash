import { authHeaders, getStoredToken } from "../auth.ts";
import { BACKDASH_URL } from "../server.ts";

export interface WatchState {
	available: boolean | null;
	price: number | null;
	originalPrice: number | null;
	currency: string | null;
	status: string | null;
	title: string | null;
	note: string | null;
	confidence: number;
	variants: Array<{
		name: string;
		available: boolean | null;
		price: number | null;
	}>;
}

export interface WatchTriggerCondition {
	field: string;
	op: string;
	value?: unknown;
	vs?: "previous" | "baseline";
}

export interface WatchTrigger {
	mode: "edge";
	all: WatchTriggerCondition[];
	cooldownMinutes?: number;
}

export interface WatchSpec {
	id: string;
	name: string;
	url: string;
	instruction: string;
	stateSchema: Record<string, unknown>;
	inputs: { jsonld: boolean; title: boolean; text: boolean };
	model: string | null;
	budget: {
		maxChecksPerDay: number;
		maxInputTokens?: number;
		maxCostUsd?: number;
	};
	trigger: WatchTrigger;
	notify: { priority: number };
	unknown: { notifyAfter: number; throttleHours: number };
	intervalMinutes: number;
	jitterPct: number;
	paused: boolean;
	nextCheckAt: string | null;
	lastCheckAt: string | null;
	lastState: WatchState | null;
	baselineState: WatchState | null;
	lastContentHash: string | null;
	lastSuccessAt: string | null;
	consecutiveUnknowns: number;
	consecutiveFailures: number;
	triggerArmed: boolean;
	lastNotifiedAt: string | null;
	lastUnknownNotifiedAt: string | null;
	createdAt: string;
	updatedAt: string;
}

export interface WatchCheck {
	id: number;
	watchId: string;
	at: string;
	ok: boolean;
	skipped: boolean;
	state: WatchState | null;
	confidence: number | null;
	contentHash: string | null;
	model: string | null;
	inputTokens: number | null;
	outputTokens: number | null;
	costUsd: number | null;
	error: string | null;
	durationMs: number;
}

export interface WatchAlert {
	id: number;
	watchId: string;
	checkId: number | null;
	at: string;
	kind: "trigger" | "unknown" | "degraded";
	reason: unknown;
	state: WatchState | null;
	delivered: boolean;
	attempts: number;
	lastError: string | null;
	deliveredAt: string | null;
	nextAttemptAt: string | null;
}

export interface WatchDetail {
	watch: WatchSpec;
	specs: Array<{
		id: number;
		at: string;
		instruction: string;
		note: string | null;
	}>;
}

export interface WatchHistory {
	checks: WatchCheck[];
	alerts: WatchAlert[];
	specs: unknown[];
}

export interface WatchTestResult {
	state: WatchState;
	confidence: number;
	usage: {
		inputTokens: number | null;
		outputTokens: number | null;
		costUsd: number | null;
	};
	contentHash: string;
	evidence: { title: string; jsonLdChars: number; textChars: number };
	durationMs: number;
	model: string;
}

export interface WatchCreateInput {
	name: string;
	url: string;
	instruction: string;
	trigger: WatchTrigger;
	intervalMinutes?: number;
	jitterPct?: number;
	model?: string | null;
	paused?: boolean;
}

function messageFrom(data: unknown, status: number): string {
	if (data && typeof data === "object" && "error" in data) {
		const error = (data as { error: unknown }).error;
		if (typeof error === "string") return error;
	}
	return `Request failed (${status})`;
}

function tokenOrThrow(): string {
	const token = getStoredToken();
	if (!token) throw new Error("Not signed in");
	return token;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
	const res = await fetch(`${BACKDASH_URL}${path}`, {
		...init,
		headers: {
			...(init.body ? { "Content-Type": "application/json" } : {}),
			...authHeaders(tokenOrThrow()),
			...(init.headers as Record<string, string> | undefined),
		},
	});
	const data: unknown = await res.json().catch(() => null);
	if (!res.ok) throw new Error(messageFrom(data, res.status));
	return data as T;
}

export function listWatches(): Promise<{ watches: WatchSpec[] }> {
	return request("/watches");
}

export function getWatch(id: string): Promise<WatchDetail> {
	return request(`/watches/${encodeURIComponent(id)}`);
}

export function getWatchHistory(
	id: string,
	limit = 50,
): Promise<WatchHistory> {
	return request(
		`/watches/${encodeURIComponent(id)}/history?limit=${limit}`,
	);
}

export function createWatch(input: WatchCreateInput): Promise<{ watch: WatchSpec }> {
	return request("/watches", {
		method: "POST",
		body: JSON.stringify(input),
	});
}

export function updateWatch(
	id: string,
	input: Record<string, unknown>,
): Promise<{ watch: WatchSpec }> {
	return request(`/watches/${encodeURIComponent(id)}`, {
		method: "PATCH",
		body: JSON.stringify(input),
	});
}

export async function deleteWatch(id: string): Promise<void> {
	await request(`/watches/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function testWatch(input: {
	url: string;
	instruction: string;
	model?: string;
}): Promise<{ result: WatchTestResult }> {
	return request("/watches/test", {
		method: "POST",
		body: JSON.stringify(input),
	});
}

export function checkWatchNow(id: string): Promise<{
	watch: WatchSpec;
	check: WatchCheck | null;
	alert: WatchAlert | null;
}> {
	return request(`/watches/${encodeURIComponent(id)}/check`, {
		method: "POST",
	});
}

export function pauseWatch(id: string): Promise<{ watch: WatchSpec }> {
	return request(`/watches/${encodeURIComponent(id)}/pause`, {
		method: "POST",
	});
}

export function resumeWatch(id: string): Promise<{ watch: WatchSpec }> {
	return request(`/watches/${encodeURIComponent(id)}/resume`, {
		method: "POST",
	});
}
