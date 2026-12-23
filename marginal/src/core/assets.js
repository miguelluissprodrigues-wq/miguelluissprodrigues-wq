/**
 * Own-file loader: `ctx.assets` (DESIGN 1.5). Paths are relative to the repository root.
 * Paths that start with `terrain/`, `tiles/` or `far/` are the ones the data manifest
 * hands out and resolve against the data root instead.
 */
const DATA_DIRS = /^(terrain|tiles|far)\//;

/** @param {string} root absolute URL of the repository root, with a trailing slash */
export function createAssets(root) {
  let dataRoot = 'data/';
  const url = (path) => new URL(DATA_DIRS.test(path) ? dataRoot + path : path, root).href;
  const get = async (path) => {
    const response = await fetch(url(path));
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return response;
  };
  return {
    /** Root-relative path of the active data root (`'data/'` or the fixture). */
    get dataRoot() {
      return dataRoot;
    },
    set dataRoot(value) {
      dataRoot = value;
    },
    /** Absolute URL of an own file. */
    url,
    /** @returns {Promise<any>} parsed JSON */
    json: async (path) => (await get(path)).json(),
    /** @returns {Promise<ArrayBuffer>} */
    bytes: async (path) => (await get(path)).arrayBuffer(),
    /** @returns {Promise<ImageBitmap>} decoded without colour conversion or premultiplication */
    bitmap: async (path) => createImageBitmap(await (await get(path)).blob(), {
      colorSpaceConversion: 'none', premultiplyAlpha: 'none',
    }),
  };
}
