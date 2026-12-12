/*
 * Canonical scene module. Copy this file to animations/scene-NNN/animation.js
 * and replace the definition. Requirements it demonstrates:
 *
 *   - declarative definition with a fixed duration;
 *   - timeline tracks that set DOM state from an explicit timestamp;
 *   - a raster surface (2D canvas) registered with scene.addSurface(), seeked
 *     by the same timestamp as the timeline;
 *   - no Math.random, no requestAnimationFrame, no Date.now();
 *   - same timestamp -> same rendered frame.
 *
 * The other surfaces follow the same shape — register them, and the runtime's
 * single `window.__sceneSeek(t)` seeks them after the timeline tracks:
 *
 *   scene.addSurface(Shorts.svg(svgElement, { draw(svg, t) { ... } }));
 *
 *   scene.addSurface(Shorts.webgl(canvasElement, {
 *     fragment: "precision highp float; uniform float uTime; varying vec2 vUv;" +
 *               "void main() { gl_FragColor = vec4(vUv, sin(uTime), 1.0); }",
 *     uniforms: (t) => ({ uTime: t }),
 *   }));
 *
 *   const world = new THREE.Scene();
 *   scene.addSurface(Shorts.three({
 *     THREE, scene: world, camera,
 *     beforeRender(t) { mesh.rotation.z = t * 0.5; },
 *   }));
 *
 * A React scene mounts its component tree from the bundle and adopts the handle
 * instead, so both paths publish the same seek hook:
 *
 *   Shorts.adopt(mountScene(container, SampleScene, { duration }));
 *
 * If a surface loads its code asynchronously, wrap the import in
 * `Shorts.ready(promise)`: `__sceneReady` stays false until it settles, so the
 * renderer cannot screenshot an empty stage.
 */
(function (global) {
  "use strict";

  const { Scene, defineScene, progress, seeded, canvas2d } = global.Shorts;
  const quantum = global.ShortsComponents.quantum;

  defineScene("scene-template", function build() {
    const definition = {
      id: "scene-template",
      title: "Scene template",
      duration: 6.0,
      setup(scene) {
        const svg = document.getElementById("diagram");
        const canvas = document.getElementById("surface");
        const title = document.getElementById("scene-title");
        const caption = document.getElementById("scene-caption");
        const subtitle = document.getElementById("subtitle");

        const pair = quantum.entangledPair(svg, { center: { x: 540, y: 900 } });
        const textLayer = scene.layer("text");

        // A background surface: a slow field of dots whose radius is a pure
        // function of t. `seeded` replaces Math.random so the layout is fixed.
        const next = seeded(0x5eed);
        const dots = [];
        for (let index = 0; index < 90; index += 1) {
          dots.push({ x: next() * 1080, y: next() * 1920, phase: next() * Math.PI * 2 });
        }
        scene.addSurface(
          canvas2d(canvas, {
            width: 1080,
            height: 1920,
            draw(ctx, t) {
              ctx.fillStyle = "#05070f";
              ctx.fillRect(0, 0, 1080, 1920);
              for (const dot of dots) {
                const pulse = 0.5 + 0.5 * Math.sin(t * 1.4 + dot.phase);
                ctx.beginPath();
                ctx.arc(dot.x, dot.y, 3 + 8 * pulse, 0, Math.PI * 2);
                ctx.fillStyle = `rgba(78, 168, 255, ${0.10 + 0.22 * pulse})`;
                ctx.fill();
              }
            },
          })
        );

        scene.timeline.add({
          name: "pair-separation",
          order: 10,
          update(t) {
            const spread = progress(t, 0.4, 3.6, "easeInOutCubic");
            pair.update(t, spread);
          },
        });

        scene.timeline.add({
          name: "text-reveal",
          order: 20,
          update(t) {
            const enter = progress(t, 0.0, 1.0, "easeOutCubic");
            const exit = 1 - progress(t, scene.duration - 0.8, scene.duration, "easeInQuad");
            textLayer.style.opacity = String(Math.min(enter, exit));
            textLayer.style.transform = `translateY(${(1 - enter) * 40}px)`;
          },
        });

        title.textContent = definition.title;
        caption.textContent = "Declarative scene driven by the shared runtime.";
        subtitle.textContent = "";
      },
    };
    return new Scene(definition);
  });
})(typeof window !== "undefined" ? window : globalThis);
