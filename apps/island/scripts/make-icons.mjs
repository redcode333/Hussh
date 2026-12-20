// Draws the app and tray icons from design/assets/owl-calm.svg. Run after the owl changes.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const appDir = resolve(import.meta.dirname, '..');
const svg = readFileSync(join(appDir, '../../design/assets/owl-calm.svg'), 'utf8');

/** Drawn at its own size each time, so that the small ones stay sharp. */
async function png(size) {
  const sized = svg.replace('<svg', `<svg width="${size}" height="${size}"`);
  const canvas = createCanvas(size, size);
  canvas.getContext('2d').drawImage(await loadImage(Buffer.from(sized)), 0, 0, size, size);
  return canvas.toBuffer('image/png');
}

const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = await Promise.all(sizes.map(png));
// An .ico is a small directory followed by the images.
const directory = Buffer.alloc(6 + 16 * sizes.length);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(sizes.length, 4);
let offset = directory.length;
sizes.forEach((size, i) => {
  const at = 6 + 16 * i;
  directory.writeUInt8(size % 256, at);
  directory.writeUInt8(size % 256, at + 1);
  directory.writeUInt16LE(1, at + 4);
  directory.writeUInt16LE(32, at + 6);
  directory.writeUInt32LE(images[i].length, at + 8);
  directory.writeUInt32LE(offset, at + 12);
  offset += images[i].length;
});
writeFileSync(join(appDir, 'build/icon.ico'), Buffer.concat([directory, ...images]));
writeFileSync(join(appDir, 'build/tray.png'), images[sizes.indexOf(32)]);
console.log('Wrote build/icon.ico and build/tray.png');
