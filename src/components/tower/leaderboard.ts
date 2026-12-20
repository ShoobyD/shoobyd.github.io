/**
 * The tower game's shared leaderboard, served by a small Cloudflare Worker (see leaderboard/ at
 * the repo root). The site stays static; this module only reads the board and submits a run.
 *
 * The same API runs on two addresses, one board behind both, because some networks block one of
 * them (Pelephone's DNS dropped every workers.dev name for weeks). A blocked address doesn't fail,
 * it hangs until the timeout, so the first call asks both at once and the one that answers is
 * remembered on the device. Later calls go to it alone, with a head start: if it hasn't answered
 * within HEDGE_MS (or fails sooner), the other is asked too, and the first answer wins and is
 * remembered. Waiting out the whole timeout would cost a run its ticket: the server stamps a ticket
 * when it arrives, and one that came six seconds into the run would make the run look too fast.
 * A score is never sent to both: it goes to the remembered address, and once more to the other if
 * that one doesn't answer (a run's ticket is good on either).
 *
 * Every call resolves to `null` when the service can't be reached (offline, blocked, down), so the
 * game simply carries on without a board. Nothing here pulls in Three.js.
 */

/** Override with PUBLIC_LEADERBOARD_URL (e.g. a local `wrangler dev` at http://localhost:8787): that address alone. */
const OVERRIDE = import.meta.env.PUBLIC_LEADERBOARD_URL as string | undefined;
const APIS = OVERRIDE
	? [OVERRIDE]
	: ['https://shoobyd-tower-leaderboard.pages.dev', 'https://shoobyd-tower-leaderboard.bmusty.workers.dev'];

/** The board's size; the Worker enforces the same (leaderboard/src/rules.ts). */
export const BOARD_SIZE = 10;
export const NAME_MAX = 20;

/** The last name used on this device, to prefill the next time. */
const NAME_KEY = 'shoobyd:tower:name';
/** The address that last answered on this device. */
const API_KEY = 'shoobyd:tower:api';
const TIMEOUT_MS = 6000;
/** How long the remembered address has to answer before the other is asked too. */
const HEDGE_MS = 1500;

export interface BoardEntry {
	id: number;
	name: string;
	score: number;
	createdAt: number;
}

export type RefusalReason =
	| 'score_invalid'
	| 'too_fast'
	| 'run_invalid'
	| 'name_empty'
	| 'name_long'
	| 'name_chars'
	| 'name_banned'
	| 'rate_limited'
	| 'not_on_board';

export type SubmitResult =
	| { accepted: true; id: number; rank: number; scores: BoardEntry[] }
	| { accepted: false; reason: RefusalReason; scores: BoardEntry[] };

/** The remembered address, if it is still one of APIS. */
function rememberedApi() {
	try {
		const api = window.localStorage.getItem(API_KEY);
		return api && APIS.includes(api) ? api : null;
	} catch {
		return null;
	}
}

function rememberApi(api: string | null) {
	try {
		if (api) window.localStorage.setItem(API_KEY, api);
		else window.localStorage.removeItem(API_KEY);
	} catch {
		// storage blocked: every visit asks both addresses at first
	}
}

/** One address; `null` when it doesn't answer in time (blocked, offline, down). */
async function ask(api: string, path: string, init?: RequestInit): Promise<Response | null> {
	try {
		return await fetch(`${api}${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
	} catch {
		return null;
	}
}

/**
 * Calls the API on whichever address answers (see the top of this file). `together` lets every
 * address be asked: at once when none is remembered, and after the remembered one's head start
 * otherwise. Without it (a score) the addresses are asked one by one.
 */
async function call(path: string, init?: RequestInit, together = true): Promise<Response | null> {
	const known = rememberedApi();
	if (together) {
		let settled = false;
		// the others join once the remembered address has had its head start, or as soon as it fails
		let joinNow = () => {};
		const join = known
			? new Promise<void>((resolve) => {
					joinNow = resolve;
					setTimeout(resolve, HEDGE_MS);
				})
			: Promise.resolve();
		const order = known ? [known, ...APIS.filter((api) => api !== known)] : APIS;
		try {
			const { api, res } = await Promise.any(
				order.map(async (api) => {
					if (api !== known) {
						await join;
						if (settled) throw new Error('answered already');
					}
					const res = await ask(api, path, init);
					if (!res) {
						if (api === known) joinNow();
						throw new Error(`${api} didn't answer`);
					}
					return { api, res };
				}),
			);
			settled = true;
			joinNow();
			if (api !== known) rememberApi(api);
			return res;
		} catch {
			rememberApi(null);
			return null;
		}
	}
	if (known) {
		const res = await ask(known, path, init);
		if (res) return res;
		rememberApi(null);
	}
	for (const api of APIS) {
		if (api === known) continue;
		const res = await ask(api, path, init);
		if (res) {
			rememberApi(api);
			return res;
		}
	}
	return null;
}

/**
 * A ticket for a run starting now (the Worker stamps it with its own clock), or `null` when the
 * service can't be reached. Asked for as each run starts, and sent with the run's score.
 */
export async function startRun(): Promise<string | null> {
	const res = await call('/runs', { method: 'POST' });
	if (!res?.ok) return null;
	try {
		const data = (await res.json()) as { run?: unknown };
		return typeof data.run === 'string' ? data.run : null;
	} catch {
		return null;
	}
}

/** The current board, best first; `null` when the service can't be reached. */
export async function fetchBoard(): Promise<BoardEntry[] | null> {
	const res = await call('/scores');
	if (!res?.ok) return null;
	try {
		const data = (await res.json()) as { scores?: BoardEntry[] };
		return Array.isArray(data.scores) ? data.scores : null;
	} catch {
		return null;
	}
}

/** Submits a run; `null` when the service can't be reached or answers with an error of its own. */
export async function submitScore(run: {
	name: string;
	score: number;
	/** The run's ticket (`startRun`), and the phases its bricks were dropped at. */
	run: string | null;
	phases: number[];
}): Promise<SubmitResult | null> {
	const res = await call(
		'/scores',
		{
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(run),
		},
		false,
	);
	if (!res) return null;
	try {
		const data = (await res.json()) as Partial<SubmitResult> & { error?: string };
		if (data.accepted === true && Array.isArray(data.scores)) return data as SubmitResult;
		if (data.accepted === false && data.reason && Array.isArray(data.scores)) return data as SubmitResult;
		return null;
	} catch {
		return null;
	}
}

/** Whether a score would make the board as it stands (the Worker has the final word). */
export function makesBoard(board: BoardEntry[], score: number) {
	if (score < 1) return false;
	return board.length < BOARD_SIZE || score > board[BOARD_SIZE - 1].score;
}

/** Where a score would land on the board: a 0-based index, after any equal scores. */
export function slotFor(board: BoardEntry[], score: number) {
	const i = board.findIndex((e) => e.score < score);
	return i < 0 ? board.length : i;
}

export function rememberedName() {
	try {
		return window.localStorage.getItem(NAME_KEY) ?? '';
	} catch {
		return '';
	}
}

export function rememberName(name: string) {
	try {
		window.localStorage.setItem(NAME_KEY, name);
	} catch {
		// storage blocked: the name just isn't prefilled next time
	}
}

