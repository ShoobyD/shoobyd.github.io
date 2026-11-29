/**
 * Renders the favicon's raster sizes from its SVG sources, in Chrome:
 *   public/favicon.ico           16, 32 and 48 px frames (the 16 from scripts/favicon-16.svg,
 *                                drawn for that size; the others from public/favicon.svg)
 *   public/apple-touch-icon.png  180 px, the tile filling the square: iOS rounds the corners
 *                                itself and would fill transparent ones with black
 *
 * Re-run it whenever either SVG changes.
 *   node scripts/render-favicon.mjs [--chrome <path to Chrome>]
 */

import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const arg = (name, fallback) => {
	const i = process.argv.indexOf(`--${name}`);
	return i > 0 ? process.argv[i + 1] : fallback;
};
const CHROME = arg('chrome', process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe');
const ROOT = path.resolve(import.meta.dirname, '..');

const icon = fs.readFileSync(path.join(ROOT, 'public/favicon.svg'), 'utf8');
const icon16 = fs.readFileSync(path.join(ROOT, 'scripts/favicon-16.svg'), 'utf8');
/** The home-screen icon: the same drawing with the tile's corners squared. */
const touch = icon.replace(/(<rect id="tile"[^>]*?) rx="[^"]*"/, '$1');

const browser = await puppeteer.launch({ executablePath: CHROME });
const page = await browser.newPage();

/** `svg` drawn at `px` × `px` on a transparent page, as PNG bytes. */
async function render(svg, px) {
	await page.setViewport({ width: px, height: px, deviceScaleFactor: 1 });
	const src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
	await page.setContent(`<html><body style="margin:0;background:transparent"><img src="${src}" width="${px}" height="${px}" style="display:block"></body></html>`);
	await page.waitForFunction(() => document.images[0].complete);
	return Buffer.from(await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: px, height: px } }));
}

/** An ICO file holding each PNG as is (every browser reads PNG frames). */
function ico(frames) {
	const head = Buffer.alloc(6 + 16 * frames.length);
	head.writeUInt16LE(0, 0); // reserved
	head.writeUInt16LE(1, 2); // type: icon
	head.writeUInt16LE(frames.length, 4);
	let offset = head.length;
	frames.forEach(({ px, png }, i) => {
		const e = 6 + 16 * i;
		head.writeUInt8(px % 256, e); // width (0 means 256)
		head.writeUInt8(px % 256, e + 1); // height
		head.writeUInt8(0, e + 2); // no palette
		head.writeUInt8(0, e + 3); // reserved
		head.writeUInt16LE(1, e + 4); // colour planes
		head.writeUInt16LE(32, e + 6); // bits per pixel
		head.writeUInt32LE(png.length, e + 8);
		head.writeUInt32LE(offset, e + 12);
		offset += png.length;
	});
	return Buffer.concat([head, ...frames.map((f) => f.png)]);
}

const frames = [
	{ px: 16, png: await render(icon16, 16) },
	{ px: 32, png: await render(icon, 32) },
	{ px: 48, png: await render(icon, 48) },
];
fs.writeFileSync(path.join(ROOT, 'public/favicon.ico'), ico(frames));
fs.writeFileSync(path.join(ROOT, 'public/apple-touch-icon.png'), await render(touch, 180));
await browser.close();
console.log('wrote public/favicon.ico (16, 32, 48) and public/apple-touch-icon.png (180)');

