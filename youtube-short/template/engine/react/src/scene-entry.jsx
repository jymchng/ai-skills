/* React mount + seek contract for bundled scenes.
 *
 * A scene is a React component of the timestamp `t` in seconds.  The renderer
 * never runs the animation loop: it asks for one timestamp, screenshots, and
 * asks for another.  So the contract is deliberately small and synchronous —
 *
 *     const scene = mountScene(container, SceneComponent, { duration });
 *     scene.seek(1.5);   // commit the frame for t=1.5
 *     scene.dispose();   // unmount when the renderer is finished
 *
 * and it also installs the globals the existing renderer already drives:
 * `window.__sceneSeek(t)` and `window.__sceneReady`, so a React scene is a
 * drop-in replacement for the vanilla `defineScene` runtime.
 *
 * Two rules keep frames reproducible:
 *
 * *Seek commits synchronously.*  ``flushSync`` forces React to commit the new
 * timestamp before returning, so a screenshot taken straight after ``seek``
 * cannot capture the previous frame.
 *
 * *Nothing else advances the picture.*  There is no requestAnimationFrame, no
 * ``Date.now`` and no ``Math.random`` here: every pixel is a function of the
 * timestamp the renderer asked for.
 */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";

export const SCENE_BUNDLE_VERSION = "1.0.0";

// The sample scene is exported so vite compiles it with the bundle: a template
// that is never imported would be silently unbuildable, and scene authors copy
// from this file.
export { default as SampleScene } from "./scene-sample.jsx";

function clampTime(timestamp, duration) {
  const value = Number(timestamp);
  if (!Number.isFinite(value)) {
    return 0;
  }
  if (!duration || !Number.isFinite(duration) || duration <= 0) {
    return Math.max(0, value);
  }
  return Math.min(Math.max(0, value), duration);
}

/**
 * Mount a scene component and give the renderer a synchronous seek handle.
 *
 * @param {HTMLElement} container element the scene renders into.
 * @param {Function} Component React component receiving `{ t, duration }`.
 * @param {{duration?: number}} [options] scene duration in seconds.
 * @returns {{seek: (t: number) => number, dispose: () => void, duration: number}}
 */
export function mountScene(container, Component, options = {}) {
  if (!container) {
    throw new Error("mountScene requires a container element");
  }
  const duration = Number(options.duration) || 0;
  const root = createRoot(container);
  let current = 0;

  function commit(timestamp) {
    current = clampTime(timestamp, duration);
    // Synchronous commit: the caller may screenshot as soon as seek returns.
    flushSync(() => {
      root.render(createElement(Component, { t: current, duration }));
    });
    return current;
  }

  commit(0);

  const handle = {
    duration,
    seek: commit,
    dispose: () => {
      root.unmount();
      if (globalThis.__sceneSeek === seek) {
        delete globalThis.__sceneSeek;
      }
      delete globalThis.__sceneReady;
    },
  };

  const seek = (timestamp) => handle.seek(timestamp);
  globalThis.__sceneSeek = seek;
  globalThis.__sceneReady = true;
  return handle;
}

export default { mountScene, SCENE_BUNDLE_VERSION };
