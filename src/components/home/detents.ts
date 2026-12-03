/**
 * Detents on the climb's scroll. The scroll runs free, so a slow drag or a slow wheel moves through
 * a tier as it likes, but a glide can't run past the next rest: a tier's park or one of its stops
 * (TierSection.vue's `.tier__detent` marks). A flick's momentum, once the finger lifts, halts on
 * the next one; so does a wheel's or a trackpad's run, and a fast wheel then stays there until it
 * rests a moment, after which the next turn goes on past.
 *
 * Only what the wheel or a lifted finger moves is caught: the climb's own jumps (keys, the gauge's
 * links, focus) go straight where they are sent, and a finger still on the glass leads the way.
 */
const MARKS = '.tier__detent';
/** A wheel quiet for this long has rested: its next turn starts a new run (and may pass a rest). */
const REST_MS = 220;
/** A run is only watched this long after its last wheel event (the browser's smoothing ends sooner). */
const RUN_MS = 900;
/** A fling's frames come every few ms: a longer gap means it has stopped. */
const GLIDE_GAP_MS = 300;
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

	/** A run in progress: what moves it, and where it started. */
	let run: { by: 'wheel' | 'touch'; from: number; at: number } | null = null;
	/** After a halt: the scroll is held on `y`, and the same wheel direction is held off, until a rest. */
	let held: { y: number; dir: number; t: number } | null = null;
	let fingers = 0;
	let touchFrom = 0;
	let unlock = 0;

	function halt(y: number, dir: number) {
		run = null;
		held = { y, dir, t: performance.now() };
		// a moment without overflow ends the momentum (a touch screen's fling, the wheel's smoothing)
		root.style.overflow = 'hidden';
		window.scrollTo({ top: y, behavior: 'instant' });
		cancelAnimationFrame(unlock);
		unlock = requestAnimationFrame(() => {
			unlock = requestAnimationFrame(() => root.style.removeProperty('overflow'));
		});
	}

	function onScroll() {
		if (fingers || off()) return;
		const y = window.scrollY;
		const now = performance.now();
		if (held) {
			// whatever momentum outlasts the halt is put back on the rest
			if (now - held.t < REST_MS) {
				if (Math.abs(y - held.y) > 1) window.scrollTo({ top: held.y, behavior: 'instant' });
				held.t = now;
				return;
			}
			held = null;
		}
		if (!run) return;
		// a wheel's run lasts while its wheel turns and the smoothing after; a fling's while it moves
		if (now - run.at > (run.by === 'wheel' ? RUN_MS : GLIDE_GAP_MS)) {
			run = null;
			return;
		}
		if (run.by === 'touch') run.at = now;
		const at = crossed(run.from, y);
		if (at !== undefined) halt(at, Math.sign(y - run.from));
	}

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
		if (held && now - held.t < REST_MS && dir === held.dir) {
			held.t = now;
			e.preventDefault();
			return;
		}
		held = null;
		if (!run || run.by !== 'wheel' || now - run.at > REST_MS || Math.sign(window.scrollY - run.from) === -dir) {
			run = { by: 'wheel', from: window.scrollY, at: now };
		}
		run.at = now;
	}

	function onTouchStart(e: TouchEvent) {
		if (!fingers) touchFrom = window.scrollY;
		fingers = e.touches.length;
		run = null;
		held = null;
	}

	// only a finger that moved the page can leave it gliding: a tap (a gauge link) jumps where it's sent
	function onTouchEnd(e: TouchEvent) {
		fingers = e.touches.length;
		if (!fingers && Math.abs(window.scrollY - touchFrom) > 1) run = { by: 'touch', from: window.scrollY, at: performance.now() };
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
		cancelAnimationFrame(unlock);
		root.style.removeProperty('overflow');
	};
}

