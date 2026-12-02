/**
 * Look around the tower freely, SketchUp style. A drag with the wheel button
 * turns the camera about the point it looks at (across: around the tower; up and down: over it or
 * from below), the same drag with Shift held slides the view, and Ctrl + wheel draws it in or out
 * (the plain wheel still scrolls the climb). On a touch screen two fingers do it: dragged together
 * they turn the camera the same way, and pinched they draw it in or out. One finger stays the
 * climb's, and a two-finger gesture is taken only when both fingers start on the scene, outside the
 * game, on a page that isn't zoomed in, and before the browser has begun a scroll with it (a pinch on
 * a panel or the header still zooms the page). The view stays where it was left while looking
 * around; once the page scrolls on (or on Esc) it eases back onto the climb's own shot.
 */
import * as THREE from 'three';
import { orbitShot } from './camera-path';
import { clamp, damp } from './util';

export function createFreeLook(camera: THREE.Camera, inUi: (t: EventTarget | null) => boolean) {
	const view = { yaw: 0, pitch: 0, zoom: 1 };
	const pan = new THREE.Vector3();
	const right = new THREE.Vector3(), up = new THREE.Vector3(), center = new THREE.Vector3();
	let drag: { x: number; y: number } | null = null;
	/**
	 * Two fingers on the scene: their midpoint and spread at the last move, and whether the gesture
	 * is ours yet (it becomes ours on its first move the browser still lets us cancel).
	 */
	let pinch: { x: number; y: number; spread: number; claimed: boolean } | null = null;
	let returning = false;
	let lastProgress = NaN;
	/** The camera's distance from what it looks at, so a slide keeps pace with the pointer. */
	let distance = 30;

	const idle = () => view.yaw === 0 && view.pitch === 0 && view.zoom === 1 && pan.lengthSq() === 0;

	/** Turns the view by a pointer move of (dx, dy) px: across around the tower, down over it, up from below. */
	function turn(dx: number, dy: number) {
		view.yaw -= dx * 0.006;
		view.pitch = clamp(view.pitch + dy * 0.005, -0.5, 1.3);
	}
	/** Draws the view out by `factor` (in, below 1). */
	function zoomBy(factor: number) {
		view.zoom = clamp(view.zoom * factor, 0.25, 2.5);
		returning = false;
	}

	function onMouseDown(e: MouseEvent) {
		if (e.button !== 1 || inUi(e.target)) return;
		e.preventDefault(); // no autoscroll
		drag = { x: e.clientX, y: e.clientY };
		returning = false;
	}
	function onMouseMove(e: MouseEvent) {
		if (!drag) return;
		const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
		drag.x = e.clientX;
		drag.y = e.clientY;
		if (e.shiftKey) {
			const k = distance * 0.0012;
			right.setFromMatrixColumn(camera.matrixWorld, 0);
			up.setFromMatrixColumn(camera.matrixWorld, 1);
			pan.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
		} else {
			turn(dx, dy);
		}
	}
	function onMouseUp(e: MouseEvent) {
		if (e.button === 1) drag = null;
	}
	function onWheel(e: WheelEvent) {
		if (!e.ctrlKey || inUi(e.target)) return;
		e.preventDefault(); // not the browser's page zoom
		zoomBy(Math.exp(e.deltaY * 0.0015));
	}
	function onKey(e: KeyboardEvent) {
		if (e.key === 'Escape') returning = true;
	}

	/** The midpoint and spread of the first two touches. */
	function twoFingers(t: TouchList) {
		const a = t[0], b = t[1];
		return {
			x: (a.clientX + b.clientX) / 2,
			y: (a.clientY + b.clientY) / 2,
			spread: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
		};
	}
	function onTouchStart(e: TouchEvent) {
		pinch = null;
		if (e.touches.length !== 2) return;
		if (inUi(e.touches[0].target) || inUi(e.touches[1].target)) return;
		// the game has the screen to itself, an open dialog (a gallery, the portrait) keeps its pinch
		// for its picture, and a zoomed-in page needs two fingers to pan around
		if (document.documentElement.classList.contains('tower-game')) return;
		if (document.querySelector('dialog[open]')) return;
		if ((window.visualViewport?.scale ?? 1) > 1.01) return;
		pinch = { ...twoFingers(e.touches), claimed: false };
	}
	function onTouchMove(e: TouchEvent) {
		if (!pinch || e.touches.length !== 2) return;
		if (!pinch.claimed) {
			// the first finger already set off a scroll the browser won't give up: leave it the gesture
			if (!e.cancelable) {
				pinch = null;
				return;
			}
			pinch.claimed = true;
			returning = false;
		}
		e.preventDefault(); // neither a scroll nor the page's pinch-zoom
		const now = twoFingers(e.touches);
		turn(now.x - pinch.x, now.y - pinch.y);
		zoomBy(pinch.spread / now.spread); // fingers apart: in, together: out
		Object.assign(pinch, now);
	}
	function onTouchEnd(e: TouchEvent) {
		if (e.touches.length < 2) pinch = null;
	}

	window.addEventListener('mousedown', onMouseDown);
	window.addEventListener('mousemove', onMouseMove, { passive: true });
	window.addEventListener('mouseup', onMouseUp);
	window.addEventListener('wheel', onWheel, { passive: false });
	window.addEventListener('keydown', onKey);
	window.addEventListener('touchstart', onTouchStart, { passive: true });
	window.addEventListener('touchmove', onTouchMove, { passive: false });
	window.addEventListener('touchend', onTouchEnd, { passive: true });
	window.addEventListener('touchcancel', onTouchEnd, { passive: true });

	return {
		/** Whether two fingers rest on the scene for free look (so a tap or a strum isn't theirs). */
		get touching() {
			return pinch !== null;
		},
		/** Turns this frame's shot by the free view; `progress` is the climb's, to notice scrolling. */
		apply(shot: { pos: THREE.Vector3; look: THREE.Vector3 }, dt: number, progress: number) {
			if (!drag && !pinch?.claimed && !Number.isNaN(lastProgress) && Math.abs(progress - lastProgress) > 1e-4) returning = true;
			lastProgress = progress;
			if (returning) {
				const k = damp(2.5, dt);
				view.yaw -= view.yaw * k;
				view.pitch -= view.pitch * k;
				view.zoom += (1 - view.zoom) * k;
				pan.multiplyScalar(1 - k);
				if (Math.abs(view.yaw) + Math.abs(view.pitch) + Math.abs(view.zoom - 1) + pan.length() < 1e-3) {
					view.yaw = view.pitch = 0;
					view.zoom = 1;
					pan.set(0, 0, 0);
					returning = false;
				}
			}
			distance = shot.pos.distanceTo(shot.look);
			if (idle()) return;
			orbitShot(shot, center.copy(shot.look), view);
			shot.pos.add(pan);
			shot.look.add(pan);
			shot.pos.y = Math.max(shot.pos.y, 0.8); // never under the plain
		},
		dispose() {
			window.removeEventListener('mousedown', onMouseDown);
			window.removeEventListener('mousemove', onMouseMove);
			window.removeEventListener('mouseup', onMouseUp);
			window.removeEventListener('wheel', onWheel);
			window.removeEventListener('keydown', onKey);
			window.removeEventListener('touchstart', onTouchStart);
			window.removeEventListener('touchmove', onTouchMove);
			window.removeEventListener('touchend', onTouchEnd);
			window.removeEventListener('touchcancel', onTouchEnd);
		},
	};
}

export type FreeLook = ReturnType<typeof createFreeLook>;

