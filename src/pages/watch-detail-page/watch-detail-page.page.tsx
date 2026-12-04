import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Modal } from "../../components/modal/modal.component.tsx";
import {
	checkWatchNow,
	deleteWatch,
	getWatch,
	getWatchHistory,
	pauseWatch,
	resumeWatch,
	updateWatch,
	type WatchCheck,
	type WatchDetail,
	type WatchHistory,
	type WatchSpec,
	type WatchState,
	type WatchTrigger,
} from "../../watches/client.ts";
import styles from "./watch-detail-page.module.scss";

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
	if (state.originalPrice !== null) parts.push(`was ${state.originalPrice}`);
	if (state.status) parts.push(`status ${state.status}`);
	if (state.note) parts.push(state.note);
	return parts.join(" · ") || "no details";
}

function watchStatus(watch: WatchSpec): string {
	if (watch.paused) return "paused";
	if (watch.consecutiveFailures > 0) {
		return `degraded (${watch.consecutiveFailures} failures)`;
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

function triggerSummary(trigger: WatchTrigger): string {
	return trigger.all
		.map(
			(condition) =>
				`${condition.field} ${condition.op} ${
					condition.vs
						? `${condition.vs}.${condition.field}`
						: JSON.stringify(condition.value ?? null)
				}`,
		)
		.join(" and ");
}

function checkResult(check: WatchCheck): string {
	if (!check.ok) return "failed";
	return check.skipped ? "unchanged" : "ok";
}

function costText(check: WatchCheck): string {
	return check.costUsd === null ? "—" : `$${check.costUsd.toFixed(4)}`;
}

function reasonText(reason: unknown): string {
	if (reason === null || reason === undefined) return "—";
	const text = typeof reason === "string" ? reason : JSON.stringify(reason);
	return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

export function WatchDetailPage() {
	const { id } = useParams<{ id: string }>();
	const navigate = useNavigate();
	const [detail, setDetail] = useState<WatchDetail | null>(null);
	const [history, setHistory] = useState<WatchHistory | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [editOpen, setEditOpen] = useState(false);
	const [editInterval, setEditInterval] = useState("30");
	const [editJitter, setEditJitter] = useState("10");
	const [editTrigger, setEditTrigger] = useState("");
	const [saving, setSaving] = useState(false);

	const refresh = useCallback(async () => {
		if (!id) return;
		const [nextDetail, nextHistory] = await Promise.all([
			getWatch(id),
			getWatchHistory(id, 50),
		]);
		setDetail(nextDetail);
		setHistory(nextHistory);
		setError(null);
	}, [id]);

	useEffect(() => {
		if (!id) return;
		let active = true;
		const run = () => {
			void refresh().catch((err) => {
				if (active) setError(errText(err));
			});
		};
		run();
		const timer = setInterval(run, 5000);
		return () => {
			active = false;
			clearInterval(timer);
		};
	}, [id, refresh]);

	async function act(action: "check" | "pause" | "resume" | "delete") {
		if (!id || busy) return;
		setBusy(true);
		setError(null);
		try {
			if (action === "check") await checkWatchNow(id);
			if (action === "pause") await pauseWatch(id);
			if (action === "resume") await resumeWatch(id);
			if (action === "delete") {
				await deleteWatch(id);
				navigate("/watches");
				return;
			}
			await refresh();
		} catch (err) {
			setError(errText(err));
		} finally {
			setBusy(false);
		}
	}

	function openEdit() {
		if (!detail) return;
		setEditInterval(String(detail.watch.intervalMinutes));
		setEditJitter(String(detail.watch.jitterPct));
		setEditTrigger(JSON.stringify(detail.watch.trigger, null, 2));
		setEditOpen(true);
	}

	async function saveEdit() {
		if (!id || saving) return;
		let trigger: unknown;
		try {
			trigger = JSON.parse(editTrigger);
		} catch {
			setError("Trigger must be valid JSON");
			return;
		}
		const interval = Number(editInterval);
		const jitter = Number(editJitter);
		if (!Number.isFinite(interval) || interval < 5) {
			setError("Interval must be at least 5 minutes");
			return;
		}
		if (!Number.isFinite(jitter) || jitter < 0 || jitter > 50) {
			setError("Jitter must be between 0 and 50");
			return;
		}
		setSaving(true);
		setError(null);
		try {
			await updateWatch(id, {
				intervalMinutes: interval,
				jitterPct: jitter,
				trigger: trigger as WatchTrigger,
			});
			setEditOpen(false);
			await refresh();
		} catch (err) {
			setError(errText(err));
		} finally {
			setSaving(false);
		}
	}

	if (!id) return null;
	if (!detail) {
		return (
			<div className={styles.page}>
				<div className={styles.inner}>
					{error ? <div className={styles.error}>{error}</div> : "Loading…"}
				</div>
			</div>
		);
	}

	const watch = detail.watch;
	return (
		<div className={styles.page}>
			<div className={styles.inner}>
				<div className={styles.breadcrumb}>
					<Link to="/watches" className={styles.back}>
						← Watches
					</Link>
				</div>

				<header className={styles.top}>
					<div className={styles.heading}>
						<div className={styles.titleRow}>
							<h1>{watch.name}</h1>
							<span className={`${styles.chip} ${statusClass(watch)}`}>
								{watchStatus(watch)}
							</span>
						</div>
						<a
							href={watch.url}
							target="_blank"
							rel="noreferrer"
							className={styles.link}
						>
							{watch.url}
						</a>
					</div>
					<div className={styles.actions}>
						<button
							type="button"
							className="btn btn-primary"
							disabled={busy}
							onClick={() => void act("check")}
						>
							{busy ? "Working…" : "Check now"}
						</button>
						<button
							type="button"
							className="btn btn-ghost"
							disabled={busy}
							onClick={() => void act(watch.paused ? "resume" : "pause")}
						>
							{watch.paused ? "Resume" : "Pause"}
						</button>
						<button
							type="button"
							className="btn btn-ghost"
							disabled={busy}
							onClick={openEdit}
						>
							Edit
						</button>
						<button
							type="button"
							className="btn btn-ghost"
							disabled={busy}
							onClick={() => {
								if (window.confirm(`Delete watch "${watch.name}"?`)) {
									void act("delete");
								}
							}}
						>
							Delete
						</button>
					</div>
				</header>

				{error && <div className={styles.error}>{error}</div>}

				<div className={styles.counters}>
					<div className={styles.counter}>
						<span className={styles.counterValue}>
							{stateSummary(watch.lastState)}
						</span>
						<span className={styles.counterLabel}>Current state</span>
					</div>
					<div className={styles.counter}>
						<span className={styles.counterValue}>
							{watch.lastState
								? watch.lastState.confidence.toFixed(2)
								: "—"}
						</span>
						<span className={styles.counterLabel}>Confidence</span>
					</div>
					<div className={styles.counter}>
						<span className={styles.counterValue}>
							{formatDate(watch.lastCheckAt)}
						</span>
						<span className={styles.counterLabel}>Last check</span>
					</div>
					<div className={styles.counter}>
						<span className={styles.counterValue}>
							{formatDate(watch.nextCheckAt)}
						</span>
						<span className={styles.counterLabel}>Next check</span>
					</div>
					<div className={styles.counter}>
						<span className={styles.counterValue}>
							{watch.consecutiveFailures} / {watch.consecutiveUnknowns}
						</span>
						<span className={styles.counterLabel}>Failures / unknowns</span>
					</div>
				</div>

				<section className={styles.panel}>
					<h2>What it checks</h2>
					<p className={styles.instruction}>{watch.instruction}</p>
					<div className={styles.specRow}>
						<span className={styles.specKey}>Trigger</span>
						<span>{triggerSummary(watch.trigger)}</span>
					</div>
					<div className={styles.specRow}>
						<span className={styles.specKey}>Schedule</span>
						<span>
							every {watch.intervalMinutes} minutes · ±{watch.jitterPct}%
							jitter
						</span>
					</div>
					<div className={styles.specRow}>
						<span className={styles.specKey}>Notify</span>
						<span>
							Gotify priority {watch.notify.priority} · unknown after{" "}
							{watch.unknown.notifyAfter} checks
						</span>
					</div>
					<div className={styles.specRow}>
						<span className={styles.specKey}>Budget</span>
						<span>
							{watch.budget.maxChecksPerDay} checks/day
							{watch.budget.maxCostUsd !== undefined
								? ` · $${watch.budget.maxCostUsd} cap`
								: ""}
							{watch.model ? ` · model ${watch.model}` : ""}
						</span>
					</div>
				</section>

				<section className={styles.panel}>
					<div className={styles.panelHead}>
						<h2>History</h2>
						<span className={styles.hint}>
							{history?.checks.length ?? 0} check(s) ·{" "}
							{history?.alerts.length ?? 0} alert(s)
						</span>
					</div>

					<h3>Checks</h3>
					{!history || history.checks.length === 0 ? (
						<div className={styles.empty}>No checks yet.</div>
					) : (
						<div className={styles.tableWrap}>
							<table className={styles.table}>
								<thead>
									<tr>
										<th>Time</th>
										<th>Result</th>
										<th>State</th>
										<th>Cost</th>
										<th>Error</th>
									</tr>
								</thead>
								<tbody>
									{history.checks.map((check) => (
										<tr key={check.id}>
											<td>{formatDate(check.at)}</td>
											<td>{checkResult(check)}</td>
											<td>{stateSummary(check.state)}</td>
											<td>{costText(check)}</td>
											<td>{check.error ?? ""}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					)}

					<h3>Alerts</h3>
					{!history || history.alerts.length === 0 ? (
						<div className={styles.empty}>No alerts yet.</div>
					) : (
						<div className={styles.tableWrap}>
							<table className={styles.table}>
								<thead>
									<tr>
										<th>Time</th>
										<th>Kind</th>
										<th>Delivery</th>
										<th>Reason</th>
									</tr>
								</thead>
								<tbody>
									{history.alerts.map((alert) => (
										<tr key={alert.id}>
											<td>{formatDate(alert.at)}</td>
											<td>{alert.kind}</td>
											<td>
												{alert.delivered
													? "delivered"
													: `${alert.attempts} attempt(s)${
															alert.lastError
																? `: ${alert.lastError}`
																: ""
														}`}
											</td>
											<td>{reasonText(alert.reason)}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					)}
				</section>
			</div>

			<Modal
				open={editOpen}
				onClose={() => setEditOpen(false)}
				title="Edit watch"
				maxWidth={640}
				footer={
					<>
						<button
							type="button"
							className="btn btn-ghost"
							onClick={() => setEditOpen(false)}
						>
							Cancel
						</button>
						<button
							type="button"
							className="btn btn-primary"
							disabled={saving}
							onClick={() => void saveEdit()}
						>
							{saving ? "Saving…" : "Save"}
						</button>
					</>
				}
			>
				<div className={styles.form}>
					<div className={styles.row2}>
						<label className={styles.label}>
							Interval (minutes)
							<input
								type="number"
								min={5}
								max={1440}
								value={editInterval}
								onChange={(event) => setEditInterval(event.target.value)}
							/>
						</label>
						<label className={styles.label}>
							Jitter (%)
							<input
								type="number"
								min={0}
								max={50}
								value={editJitter}
								onChange={(event) => setEditJitter(event.target.value)}
							/>
						</label>
					</div>
					<label className={styles.label}>
						Trigger (JSON)
						<textarea
							value={editTrigger}
							onChange={(event) => setEditTrigger(event.target.value)}
							rows={8}
							spellCheck={false}
						/>
					</label>
				</div>
			</Modal>
		</div>
	);
}
