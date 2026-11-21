<script setup lang="ts">
/**
 * The 3D Tower of Babel: one progressive-enhancement island over the home page.
 * Mounted with `client:only`, so without JavaScript nothing of it exists. Once the page has
 * painted it checks the visitor can take it (WebGL 2, no reduced-motion preference, no
 * Save-Data), and only then downloads the scene and Three.js as a separate chunk. Without it, or
 * on any failure on the way (no GPU, a failed download), the page climbs over the still picture
 * instead (./still-climb.ts).
 *
 * A lost GPU context brings the tower back once (see `gpu` below): without shadows when it came
 * early with them on, as it was otherwise. A further loss leaves the still picture.
 *
 * While the scene is live it also mounts game mode's UI (TowerGame), handing it the scene handle.
 *
 * Debug: `?no3d` keeps the still climb, `?noshadow` renders the whole visit without shadows,
 * `?why3d` shows why the visitor got the live tower or the still picture (./why3d.ts).
 */
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { endLoading } from './mode';
import { createStillClimb, type StillClimb } from './still-climb';
import * as why3d from './why3d';
import TowerGame from './TowerGame.vue';
import type { GameCopy } from '../../i18n/home';
import { usePageLang } from '../../i18n/page-lang';
import type { Lang } from '../../i18n/ui';
import type { DoorSpec, PortraitSpec, TowerHandle } from './scene';

const props = defineProps<{
	/** Tier ids in climbing order (sections `#tier-<id>`). */
	tiers: string[];
	/** One doorway per project card, in card order. */
	doors: DoorSpec[];
	/** The self-portrait hung beside the strings on the making tier. */
	portrait: PortraitSpec;
	/** The page's language when it was rendered. */
	lang: Lang;
	/**
	 * Game mode's copy (HUD, game-over card, toast, toggle labels), for both languages: the game
	 * shows the page's, and follows a language switch in place.
	 */
	game: Record<Lang, GameCopy>;
}>();

const pageLang = usePageLang(props.lang);
const gameCopy = computed(() => props.game[pageLang.value]);

const canvas = ref<HTMLCanvasElement | null>(null);
/** Bumped after a teardown so a restart gets a fresh canvas (and a fresh GL context). */
const generation = ref(0);
/** The live scene, for game mode's UI; null while there is none (the still climb, teardown). */
const live = shallowRef<TowerHandle | null>(null);
const gameUi = ref<InstanceType<typeof TowerGame> | null>(null);

let handle: TowerHandle | null = null;
let starting = false;
let alive = true;
let motion: MediaQueryList | null = null;

/** A loss this soon after the tower went live, with shadows on, is taken for the shadow bug below. */
const EARLY_LOSS_MS = 3000;

/**
 * This visit's answer to a lost GPU context; nothing is kept between visits, so every visit
 * starts with shadows. Some GPUs (the Pixel 10's PowerVR D-Series) lose the context on the first
 * frame drawn with shadows, a driver bug: a loss on the way up or within EARLY_LOSS_MS of going
 * live, with shadows on, brings the tower straight back without them. Any other loss brings it
 * back as it was. One comeback a visit: a further loss leaves the still picture (Chrome blocks a
 * site's WebGL after two losses within two minutes, so trying again would not help anyway).
 */
const gpu = {
	shadows: !new URLSearchParams(location.search).has('noshadow'),
	/** When the tower went live (performance.now()); 0 while it is on the way up. */
	liveAt: 0,
	cameBack: false,
	gaveUp: false,
};

/**
 * Decides what a lost context leads to, by the rules on `gpu`, and reports it to ?why3d. True
 * when the tower comes back.
 */
function lostContext() {
	if (gpu.cameBack) {
		gpu.gaveUp = true;
		return false;
	}
	gpu.cameBack = true;
	const after = gpu.liveAt ? `${((performance.now() - gpu.liveAt) / 1000).toFixed(1)}s after going live` : 'on the way up';
	const early = gpu.shadows && (!gpu.liveAt || performance.now() - gpu.liveAt < EARLY_LOSS_MS);
	if (early) gpu.shadows = false;
	why3d.outcome(`the GPU context was lost ${after}: ${early ? 'back without shadows for this visit' : 'back as it was, once'}`);
	return true;
}

function hasWebGL2() {
	try {
		const gl = document.createElement('canvas').getContext('webgl2');
		gl?.getExtension('WEBGL_lose_context')?.loseContext();
		return !!gl;
	} catch {
		return false;
	}
}

/** What keeps the live tower off for this visitor, or null when nothing does. */
function blocker() {
	if (gpu.gaveUp) return 'the GPU context was lost again after coming back';
	if (motion?.matches) return 'reduced motion';
	if (new URLSearchParams(location.search).has('no3d')) return '?no3d';
	const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
	if (connection?.saveData) return 'Save-Data';
	return null;
}

/** Resolves once the page has painted and the main thread has a quiet moment. */
function afterFirstPaint() {
	return new Promise<void>((resolve) => {
		requestAnimationFrame(() =>
			requestAnimationFrame(() => {
				if ('requestIdleCallback' in window) window.requestIdleCallback(() => resolve(), { timeout: 1500 });
				else setTimeout(resolve, 200);
			}),
		);
	});
}

/**
 * Without the live tower the page still climbs, over the still picture (../home/StaticTower.astro):
 * the same panels, sheets, keys and stops. It runs whenever there is no scene, and hands the page
 * over to one as it activates.
 */
let still: StillClimb | null = null;
function goStill() {
	if (!alive || handle || still) return;
	still = createStillClimb({ tiers: props.tiers, projects: props.doors });
}
function stopStill() {
	still?.dispose();
	still = null;
}

/**
 * Every way out of start() lifts the full-screen loader (TowerLoader): on success the scene has
 * already switched the root to `html.webgl`, so the loader fades out over the live tower; on any
 * bail-out it fades out over the still climb.
 */
async function start() {
	// a start already in flight owns the loader; it lifts it when it finishes
	if (handle || starting) return;
	const off = blocker() ?? (hasWebGL2() ? null : 'no WebGL 2');
	if (off) {
		why3d.outcome(`still picture: ${off}`);
		goStill();
		endLoading();
		return;
	}
	starting = true;
	gpu.liveAt = 0;
	// a context lost while the scene is still being built: this start finishes first, then decides
	let lostOnTheWay = false;
	let comeBack = false;
	try {
		await afterFirstPaint();
		const { createTowerScene } = await import('./scene');
		if (!alive || blocker() || !canvas.value) return;
		handle = await createTowerScene({
			canvas: canvas.value,
			tiers: props.tiers,
			doors: props.doors,
			portrait: props.portrait,
			shadows: gpu.shadows,
			onLost() {
				const again = lostContext();
				if (starting) {
					lostOnTheWay = true;
					comeBack = again;
				} else if (again) {
					// the still climb holds the page until the new scene takes it over again
					teardown();
					start();
				} else stop();
			},
			// the still climb lets go of the page (the same climb) as the scene takes it over
			onActivate: () => stopStill(),
		});
		if (lostOnTheWay) teardown();
		else if (!alive || blocker()) stop();
		else {
			live.value = markRaw(handle);
			gpu.liveAt = performance.now();
		}
	} catch (err) {
		console.warn('tower: staying on the still picture', err);
		stop();
	} finally {
		starting = false;
		// whatever went wrong on the way, the page climbs without it
		if (!handle) goStill();
		if (comeBack && alive) start();
		else why3d.outcome(handle ? `live 3D${gpu.shadows ? '' : ', without shadows'}` : `still picture: ${blocker() ?? 'the start failed (see above)'}`);
		endLoading();
	}
}

/** Takes the scene down and hands the page to the still climb. */
function teardown() {
	if (!handle) return;
	// leave game mode (page classes, inert, focus) before the scene it runs in goes away
	gameUi.value?.shutdown();
	live.value = null;
	handle.dispose();
	handle = null;
	generation.value++;
	goStill();
}

function stop() {
	if (!handle) return;
	teardown();
	why3d.outcome(`still picture: ${blocker() ?? 'the tower stopped'}`);
}

// turning reduced motion on mid-visit drops back to the still climb; turning it off brings the live tower back
async function onMotionChange() {
	if (motion?.matches) stop();
	else {
		await nextTick();
		start();
	}
}

onMounted(() => {
	motion = window.matchMedia('(prefers-reduced-motion: reduce)');
	motion.addEventListener('change', onMotionChange);
	why3d.begin();
	start();
});

onBeforeUnmount(() => {
	alive = false;
	motion?.removeEventListener('change', onMotionChange);
	stop();
	stopStill();
});
</script>

<template>
	<canvas :key="generation" ref="canvas" class="tower-canvas" aria-hidden="true" />
	<div class="tower-veil tower-veil--vignette" aria-hidden="true" />
	<div class="tower-veil tower-veil--grain" aria-hidden="true" />
	<TowerGame v-if="live" ref="gameUi" :tower="live" :copy="gameCopy" />
</template>

<style scoped>
/*
 * The canvas sits fixed behind the content (z-index 0, before the tiers in document order, so
 * every later positioned element paints over it). It stays transparent until the scene has
 * rendered its first frames and the root switches to `html.webgl`, then fades in over the sky.
 */
.tower-canvas,
.tower-veil {
	position: fixed;
	inset: 0;
	z-index: 0;
	inline-size: 100%;
	block-size: 100%;
	pointer-events: none;
	opacity: 0;
	transition: opacity 1.2s var(--sd-ease);
}

.tower-canvas {
	display: block;
}

html.webgl .tower-canvas {
	opacity: 1;
}

/* a soft vignette and a film of grain, so the render reads as painted rather than computed */
.tower-veil--vignette {
	background: radial-gradient(120% 90% at 50% 45%, transparent 55%, rgb(20 17 14 / 0.38) 100%);
}

.tower-veil--grain {
	mix-blend-mode: overlay;
	background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 1 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>");
}

html.webgl .tower-veil--vignette {
	opacity: 1;
}

html.webgl .tower-veil--grain {
	opacity: 0.09;
}
</style>

