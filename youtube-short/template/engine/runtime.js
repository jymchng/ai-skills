/*
 * make_youtube_short — deterministic scene runtime.
 *
 * A scene is a pure function of a timestamp: the renderer seeks it to t,
 * screenshots, seeks to the next t. Nothing here may depend on
 * requestAnimationFrame, wall-clock time, Math.random or unmanaged CSS
 * animation timing, because that is what makes frame capture reproducible.
 *
 * One seam drives every drawing technology
 * ---------------------------------------
 * A scene may draw in five ways, and all five answer the same question —
 * "render the frame for timestamp t":
 *
 *   declarative  defineScene(...) + timeline tracks (DOM/SVG by attribute)
 *   canvas2d     Shorts.canvas2d(canvas, { draw(ctx, t, size) })
 *   svg          Shorts.svg(svgElement, { draw(svg, t) })
 *   webgl        Shorts.webgl(canvas, { fragment, uniforms(t) })   GLSL shaders
 *   three        Shorts.three({ THREE, scene, camera, beforeRender(t) })
 *   react        Shorts.adopt(mountScene(...))  — handle from the React bundle
 *
 * Each of those produces a *surface*: an object with `seek(t)`, an optional
 * `dispose()` and an optional `duration`. Surfaces are collected in
 * `mounted` and driven, in registration order, by the single global hook
 * `window.__sceneSeek(t)`. A scene therefore never owns a clock, and a page
 * that mixes a declarative timeline with a WebGL shader and a React subtree
 * still has exactly one seek contract.
 *
 * Readiness is one flag, `window.__sceneReady`, and it is only set when nothing
 * is still loading: a scene that dynamically imports a module calls
 * `Shorts.ready(promise)` and the flag stays false until that promise settles.
 *
 * Lifecycle: initialize() -> (update(t) -> render())* -> destroy().
 */
(function (global) {
  "use strict";

  const EASINGS = {
    linear: (t) => t,
    easeInQuad: (t) => t * t,
    easeOutQuad: (t) => t * (2 - t),
    easeInOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
    easeOutCubic: (t) => 1 - Math.pow(1 - t, 3),
    easeInOutCubic: (t) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
    easeOutBack: (t) => 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2),
  };

  /** Deterministic pseudo-random source: same seed -> same sequence. */
  function seeded(seed) {
    let state = (seed >>> 0) || 0x9e3779b9;
    return function next() {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      state >>>= 0;
      return state / 0xffffffff;
    };
  }

  /** Clamp *value* into [low, high]. */
  function clamp(value, low, high) {
    return Math.min(high, Math.max(low, value));
  }

  /** Normalised progress of *t* inside [start, end], eased by *easing*. */
  function progress(t, start, end, easing) {
    if (end <= start) {
      return t >= end ? 1 : 0;
    }
    const raw = clamp((t - start) / (end - start), 0, 1);
    return (EASINGS[easing] || EASINGS.linear)(raw);
  }

  /* ------------------------------------------------------------------ surfaces */

  /**
   * Validate and return a surface handle.
   *
   * A surface is anything with `seek(t)`; `dispose()` and `duration` are
   * optional. Accepting a plain object is what lets the React bundle hand its
   * own mount handle straight to the runtime without the runtime knowing
   * anything about React.
   */
  function adapt(handle) {
    if (!handle || typeof handle.seek !== "function") {
      throw new Error(
        "a surface needs a seek(t) function; got " +
          (handle === null ? "null" : typeof handle)
      );
    }
    return handle;
  }

  /**
   * A 2D canvas surface.
   *
   * ``draw(ctx, t, size)`` runs on every seek and is the only thing that may
   * touch the context: the surface clears the canvas first so a frame is a pure
   * function of *t* rather than an accumulation of every frame drawn before it.
   *
   * @param {HTMLCanvasElement} element canvas to draw into.
   * @param {{draw: Function, width?: number, height?: number}} options
   */
  function canvas2d(element, options) {
    const opts = options || {};
    if (!element || typeof element.getContext !== "function") {
      throw new Error("canvas2d() needs a <canvas> element");
    }
    if (typeof opts.draw !== "function") {
      throw new Error("canvas2d() needs a draw(ctx, t, size) function");
    }
    const context = element.getContext("2d");
    if (!context) {
      throw new Error("canvas2d() needs a canvas with a 2D context");
    }
    const width = Number(opts.width) || 1080;
    const height = Number(opts.height) || 1920;
    // Attribute size, not CSS size: the renderer screenshots pixels, and a
    // stretched canvas is a blurred frame.
    element.width = width;
    element.height = height;
    return {
      kind: "canvas2d",
      // Declared, not inferred: the runtime clamps every seek to the longest
      // duration any surface claims, so a surface must state its own.
      duration: Number(opts.duration) || 0,
      context: context,
      seek(t) {
        const seconds = Number(t) || 0;
        context.save();
        context.clearRect(0, 0, width, height);
        opts.draw(context, seconds, { width: width, height: height });
        context.restore();
        return seconds;
      },
      dispose() {},
    };
  }

  /**
   * An SVG surface: ``draw(svg, t)`` mutates attributes of an existing <svg>.
   *
   * Use it when a diagram is declarative markup rather than pixels; the
   * alternatives are `canvas2d` (raster) and `webgl`/`three` (GPU).
   *
   * @param {SVGElement} element root <svg> the scene owns.
   * @param {{draw: Function}} options
   */
  function svg(element, options) {
    const opts = options || {};
    if (!element) {
      throw new Error("svg() needs an <svg> element");
    }
    if (typeof opts.draw !== "function") {
      throw new Error("svg() needs a draw(svg, t) function");
    }
    return {
      kind: "svg",
      duration: Number(opts.duration) || 0,
      seek(t) {
        const seconds = Number(t) || 0;
        opts.draw(element, seconds);
        return seconds;
      },
      dispose() {},
    };
  }

  //: Vertex shader used when a scene only supplies a fragment shader. It covers
  //: the whole viewport with one quad, so `vUv` spans 0..1 exactly.
  const FULLSCREEN_VERTEX = [
    "attribute vec2 aPosition;",
    "uniform vec2 uResolution;",
    "varying vec2 vUv;",
    "void main() {",
    "  vUv = aPosition * 0.5 + 0.5;",
    "  gl_Position = vec4(aPosition, 0.0, 1.0);",
    "}",
  ].join("\n");

  /** Infer a uniform type from the shape of its value. */
  function inferUniformType(value) {
    if (Array.isArray(value) || ArrayBuffer.isView(value)) {
      if (value.length === 2) return "vec2";
      if (value.length === 3) return "vec3";
      if (value.length === 4) return "vec4";
      throw new Error(
        "a uniform vector must have 2, 3 or 4 components; got " + value.length
      );
    }
    return "float";
  }

  function compileShader(gl, type, source, label) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || "no compiler log";
      gl.deleteShader(shader);
      // Loud, not silent: a shader that fails to compile draws nothing, and a
      // blank frame would otherwise be captured as if it were the design.
      throw new Error(label + " shader failed to compile: " + log);
    }
    return shader;
  }

  /**
   * A raw WebGL/GLSL surface.
   *
   * The program, its attribute buffer and every uniform location are created
   * once; `seek(t)` only sets uniforms and draws one frame. Uniforms come from a
   * static object or a `uniforms(t)` callback, and any value may be
   * `{ type, value }` to pick the setter explicitly (float, int, vec2..vec4).
   *
   * A uniform name the linked program does not declare is an error rather than
   * a no-op: the classic shader bug is a misspelt uniform that animates nothing.
   *
   * @param {HTMLCanvasElement} element canvas to draw into.
   * @param {{fragment: string, vertex?: string, uniforms?: object|Function,
   *          width?: number, height?: number}} options
   */
  function webgl(element, options) {
    const opts = options || {};
    if (!element || typeof element.getContext !== "function") {
      throw new Error("webgl() needs a <canvas> element");
    }
    if (typeof opts.fragment !== "string" || !opts.fragment.trim()) {
      throw new Error("webgl() needs a fragment shader source string");
    }
    const gl = element.getContext("webgl2") || element.getContext("webgl");
    if (!gl) {
      throw new Error("webgl() needs a canvas with a WebGL context");
    }
    const width = Number(opts.width) || 1080;
    const height = Number(opts.height) || 1920;
    element.width = width;
    element.height = height;

    const program = gl.createProgram();
    gl.attachShader(
      program,
      compileShader(gl, gl.VERTEX_SHADER, opts.vertex || FULLSCREEN_VERTEX, "vertex")
    );
    gl.attachShader(program, compileShader(gl, gl.FRAGMENT_SHADER, opts.fragment, "fragment"));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(
        "webgl program failed to link: " + (gl.getProgramInfoLog(program) || "no linker log")
      );
    }
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const position = gl.getAttribLocation(program, "aPosition");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.viewport(0, 0, width, height);

    const declared = typeof opts.uniforms === "function" ? opts.uniforms(0) || {} : opts.uniforms || {};
    const setters = {};
    for (const name of Object.keys(declared)) {
      const location = gl.getUniformLocation(program, name);
      if (!location) {
        throw new Error("webgl uniform " + name + " is not declared by the linked program");
      }
      setters[name] = location;
    }

    function apply(t) {
      const values = typeof opts.uniforms === "function" ? opts.uniforms(t) || {} : declared;
      for (const name of Object.keys(values)) {
        const location = setters[name];
        if (!location) {
          throw new Error("webgl uniform " + name + " was not declared at construction time");
        }
        const raw = values[name];
        const explicit = raw !== null && typeof raw === "object" && !Array.isArray(raw) && !ArrayBuffer.isView(raw);
        const type = explicit ? raw.type || inferUniformType(raw.value) : inferUniformType(raw);
        const value = explicit ? raw.value : raw;
        if (type === "int") {
          gl.uniform1i(location, value);
        } else if (type === "float") {
          gl.uniform1f(location, value);
        } else if (type === "vec2") {
          gl.uniform2fv(location, value);
        } else if (type === "vec3") {
          gl.uniform3fv(location, value);
        } else if (type === "vec4") {
          gl.uniform4fv(location, value);
        } else {
          throw new Error("unknown uniform type " + type + " for " + name);
        }
      }
    }

    apply(0);
    return {
      kind: "webgl",
      duration: Number(opts.duration) || 0,
      gl: gl,
      program: program,
      seek(t) {
        const seconds = Number(t) || 0;
        apply(seconds);
        // One draw call per sought frame: no loop, no accumulation.
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        return seconds;
      },
      dispose() {
        gl.deleteProgram(program);
        gl.deleteBuffer(buffer);
      },
    };
  }

  /**
   * A Three.js surface driven synchronously by the timestamp.
   *
   * `renderer.setAnimationLoop(null)` is load bearing: an autonomous loop would
   * make the pixels depend on when the screenshot happens to land. `seek(t)`
   * calls `beforeRender(t, { THREE, scene, camera, renderer })` once and then
   * renders exactly one frame, so the same t draws the same pixels.
   *
   * React scenes normally use `@react-three/fiber` with `frameloop="never"`
   * instead of this; both end up as surfaces behind one `__sceneSeek`.
   *
   * @param {{THREE: object, scene: object, camera: object,
   *          beforeRender?: Function, width?: number, height?: number}} options
   */
  function three(options) {
    const opts = options || {};
    const THREE = opts.THREE || global.THREE;
    if (!THREE) {
      throw new Error("three() needs the THREE namespace: pass { THREE } from the bundle");
    }
    if (!opts.scene || !opts.camera) {
      throw new Error("three() needs { scene, camera } to render");
    }
    const width = Number(opts.width) || 1080;
    const height = Number(opts.height) || 1920;
    const renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: false,
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    if (typeof renderer.setAnimationLoop === "function") {
      renderer.setAnimationLoop(null);
    }
    return {
      kind: "three",
      duration: Number(opts.duration) || 0,
      renderer: renderer,
      scene: opts.scene,
      camera: opts.camera,
      seek(t) {
        const seconds = Number(t) || 0;
        if (typeof opts.beforeRender === "function") {
          opts.beforeRender(seconds, {
            THREE: THREE,
            scene: opts.scene,
            camera: opts.camera,
            renderer: renderer,
          });
        }
        renderer.render(opts.scene, opts.camera);
        return seconds;
      },
      dispose() {
        if (typeof renderer.dispose === "function") {
          renderer.dispose();
        }
      },
    };
  }

  /** Central, seekable animation timeline. */
  class Timeline {
    constructor(duration, fps) {
      this.duration = Math.max(0, Number(duration) || 0);
      this.fps = Number(fps) || 30;
      this.tracks = [];
    }

    /** Register one track: { name, layers, update(t, scene) }. */
    add(track) {
      if (!track || typeof track.update !== "function") {
        throw new Error("a timeline track needs an update(t, scene) function");
      }
      this.tracks.push(track);
      this.tracks.sort((a, b) => (a.order || 0) - (b.order || 0));
      return track;
    }

    /** Total frames this timeline is expected to produce. */
    get frameCount() {
      return Math.round(this.duration * this.fps);
    }

    /** Seek every registered track to *seconds* and render the result. */
    seekTo(seconds, scene) {
      const t = clamp(Number(seconds) || 0, 0, this.duration);
      for (const track of this.tracks) {
        track.update(t, scene);
      }
      return t;
    }
  }

  /** Reusable scene abstraction with deterministic state at any timestamp. */
  class Scene {
    constructor(definition) {
      if (!definition || !definition.id) {
        throw new Error("a scene definition needs an id");
      }
      this.definition = definition;
      this.id = definition.id;
      // A Scene is itself a surface (it has seek/update), so the runtime can
      // adopt it like any other mount and still report what it draws with.
      this.kind = "declarative";
      this.duration = Number(definition.duration) || 0;
      this.root = null;
      this.timeline = new Timeline(this.duration, 30);
      this.layers = new Map();
      this.surfaces = [];
    }

    /** Attach the scene to its DOM root and prepare every layer. */
    initialize(root) {
      this.root = root || document.getElementById("scene");
      if (!this.root) {
        throw new Error(`scene ${this.id} has no #scene root element`);
      }
      this.root.setAttribute("data-scene-id", this.id);
      for (const layer of this.root.querySelectorAll("[data-layer]")) {
        this.layers.set(layer.getAttribute("data-layer"), layer);
      }
      if (typeof this.definition.setup === "function") {
        this.definition.setup(this);
      }
      return this;
    }

    /** Return one layer by name, or null. */
    layer(name) {
      return this.layers.get(name) || null;
    }

    /**
     * Register a drawing surface owned by this scene.
     *
     * The scene seeks it on every `update(t)`, in registration order and after
     * the timeline tracks, so a surface may read DOM state the tracks just
     * committed. `canvas2d`, `svg`, `webgl` and `three` all return a surface.
     */
    addSurface(handle) {
      const surface = adapt(handle);
      this.surfaces.push(surface);
      surface.seek(0);
      return surface;
    }

    /** Seek the timeline to an absolute timestamp. */
    update(seconds) {
      const t = this.timeline.seekTo(seconds, this);
      for (const surface of this.surfaces) {
        surface.seek(t);
      }
      return t;
    }

    /** Alias for `update`, so a Scene is itself a valid surface to adopt. */
    seek(seconds) {
      return this.update(seconds);
    }

    /** Reflow once so measured geometry is committed before capture. */
    render() {
      if (this.root) {
        void this.root.getBoundingClientRect();
      }
    }

    /** Release resources so long renders do not leak. */
    destroy() {
      for (const surface of this.surfaces) {
        if (typeof surface.dispose === "function") {
          surface.dispose();
        }
      }
      this.surfaces.length = 0;
      this.timeline.tracks.length = 0;
      this.layers.clear();
      this.root = null;
    }
  }

  const registry = new Map();

  /** Register a scene factory so the renderer can find it by id. */
  function defineScene(id, factory) {
    if (!id || typeof factory !== "function") {
      throw new Error("defineScene(id, factory) needs both arguments");
    }
    registry.set(id, factory);
  }

  /** Instantiate a registered scene. */
  function createScene(id) {
    const factory = registry.get(id);
    if (!factory) {
      throw new Error(`scene ${id} is not registered`);
    }
    return factory();
  }

  /* ---------------------------------------------------- one seek, one readiness */

  //: Every surface the page drives, in registration order.
  const mounted = [];

  //: Async work the page promised to finish before it counts as ready.
  let pending = 0;

  //: The live declarative scene, if the page has one.
  let active = null;

  /** Scene duration declared by the page, or 0 when it declares none. */
  function pageDuration() {
    if (typeof document === "undefined" || !document.documentElement) {
      return 0;
    }
    const data = document.documentElement.dataset || {};
    const declared = Number(data.sceneDuration);
    if (Number.isFinite(declared) && declared > 0) {
      return declared;
    }
    const root = typeof document.getElementById === "function" ? document.getElementById("scene") : null;
    const own = root ? Number(root.getAttribute("data-scene-duration")) : 0;
    return Number.isFinite(own) && own > 0 ? own : 0;
  }

  /** Longest duration any surface declares, falling back to the page. */
  function totalDuration() {
    let declared = 0;
    for (const handle of mounted) {
      const value = Number(handle.duration);
      if (Number.isFinite(value) && value > declared) {
        declared = value;
      }
    }
    return declared || pageDuration();
  }

  /**
   * Publish the two globals the renderer drives.
   *
   * `__sceneSeek(t)` is the whole contract: it clamps *t* to the scene duration
   * and seeks every mounted surface. `__sceneReady` is set only when nothing is
   * still loading, so a scene that awaits an import cannot be captured blank.
   */
  function publish() {
    const duration = totalDuration();
    global.__sceneSeek = function seek(seconds) {
      const value = Number(seconds) || 0;
      const t = duration > 0 ? clamp(value, 0, duration) : Math.max(0, value);
      for (const handle of mounted) {
        handle.seek(t);
      }
      return t;
    };
    if (duration > 0) {
      global.__sceneDuration = duration;
    }
    // Report what the page actually drives, including the surfaces a
    // declarative scene owns, so a diagnostic can tell a blank canvas from a
    // scene that never registered one.
    const kinds = [];
    for (const handle of mounted) {
      kinds.push(handle.kind || "custom");
      if (Array.isArray(handle.surfaces)) {
        for (const inner of handle.surfaces) {
          kinds.push(inner.kind || "custom");
        }
      }
    }
    global.__sceneSurfaceKinds = kinds;
    if (pending === 0) {
      global.__sceneReady = true;
    }
  }

  /**
   * Adopt an externally mounted surface — a React root, a second canvas, a
   * Three.js world owned by another module — into the page's seek contract.
   *
   * Adopt the object the React bundle's `mountScene` returns instead of letting
   * two `__sceneSeek` implementations fight over the global.
   */
  function adopt(handle) {
    const surface = adapt(handle);
    mounted.push(surface);
    surface.seek(0);
    publish();
    return surface;
  }

  /**
   * Keep `__sceneReady` false until *work* settles.
   *
   * A React or Three.js scene often loads its code asynchronously; without this
   * the renderer would screenshot an empty page and call it a frame.
   */
  function ready(work) {
    pending += 1;
    global.__sceneReady = false;
    const settle = () => {
      pending = Math.max(0, pending - 1);
      if (pending === 0) {
        publish();
      }
    };
    return Promise.resolve(work).then(
      (value) => {
        settle();
        return value;
      },
      (error) => {
        settle();
        throw error;
      }
    );
  }

  const Shorts = {
    EASINGS,
    Timeline,
    Scene,
    defineScene,
    createScene,
    progress,
    clamp,
    seeded,
    adapt,
    canvas2d,
    svg,
    webgl,
    three,
    adopt,
    ready,
    bootstrap,
    surfaces: () => mounted.slice(),
    duration: totalDuration,
  };

  /**
   * Instantiate the scene declared by the page and publish the seek hooks the
   * renderer drives. The renderer never waits on browser playback: it calls
   * ``window.__sceneSeek(t)`` and only then screenshots, so the same timestamp
   * always produces the same pixels.
   *
   * The declarative scene becomes just another surface, which is what lets a
   * page adopt additional mounts (React, WebGL, Three.js) without a second
   * contract.
   */
  function bootstrap(options) {
    const opts = options || {};
    const root = opts.root || document.getElementById("scene");
    if (!root) {
      throw new Error("the page has no #scene root element to bootstrap");
    }
    const sceneId = opts.id || root.getAttribute("data-scene-id");
    if (!sceneId) {
      throw new Error("#scene needs a data-scene-id naming a registered scene");
    }
    if (active) {
      active.destroy();
      active = null;
    }
    const scene = createScene(sceneId);
    scene.initialize(root);
    scene.update(0);
    scene.render();
    active = scene;
    mounted.length = 0;
    adopt(scene);
    global.__sceneDuration = scene.duration;
    publish();
    return scene;
  }

  /** Tear the active scene down so long renders do not leak. */
  function shutdown() {
    for (const handle of mounted) {
      if (typeof handle.dispose === "function") {
        handle.dispose();
      }
    }
    mounted.length = 0;
    if (active) {
      active.destroy();
      active = null;
    }
    pending = 0;
    global.__sceneReady = false;
  }

  Shorts.shutdown = shutdown;

  global.Shorts = Shorts;
  if (typeof document !== "undefined") {
    const start = function () {
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start, { once: true });
        return;
      }
      const root = document.getElementById("scene");
      const declared = root ? root.getAttribute("data-scene-id") : "";
      if (!declared || !registry.has(declared)) {
        // The page mounts its own surfaces (the React template adopts a mount),
        // so there is no declarative scene to instantiate.
        return;
      }
      bootstrap();
    };
    start();
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = Shorts;
  }
})(typeof window !== "undefined" ? window : globalThis);
