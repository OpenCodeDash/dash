import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Modal } from "../../components/modal/modal.component.tsx";
import {
	createWatch,
	listWatches,
	testWatch,
	type WatchSpec,
	type WatchState,
	type WatchTestResult,
	type WatchTrigger,
} from "../../watches/client.ts";
import styles from "./watches-page.module.scss";

const DEFAULT_TRIGGER = `{
  "mode": "edge",
  "all": [{ "field": "available", "op": "eq", "value": true }],
  "cooldownMinutes": 30
}`;

function errText(error: unknown): string {
	return error instanceof Error ? error.message : "Something went wrong";
}

function formatDate(iso: string | null): string {
	if (!iso) return "—";
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

function stateSummary(state: WatchState | null): string {
	if (!state) return "unknown";
	const parts: string[] = [];
	if (state.available !== null) {
		parts.push(state.available ? "available" : "unavailable");
	}
	if (state.price !== null) {
		parts.push(
			`${state.price}${state.currency ? ` ${state.currency}` : ""}`,
		);
	}
	if (state.status) parts.push(state.status);
	return parts.join(" · ") || "no details";
}

function watchStatus(watch: WatchSpec): string {
	if (watch.paused) return "paused";
	if (watch.consecutiveFailures > 0) {
		return `degraded (${watch.consecutiveFailures})`;
	}
	if (watch.consecutiveUnknowns > 0) {
		return `unknown (${watch.consecutiveUnknowns})`;
	}
	return "active";
}

function statusClass(watch: WatchSpec): string {
	if (watch.paused) return styles.paused;
	if (watch.consecutiveFailures > 0 || watch.consecutiveUnknowns > 0) {
		return styles.warn;
	}
	return styles.running;
}

function WatchRow({ watch }: { watch: WatchSpec }) {
	const navigate = useNavigate();
	return (
		<button
			type="button"
			className={styles.row}
			onClick={() => navigate(`/watches/${watch.id}`)}
		>
			<div className={styles.rowMain}>
				<div className={styles.rowTop}>
					<span className={styles.name}>{watch.name}</span>
					<span className={`${styles.chip} ${statusClass(watch)}`}>
						{watchStatus(watch)}
					</span>
				</div>
				<div className={styles.state}>{stateSummary(watch.lastState)}</div>
				<div className={styles.meta}>
					<span>every {watch.intervalMinutes}m</span>
					<span>last check {formatDate(watch.lastCheckAt)}</span>
					<span>next {formatDate(watch.nextCheckAt)}</span>
					{watch.lastNotifiedAt && (
						<span>alerted {formatDate(watch.lastNotifiedAt)}</span>
					)}
				</div>
			</div>
			<span className={styles.open}>Open →</span>
		</button>
	);
}

export function WatchesPage() {
	const navigate = useNavigate();
	const [watches, setWatches] = useState<WatchSpec[] | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [formOpen, setFormOpen] = useState(false);
	const [name, setName] = useState("");
	const [url, setUrl] = useState("");
	const [instruction, setInstruction] = useState(
		"Determine whether this product is in stock. Return available, price, currency, and any variants.",
	);
	const [interval, setIntervalMinutes] = useState("30");
	const [triggerText, setTriggerText] = useState(DEFAULT_TRIGGER);
	const [testing, setTesting] = useState(false);
	const [testResult, setTestResult] = useState<WatchTestResult | null>(null);
	const [creating, setCreating] = useState(false);

	const load = useCallback(async () => {
		const result = await listWatches();
		setWatches(result.watches);
		setError(null);
	}, []);

	useEffect(() => {
		let active = true;
		const run = () => {
			void load().catch((err) => {
				if (active) setError(errText(err));
			});
		};
		run();
		const timer = setInterval(run, 5000);
		return () => {
			active = false;
			clearInterval(timer);
		};
	}, [load]);

	function resetForm() {
		setFormOpen(false);
		setName("");
		setUrl("");
		setTestResult(null);
		setTriggerText(DEFAULT_TRIGGER);
	}

	async function runTest() {
		if (!url.trim() || !instruction.trim() || testing) return;
		setTesting(true);
		setError(null);
		try {
			const result = await testWatch({
				url: url.trim(),
				instruction: instruction.trim(),
			});
			setTestResult(result.result);
		} catch (err) {
			setError(errText(err));
		} finally {
			setTesting(false);
		}
	}

	async function create() {
		if (!name.trim() || !url.trim() || !instruction.trim() || creating) return;
		let trigger: unknown;
		try {
			trigger = JSON.parse(triggerText);
		} catch {
			setError("Trigger must be valid JSON");
			return;
		}
		if (!trigger || typeof trigger !== "object") {
			setError("Trigger must be an object");
			return;
		}
		const minutes = Number(interval);
		if (!Number.isFinite(minutes) || minutes < 5) {
			setError("Interval must be at least 5 minutes");
			return;
		}
		setCreating(true);
		setError(null);
		try {
			const result = await createWatch({
				name: name.trim(),
				url: url.trim(),
				instruction: instruction.trim(),
				trigger: trigger as WatchTrigger,
				intervalMinutes: minutes,
			});
			resetForm();
			navigate(`/watches/${result.watch.id}`);
		} catch (err) {
			setError(errText(err));
		} finally {
			setCreating(false);
		}
	}

	return (
		<div className={styles.page}>
			<div className={styles.inner}>
				<header className={styles.header}>
					<div>
						<h1>Watches</h1>
						<p className={styles.subtitle}>
							A model reads the page on a schedule; a deterministic trigger
							decides when to notify you on Gotify. In stock, price drops, and
							ticket releases are all the same primitive.
						</p>
					</div>
					<button
						type="button"
						className="btn btn-primary"
						onClick={() => setFormOpen(true)}
					>
						+ New watch
					</button>
				</header>

				<p className={styles.hint}>
					You can also ask the agent: “watch the IKEA GRILLPLATS page and tell me
					when it is back in stock.” It will test the check first, then create
					the watch.
				</p>

				{error && <div className={styles.error}>{error}</div>}

				{watches === null ? (
					<div className={styles.empty}>Loading…</div>
				) : watches.length === 0 ? (
					<div className={styles.empty}>No watches yet.</div>
				) : (
					<div className={styles.list}>
						{watches.map((watch) => (
							<WatchRow key={watch.id} watch={watch} />
						))}
					</div>
				)}
			</div>

			<Modal
				open={formOpen}
				onClose={resetForm}
				title="New watch"
				maxWidth={760}
				footer={
					<>
						<button type="button" className="btn btn-ghost" onClick={resetForm}>
							Cancel
						</button>
						<button
							type="button"
							className="btn btn-ghost"
							disabled={!url.trim() || !instruction.trim() || testing}
							onClick={() => void runTest()}
						>
							{testing ? "Testing…" : "Test check"}
						</button>
						<button
							type="button"
							className="btn btn-primary"
							disabled={creating || !name.trim() || !url.trim()}
							onClick={() => void create()}
						>
							{creating ? "Creating…" : "Create watch"}
						</button>
					</>
				}
			>
				<div className={styles.form}>
					<label className={styles.label}>
						Name
						<input
							value={name}
							onChange={(event) => setName(event.target.value)}
							placeholder="IKEA GRILLPLATS"
						/>
					</label>
					<label className={styles.label}>
						URL
						<input
							value={url}
							onChange={(event) => setUrl(event.target.value)}
							placeholder="https://www.ikea.com/…"
						/>
					</label>
					<label className={styles.label}>
						What should the model determine?
						<textarea
							value={instruction}
							onChange={(event) => setInstruction(event.target.value)}
							rows={3}
						/>
					</label>
					<div className={styles.row2}>
						<label className={styles.label}>
							Interval (minutes)
							<input
								type="number"
								min={5}
								max={1440}
								value={interval}
								onChange={(event) => setIntervalMinutes(event.target.value)}
							/>
						</label>
						<label className={styles.label}>
							Trigger (JSON)
							<textarea
								value={triggerText}
								onChange={(event) => setTriggerText(event.target.value)}
								rows={7}
								spellCheck={false}
							/>
						</label>
					</div>

					{testResult && (
						<div className={styles.testResult}>
							<strong>Test result</strong>
							<div>{stateSummary(testResult.state)}</div>
							<div className={styles.meta}>
								<span>confidence {testResult.confidence.toFixed(2)}</span>
								<span>
									{testResult.usage.inputTokens ?? "?"} in /{" "}
									{testResult.usage.outputTokens ?? "?"} out
								</span>
								<span>
									{testResult.usage.costUsd === null
										? "unpriced"
										: `$${testResult.usage.costUsd.toFixed(4)}`}
								</span>
								<span>{testResult.durationMs}ms</span>
							</div>
						</div>
					)}

					<p className={styles.hint}>
						Trigger ops: eq, neq, gt, gte, lt, lte, contains, exists,
						changed, dropped_pct. Use{" "}
						<code>{`"vs": "baseline"`}</code> for price drops and{" "}
						<code>{`"vs": "previous"`}</code> for changes.
					</p>
				</div>
			</Modal>
		</div>
	);
}
