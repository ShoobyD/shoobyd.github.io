<script setup lang="ts">
/**
 * The ShoobyD mark: the unfinished tower, the favicon's own drawing (public/favicon.svg) without
 * its night tile. Four round tiers seen from a little above, a broken top, the crane still at work.
 */
withDefaults(defineProps<{ size?: number }>(), { size: 30 });
</script>

<template>
	<svg
		class="sd-brand-mark"
		:width="size"
		:height="Math.round(size * 28.6 / 26.4)"
		viewBox="2.8 1.9 26.4 28.6"
		aria-hidden="true"
		focusable="false"
	>
		<!-- the tiers, base to top -->
		<g fill="var(--sd-ochre)">
			<path d="M4.5 23Q16 24.6 27.5 23V29Q16 30.6 4.5 29Z" />
			<path d="M7 17.5Q16 19.1 25 17.5V23Q16 24.6 7 23Z" />
			<path d="M9.5 12.5Q16 14.1 22.5 12.5V17.5Q16 19.1 9.5 17.5Z" />
			<path d="M11.5 8.5V7.6L13 6.6 14.4 7.8 15.8 6 17.3 7.4 18.8 6.7 20.5 8V12.5Q16 14.1 11.5 12.5Z" />
		</g>
		<!-- windows, following each tier's curve, and the door -->
		<g fill="var(--sd-ink)">
			<rect x="6.05" y="25.09" width="1.5" height="2.52" rx=".75" />
			<rect x="10.65" y="25.47" width="1.5" height="2.52" rx=".75" />
			<rect x="19.85" y="25.47" width="1.5" height="2.52" rx=".75" />
			<rect x="24.45" y="25.09" width="1.5" height="2.52" rx=".75" />
			<path d="M14.4 29.8V27.2A1.6 1.6 0 0 1 17.6 27.2V29.8Z" />
			<rect x="8.05" y="19.44" width="1.5" height="2.31" rx=".75" />
			<rect x="11.65" y="19.82" width="1.5" height="2.31" rx=".75" />
			<rect x="15.25" y="19.95" width="1.5" height="2.31" rx=".75" />
			<rect x="18.85" y="19.82" width="1.5" height="2.31" rx=".75" />
			<rect x="22.45" y="19.44" width="1.5" height="2.31" rx=".75" />
			<rect x="10.38" y="14.35" width="1.5" height="2.1" rx=".75" />
			<rect x="13.63" y="14.75" width="1.5" height="2.1" rx=".75" />
			<rect x="16.88" y="14.75" width="1.5" height="2.1" rx=".75" />
			<rect x="20.13" y="14.35" width="1.5" height="2.1" rx=".75" />
			<rect x="13.1" y="10.3" width="1.3" height="1.68" rx=".65" />
			<rect x="17.6" y="10.3" width="1.3" height="1.68" rx=".65" />
		</g>
		<!-- limestone cornices, the ground line and the crane -->
		<g fill="none" stroke="var(--sd-limestone)" stroke-linecap="round" stroke-linejoin="round">
			<path d="M3.6 23Q16 24.6 28.4 23M6.1 17.5Q16 19.1 25.9 17.5M8.6 12.5Q16 14.1 23.4 12.5" stroke-width="1.4" />
			<path d="M3.5 29Q16 30.6 28.5 29" stroke-width="1.2" />
			<path d="M19.3 7.4V2.6H26.2M19.3 4.6L21.3 2.6M25.4 2.6V5.2" stroke-width="1.1" />
		</g>
	</svg>
</template>

<style scoped>
.sd-brand-mark {
	flex: none;
	filter: drop-shadow(0 2px 6px rgb(0 0 0 / 0.35));
}
</style>

