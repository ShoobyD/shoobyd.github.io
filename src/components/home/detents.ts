/**
 * Detents on the climb's scroll. The scroll runs free, so a slow drag or a slow wheel moves through
 * a tier as it likes, but a glide can't run past the next rest: a tier's park or one of its stops
 * (TierSection.vue's `.tier__detent` marks). A flick's momentum, once the finger lifts, halts on
 * the next one; so does a wheel's run, and a fast wheel then stays there until it rests a moment,
 * after which the next turn goes on past.
 *
 * Nothing is put back once it has gone past: a halt locks the page (no overflow) for that moment,
 * so neither a fling's momentum nor the browser's wheel smoothing can carry it on, and the wheel is
 * stopped before it gets there. Its turns are smoothed by the browser toward the sum of the recent
 * ones, so that sum is where the page is heading: the turn that would take it past a rest is held
 * back, and the page glides onto the rest instead.
 *
 * Only what the wheel or a lifted finger moves is caught: the climb's own jumps (keys, the gauge's
 * links, focus) go straight where they are sent, and a finger still on the glass leads the way.
 */
const MARKS = '.tier__detent';
/** A wheel quiet for this long has rested: its next turn starts afresh (and may pass a rest). */
const REST_MS = 220;
/** How long the browser's smoothing may still be carrying the page toward a turn's aim. */
const AIM_MS = 450;
/** A fling's frames come every few ms: a longer gap means it has stopped. */
const GLIDE_GAP_MS = 300;
/** How long a halted fling's page stays locked: past any momentum the browser still holds. */
const FLING_LOCK_MS = 260;
/** A rest the scroll sits on (within this many px) is where a run starts, not one it can run into. */
const EPS = 2;

export function createDetents() {
	const root = document.documentElement;
	const off = () => root.classList.contains('tower-game');
	const marks = () =>
		[...document.querySelectorAll<HTMLElement>(MARKS)]
			.map((el) => el.getBoundingClientRect().top + window.scrollY)
			.sort((a, b) => a - b);

	/** The first rest past `from` on the way to `to`, if the way reaches one. */
	function crossed(from: number, to: number) {
		const ys = marks();
		if (to > from) return ys.find((y) => y > from + EPS && y <= to);
		return ys.reverse().find((y) => y < from - EPS && y >= to);
	}

	/** While halted on a rest: the page is locked, and the wheel turning on the same way is held off. */
	let lock: { dir: number } | null = null;
	let lockTimer = 0;

	function release() {
		window.clearTimeout(lockTimer);
		if (!lock) return;
		lock = null;
		root.style.removeProperty('overflow');
	}

	function holdFor(ms: number) {
		window.clearTimeout(lockTimer);
		lockTimer = window.setTimeout(release, ms);
	}

	function halt(y: number, dir: number, glide: boolean, ms: number) {
		run = null;
		aim = null;
		lock = { dir };
		root.style.overflow = 'hidden';
		window.scrollTo({ top: y, behavior: glide ? 'smooth' : 'instant' });
		holdFor(ms);
	}

	// ---------- the wheel: held back before it passes a rest ----------
	/** Where the browser's smoothing is taking the page (the sum of the recent turns), and when it last grew. */
	let aim: number | null = null;
	let aimAt = 0;

	/** Whether something under the pointer scrolls this way on its own (a long panel's body). */
	function scrollsItself(target: EventTarget | null, dy: number) {
		for (let el = target instanceof Element ? target : null; el && el !== root && el !== document.body; el = el.parentElement) {
			const oy = getComputedStyle(el).overflowY;
			if (oy !== 'auto' && oy !== 'scroll') continue;
			if (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return true;
		}
		return false;
	}

	function onWheel(e: WheelEvent) {
		if (e.defaultPrevented || e.ctrlKey || off() || Math.abs(e.deltaX) > Math.abs(e.deltaY) || !e.deltaY) return;
		if (scrollsItself(e.target, e.deltaY)) return;
		const now = performance.now();
		const dir = Math.sign(e.deltaY);
		if (lock) {
			if (dir === lock.dir) {
				e.preventDefault();
				holdFor(REST_MS);
				return;
			}
			release();
		}
		const dy = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? window.innerHeight : 1);
		const max = root.scrollHeight - window.innerHeight;
		const from = aim !== null && now - aimAt < AIM_MS && Math.sign(aim - window.scrollY) !== -dir ? aim : window.scrollY;
		const to = Math.min(max, Math.max(0, from + dy));
		const at = crossed(from, to);
		if (at !== undefined) {
			e.preventDefault();
			halt(at, dir, true, REST_MS);
			return;
		}
		aim = to;
		aimAt = now;
	}

	// ---------- a fling: halted on the first rest it crosses once the finger has lifted ----------
	let run: { from: number; at: number } | null = null;
	let fingers = 0;
	let touchFrom = 0;

	function onScroll() {
		if (!run || fingers || lock || off()) return;
		const now = performance.now();
		if (now - run.at > GLIDE_GAP_MS) {
			run = null;
			return;
		}
		run.at = now;
		const y = window.scrollY;
		const at = crossed(run.from, y);
		if (at !== undefined) halt(at, Math.sign(y - run.from), false, FLING_LOCK_MS);
	}

	function onTouchStart(e: TouchEvent) {
		if (!fingers) touchFrom = window.scrollY;
		fingers = e.touches.length;
		run = null;
		// a finger on the glass takes the page back at once
		release();
	}

	// only a finger that moved the page can leave it gliding: a tap (a gauge link) jumps where it's sent
	function onTouchEnd(e: TouchEvent) {
		fingers = e.touches.length;
		if (!fingers && Math.abs(window.scrollY - touchFrom) > 1) run = { from: window.scrollY, at: performance.now() };
	}

	window.addEventListener('scroll', onScroll, { passive: true });
	window.addEventListener('wheel', onWheel, { passive: false });
	window.addEventListener('touchstart', onTouchStart, { passive: true });
	window.addEventListener('touchend', onTouchEnd, { passive: true });
	window.addEventListener('touchcancel', onTouchEnd, { passive: true });

	return () => {
		window.removeEventListener('scroll', onScroll);
		window.removeEventListener('wheel', onWheel);
		window.removeEventListener('touchstart', onTouchStart);
		window.removeEventListener('touchend', onTouchEnd);
		window.removeEventListener('touchcancel', onTouchEnd);
		release();
	};
}

