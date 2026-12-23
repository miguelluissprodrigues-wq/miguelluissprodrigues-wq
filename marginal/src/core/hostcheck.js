/**
 * What the hosting page allows (DESIGN 9): results in `__game.host`, shown by the debug
 * overlay. `null` = not checked yet, `true` / `false` = works / refused.
 */

// A module that exports one function returning 42.
const WASM = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 127, 3, 2, 1, 0, 7, 5, 1, 1, 102, 0, 0, 10, 6, 1, 4, 0, 65, 42, 11,
]);

export function createHostCheck() {
  return {
    /** Library modules loaded through the import map (this file runs, so three has). */
    modules: true,
    rapier: null,
    wasm: null,
    json: null,
    png: null,
    clipControl: null,
    // After the first Play click:
    pointerLock: null,
    /** `document.fullscreenEnabled` at Play; replaced by the outcome of a real request. */
    fullscreen: null,
    audio: null,
    storage: null,
  };
}

/** Compile and run a tiny wasm module. */
export async function checkWasm(host) {
  try {
    const { instance } = await WebAssembly.instantiate(WASM);
    host.wasm = instance.exports.f() === 42;
  } catch {
    host.wasm = false;
  }
}

/**
 * Checks that need a user gesture; call synchronously inside the Play handler.
 * @param {object} host
 * @param {object} storage ctx.storage
 * @param {Promise<boolean>|null} lock the lock request made by the same click
 */
export function checkGesture(host, storage, lock) {
  host.storage = storage.available && storage.set('marginal.hostcheck', 1);
  storage.remove('marginal.hostcheck');
  // Not requested: Play must not throw the player into fullscreen just to test it.
  host.fullscreen = document.fullscreenEnabled === true;
  if (lock) lock.then((ok) => { host.pointerLock = ok; });
  try {
    const audio = new AudioContext();
    const done = (ok) => {
      if (host.audio === null) host.audio = ok;
      audio.close().catch(() => {});
    };
    audio.resume().then(() => done(audio.state === 'running'), () => done(false));
    setTimeout(() => done(audio.state === 'running'), 2000);
  } catch {
    host.audio = false;
  }
}
