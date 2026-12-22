// Artifact build only (vite.artifact.config.js aliases '@dimforge/rapier3d-compat' here):
// load the Rapier physics engine from the jsDelivr CDN instead of bundling its WASM.
const URL = 'https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@' + __RAPIER__ + '/dist/rapier.mjs';

const shim = {
  async init() {
    const m = await import(/* @vite-ignore */ URL);
    const R = m.default || m;
    await R.init();
    Object.assign(shim, R);
    shim.init = async () => {};
  },
};

export default shim;
