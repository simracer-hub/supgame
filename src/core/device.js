// Device detection and the starting quality tier for "Auto" graphics.

const ua = navigator.userAgent || '';

export const isIPad =
  /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || (/Macintosh/.test(ua) && 'ontouchend' in document);
export const isIOS = isIPad || /iPhone|iPod/.test(ua);
/** A phone-sized touch screen (short side under 500 CSS px). */
export const isPhone = (navigator.maxTouchPoints > 0) && Math.min(screen.width, screen.height) < 500;
export const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
export const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

/** Best guess at the display's max refresh rate, measured over a few frames during loading. */
export async function measureRefreshRate() {
  return new Promise((resolve) => {
    const times = [];
    const tick = (t) => {
      times.push(t);
      if (times.length < 24) requestAnimationFrame(tick);
      else {
        const deltas = [];
        for (let i = 4; i < times.length; i++) deltas.push(times[i] - times[i - 1]);
        deltas.sort((a, b) => a - b);
        const median = deltas[deltas.length >> 1] || 16.7;
        resolve(median < 10 ? 120 : 60);
      }
    };
    requestAnimationFrame(tick);
  });
}

/**
 * Choose a starting tier from the GPU string. Safari reports "Apple GPU" for every
 * iPad, so for iPads we use the screen size and core count as a rough proxy and let
 * the runtime governor step down if the frame rate is not held.
 */
export function pickAutoTier(gl) {
  let gpu = '';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  } catch {
    /* ignore */
  }
  gpu = String(gpu || '');
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;

  if (isIOS) {
    // Newer iPads (M-series / A15+) expose 6+ logical cores to Safari.
    if (cores >= 6) return { tier: 'medium', gpu };
    return { tier: 'low', gpu };
  }
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return { tier: 'low', gpu };
  if (/intel|mali|adreno [1-5]|powervr/i.test(gpu) || mem <= 2) return { tier: 'medium', gpu };
  // phones run hot and throttle: start them on medium (the governor still adapts)
  if (isPhone) return { tier: 'medium', gpu };
  return { tier: 'high', gpu };
}
