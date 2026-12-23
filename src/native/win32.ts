import type * as Koffi from "koffi";

/**
 * The few Windows calls Gangio needs, made from inside the app.
 *
 * Game detection used to start tasklist.exe every 10 seconds (about 1.4 s of
 * CPU time per run) and push to talk kept a PowerShell process open. Both are
 * a single cheap system call here.
 *
 * Everything returns undefined when the native module can't be loaded, so the
 * callers can fall back.
 */
type NativeCall = Koffi.KoffiFunc<(...args: unknown[]) => number>;
type Api = {
  systemInfo: NativeCall;
  keyState: NativeCall;
  charKey: NativeCall;
  address: (buffer: Buffer) => bigint;
};

let api: Api | null | undefined;

function load(): Api | null {
  if (api !== undefined) return api;
  api = null;
  // the offsets below are the 64-bit layout
  if (process.platform !== "win32" || process.arch === "ia32") return api;
  try {
    // copied next to the app by forge.config.ts, not bundled by Vite
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require("koffi") as typeof Koffi;
    const user32 = koffi.load("user32.dll");
    api = {
      systemInfo: koffi
        .load("ntdll.dll")
        .func("int32_t __stdcall NtQuerySystemInformation(int type, uint8_t *buffer, uint32_t size, _Out_ uint32_t *needed)"),
      keyState: user32.func("int16_t __stdcall GetAsyncKeyState(int key)"),
      charKey: user32.func("int16_t __stdcall VkKeyScanW(uint16_t character)"),
      address: (buffer) => koffi.address(buffer),
    };
  } catch (err) {
    console.warn("[win32] native calls unavailable, using fallbacks", err);
  }
  return api;
}

const PROCESS_LIST = 5;
const TOO_SMALL = 0xc0000004 | 0;
// SYSTEM_PROCESS_INFORMATION: next entry, then the name as length + pointer
const NAME_LENGTH = 56;
const NAME_POINTER = 64;

let size = 512 * 1024;

/**
 * Executable names of all running processes. Windows gathers the list on a
 * worker thread (about 20 ms), so the app itself never waits for it.
 */
export async function processNames(): Promise<string[] | undefined> {
  const win = load();
  if (!win) return undefined;
  for (let attempt = 0; attempt < 4; attempt++) {
    const buffer = Buffer.allocUnsafeSlow(size);
    const needed = [0];
    const status = await new Promise<number>((resolve, reject) =>
      win.systemInfo.async(PROCESS_LIST, buffer, size, needed, (err: Error | null, result: number) =>
        err ? reject(err) : resolve(result),
      ),
    ).catch(() => -1);
    if (status === TOO_SMALL) {
      size = needed[0] + 128 * 1024;
      continue;
    }
    return status < 0 ? undefined : readNames(buffer, win.address(buffer));
  }
  return undefined;
}

function readNames(buffer: Buffer, base: bigint): string[] {
  const names: string[] = [];
  for (let at = 0; ; ) {
    const length = buffer.readUInt16LE(at + NAME_LENGTH);
    if (length) {
      const start = Number(buffer.readBigUInt64LE(at + NAME_POINTER) - base);
      names.push(buffer.toString("utf16le", start, start + length));
    }
    const next = buffer.readUInt32LE(at);
    if (!next) return names;
    at += next;
  }
}

/** Whether keys can be read while another app has focus */
export const canReadKeys = () => load() !== null;

/** Whether a key (virtual key code) is held down right now, in any app */
export function isKeyDown(vk: number): boolean {
  const win = load();
  return win ? (win.keyState(vk) & 0x8000) !== 0 : false;
}

/**
 * Like isKeyDown, but also true for a tap that began and ended since the last
 * look, which happens when a game keeps the computer busy. Windows tells each
 * tap only once, so look at a key once per round.
 */
export function wasKeyDown(vk: number): boolean {
  const win = load();
  return win ? (win.keyState(vk) & 0x8001) !== 0 : false;
}

/** The key (virtual key code) that types a character on the current keyboard layout */
export function charKey(character: string): number | undefined {
  const code = character.toLowerCase().charCodeAt(0);
  const found = load()?.charKey(code) ?? -1;
  // the low byte is the key, the high byte the modifiers it takes
  return found === -1 ? undefined : found & 0xff;
}
