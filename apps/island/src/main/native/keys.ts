/**
 * Keys and buttons on Windows. Only the state of Ctrl, V, Shift and Insert is
 * asked for while a sensitive copy is held, and of the mouse buttons to notice a
 * drag over the island. Nothing is hooked or logged.
 */
import { createRequire } from 'node:module';

const LEFT = 0x01;
const RIGHT = 0x02;
const SHIFT = 0x10;
const CONTROL = 0x11;
const INSERT = 0x2d;
const V = 0x56;
const KEY_UP = 2;

export interface Keys {
  modifierDown(): boolean;
  pasteDown(): boolean;
  /** A mouse button is held, as it is while something is being dragged. */
  mouseDown(): boolean;
  /** Bring a window to the front; true when it is there. */
  activate(window: number): Promise<boolean>;
  sendPaste(): void;
}

/** Null where it cannot be done; the swap then counts as the paste. */
export function loadKeys(): Keys | null {
  if (process.platform !== 'win32') return null;
  try {
    const koffi = createRequire(import.meta.url)('koffi') as typeof import('koffi');
    const user32 = koffi.load('user32.dll');
    const getKey = user32.func('short __stdcall GetAsyncKeyState(int key)') as (key: number) => number;
    const setFront = user32.func('bool __stdcall SetForegroundWindow(intptr window)') as (window: number) => boolean;
    const getFront = user32.func('intptr __stdcall GetForegroundWindow()') as () => number | bigint;
    const press = user32.func('void __stdcall keybd_event(uint8 key, uint8 scan, uint32 flags, uintptr extra)') as (
      key: number, scan: number, flags: number, extra: number,
    ) => void;
    const down = (key: number): boolean => (getKey(key) & 0x8000) !== 0;

    return {
      modifierDown: () => down(CONTROL) || down(SHIFT),
      pasteDown: () => (down(CONTROL) && down(V)) || (down(SHIFT) && down(INSERT)),
      // Either button, for those who have swapped them.
      mouseDown: () => down(LEFT) || down(RIGHT),
      async activate(window) {
        setFront(window);
        await new Promise((done) => setTimeout(done, 80));
        return Number(getFront()) === window;
      },
      sendPaste() {
        press(CONTROL, 0, 0, 0);
        press(V, 0, 0, 0);
        press(V, 0, KEY_UP, 0);
        press(CONTROL, 0, KEY_UP, 0);
      },
    };
  } catch (error) {
    console.error('Paste keys are not available', error);
    return null;
  }
}
