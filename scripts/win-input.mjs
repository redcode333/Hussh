// Key chords through SendInput (Windows). keybd_event reaches applications but not every shell hotkey
// (Win+Ctrl+Left and Win+Ctrl+F4 are ignored); SendInput reaches all of them.
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const require = createRequire(join(resolve(import.meta.dirname, '..'), 'apps/island/package.json'));
const koffi = require('koffi');
const KEYBDINPUT = koffi.struct('KEYBDINPUT', { vk: 'uint16', scan: 'uint16', flags: 'uint32', time: 'uint32', extra: 'uintptr' });
const INPUT = koffi.struct('INPUT', { type: 'uint32', ki: KEYBDINPUT, pad: koffi.array('uint8', 8) });
const sendInput = koffi.load('user32.dll').func('uint32 __stdcall SendInput(uint32 count, INPUT *inputs, int size)');

export const VK = { WIN: 0x5b, CTRL: 0x11, D: 0x44, LEFT: 0x25, RIGHT: 0x27, F4: 0x73 };
const EXTENDED = new Set([VK.LEFT, VK.RIGHT, VK.WIN]);

function send(vk, up) {
  const flags = (up ? 2 : 0) | (EXTENDED.has(vk) ? 1 : 0);
  sendInput(1, [{ type: 1, ki: { vk, scan: 0, flags, time: 0, extra: 0 }, pad: new Array(8).fill(0) }], koffi.sizeof(INPUT));
}

/** Holds the modifiers, taps the key, lets go. */
export async function chord(mods, key) {
  for (const m of mods) { send(m, false); await sleep(80); }
  send(key, false);
  await sleep(120);
  send(key, true);
  await sleep(80);
  for (const m of [...mods].reverse()) { send(m, true); await sleep(40); }
  await sleep(900);
}
