/* Sample React + Three.js + shader scene.
 *
 * It exists to prove the bundled path end to end: React state, a Three.js
 * renderer and a fragment shader all driven by the single timestamp the
 * renderer passes in.
 *
 * ``frameloop="never"`` is the important line — the canvas never runs its own
 * loop, so a frame changes only when this component asks for one.  The uniform
 * is updated and the frame is drawn in a layout effect, which React flushes
 * synchronously during the commit that ``seek`` triggers, so the pixels are
 * final before ``seek`` returns.  No requestAnimationFrame, no wall clock and
 * no Math.random appear anywhere in the path.
 */
import { useLayoutEffect, useMemo } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import * as THREE from "three";

const vertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const fragmentShader = `
  precision highp float;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vec2 uv = vUv;
    float wave = sin(uv.x * 14.0 + uTime * 1.5) * 0.5 + 0.5;
    float bands = smoothstep(0.2, 0.8, wave) * (1.0 - uv.y);
    vec3 deep = vec3(0.04, 0.07, 0.15);
    vec3 glow = vec3(0.32, 0.78, 0.94);
    gl_FragColor = vec4(mix(deep, glow, bands), 1.0);
  }
`;

function ShaderPlane({ t }) {
  const uniforms = useMemo(
    () => ({ uTime: { value: 0 } }),
    []
  );
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);

  // Layout effects run synchronously inside the commit, so the draw that makes
  // the pixels happens before the renderer's screenshot can be taken.
  useLayoutEffect(() => {
    uniforms.uTime.value = t;
    gl.render(scene, camera);
  }, [uniforms, t, gl, scene, camera]);

  return (
    <mesh>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        uniforms={uniforms}
        depthTest={false}
      />
    </mesh>
  );
}

/** A scene component in the documented `{ t, duration }` shape. */
export default function SampleScene({ t }) {
  return (
    <div className="scene-root" style={{ width: "1080px", height: "1920px" }}>
      <Canvas
        frameloop="never"
        dpr={1}
        gl={{ antialias: false, preserveDrawingBuffer: true }}
        camera={{ position: [0, 0, 1], fov: 50 }}
        style={{ width: "1080px", height: "1920px" }}
      >
        <ShaderPlane t={t} />
      </Canvas>
      <p className="scene-caption">{Number(t).toFixed(2)}s</p>
    </div>
  );
}
