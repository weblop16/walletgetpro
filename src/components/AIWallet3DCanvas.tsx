import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

interface AIWallet3DCanvasProps {
  mode?: 'idle' | 'launch';
  size?: number;
  className?: string;
}

function createRoundedRectShape(width: number, height: number, radius: number): THREE.Shape {
  const shape = new THREE.Shape();
  const x = -width / 2;
  const y = -height / 2;
  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + radius);
  shape.lineTo(x + width, y + height - radius);
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  shape.lineTo(x + radius, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  return shape;
}

function createRoundedRectPath(width: number, height: number, radius: number): THREE.Path {
  const path = new THREE.Path();
  const x = -width / 2;
  const y = -height / 2;
  path.moveTo(x + radius, y);
  path.lineTo(x + width - radius, y);
  path.quadraticCurveTo(x + width, y, x + width, y + radius);
  path.lineTo(x + width, y + height - radius);
  path.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  path.lineTo(x + radius, y + height);
  path.quadraticCurveTo(x, y + height, x, y + height - radius);
  path.lineTo(x, y + radius);
  path.quadraticCurveTo(x, y, x + radius, y);
  return path;
}

function createFourPointSparkShape(outerR: number, innerR: number): THREE.Shape {
  const shape = new THREE.Shape();
  const points = 8;
  for (let i = 0; i < points; i++) {
    const angle = (i / points) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  shape.closePath();
  return shape;
}

function createRadialShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    grad.addColorStop(0, 'rgba(22, 111, 229, 0.28)');
    grad.addColorStop(0.55, 'rgba(35, 147, 248, 0.1)');
    grad.addColorStop(1, 'rgba(35, 147, 248, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const AIWallet3DCanvas: React.FC<AIWallet3DCanvasProps> = ({
  mode = 'idle',
  size = 184,
  className = '',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const pointerTargetRef = useRef({ x: 0, y: 0 });
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(size, size);
    renderer.setClearColor(0x000000, 0);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
    camera.position.set(0, 0.25, 6.2);
    camera.lookAt(0, 0, 0);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // 3-point warm/cool studio rig
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x94a3b8, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.85);
    keyLight.position.set(3.8, 4.8, 5.2);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38a9ff, 1.35);
    rimLight.position.set(-4.2, -1.8, -3.5);
    scene.add(rimLight);

    // Track disposables
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [envTarget.texture];

    // Ground contact shadow plane
    const shadowTex = createRadialShadowTexture();
    textures.push(shadowTex);
    const shadowGeo = new THREE.PlaneGeometry(3.2, 1.15);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    geometries.push(shadowGeo);
    materials.push(shadowMat);
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.set(0, -1.68, -0.2);
    shadowMesh.rotation.x = -Math.PI / 2.25;
    scene.add(shadowMesh);

    // Composite 6-part hero model
    const heroGroup = new THREE.Group();
    scene.add(heroGroup);

    // 1. Primary beveled Telegram-blue squircle core
    const coreShape = createRoundedRectShape(1.92, 1.92, 0.52);
    const coreGeo = new THREE.ExtrudeGeometry(coreShape, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.11,
      bevelSegments: 5,
      curveSegments: 24,
    });
    coreGeo.center();
    geometries.push(coreGeo);

    const coreMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#218FF8'),
      metalness: 0.38,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      ior: 1.5,
      emissive: new THREE.Color('#0E4FB5'),
      emissiveIntensity: 0.16,
    });
    materials.push(coreMat);

    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    heroGroup.add(coreMesh);

    // 2. Brushed platinum outer bezel collar
    const bezelShape = createRoundedRectShape(2.16, 2.16, 0.58);
    bezelShape.holes.push(createRoundedRectPath(1.88, 1.88, 0.49));
    const bezelGeo = new THREE.ExtrudeGeometry(bezelShape, {
      depth: 0.2,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.04,
      bevelSegments: 3,
      curveSegments: 24,
    });
    bezelGeo.center();
    geometries.push(bezelGeo);

    const bezelMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#E6F0FA'),
      metalness: 0.92,
      roughness: 0.22,
    });
    materials.push(bezelMat);

    const bezelMesh = new THREE.Mesh(bezelGeo, bezelMat);
    heroGroup.add(bezelMesh);

    // 3 & 4. Front & back raised 4-point AI spark emblems
    const mainSparkShape = createFourPointSparkShape(0.68, 0.21);
    const mainSparkGeo = new THREE.ExtrudeGeometry(mainSparkShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.025,
      bevelSegments: 3,
    });
    mainSparkGeo.center();
    geometries.push(mainSparkGeo);

    const sparkMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#FFFFFF'),
      metalness: 0.08,
      roughness: 0.12,
      clearcoat: 0.95,
      clearcoatRoughness: 0.06,
      emissive: new THREE.Color('#CFE8FF'),
      emissiveIntensity: 0.24,
    });
    materials.push(sparkMat);

    const frontSpark = new THREE.Mesh(mainSparkGeo, sparkMat);
    frontSpark.position.set(-0.08, -0.05, 0.32);
    heroGroup.add(frontSpark);

    const backSpark = new THREE.Mesh(mainSparkGeo, sparkMat);
    backSpark.position.set(0.08, -0.05, -0.32);
    backSpark.rotation.y = Math.PI;
    heroGroup.add(backSpark);

    // 5. Secondary top-right AI accent spark (front & back)
    const miniSparkShape = createFourPointSparkShape(0.24, 0.075);
    const miniSparkGeo = new THREE.ExtrudeGeometry(miniSparkShape, {
      depth: 0.07,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.015,
      bevelSegments: 2,
    });
    miniSparkGeo.center();
    geometries.push(miniSparkGeo);

    const miniSparkMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#9ED8FF'),
      metalness: 0.65,
      roughness: 0.18,
      emissive: new THREE.Color('#38A9FF'),
      emissiveIntensity: 0.25,
    });
    materials.push(miniSparkMat);

    const frontMiniSpark = new THREE.Mesh(miniSparkGeo, miniSparkMat);
    frontMiniSpark.position.set(0.49, 0.48, 0.32);
    heroGroup.add(frontMiniSpark);

    const backMiniSpark = new THREE.Mesh(miniSparkGeo, miniSparkMat);
    backMiniSpark.position.set(-0.49, 0.48, -0.32);
    heroGroup.add(backMiniSpark);

    // 6. Orbital gyro ring + twin satellite nodes
    const gyroGroup = new THREE.Group();
    gyroGroup.rotation.x = 1.05;
    gyroGroup.rotation.z = -0.38;
    heroGroup.add(gyroGroup);

    const ringGeo = new THREE.TorusGeometry(1.56, 0.032, 16, 72);
    const ringMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#66BAFF'),
      metalness: 0.88,
      roughness: 0.16,
      emissive: new THREE.Color('#2393F8'),
      emissiveIntensity: 0.22,
    });
    geometries.push(ringGeo);
    materials.push(ringMat);

    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    gyroGroup.add(ringMesh);

    const nodeGeo = new THREE.SphereGeometry(0.085, 16, 16);
    const nodeMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#FFFFFF'),
      metalness: 0.4,
      roughness: 0.1,
      clearcoat: 1.0,
      emissive: new THREE.Color('#66BAFF'),
      emissiveIntensity: 0.45,
    });
    geometries.push(nodeGeo);
    materials.push(nodeMat);

    const nodeA = new THREE.Mesh(nodeGeo, nodeMat);
    nodeA.position.set(1.56, 0, 0);
    gyroGroup.add(nodeA);

    const nodeB = new THREE.Mesh(nodeGeo, nodeMat);
    nodeB.position.set(-1.56, 0, 0);
    gyroGroup.add(nodeB);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Entrance starting state
    let currentScale = prefersReducedMotion ? 1 : 0.45;
    let currentRotY = prefersReducedMotion ? -0.32 : -Math.PI * 0.85;
    let currentRotX = prefersReducedMotion ? 0.12 : 0.35;
    heroGroup.scale.setScalar(currentScale);

    const clock = new THREE.Clock();
    let disposed = false;
    let frameId = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;

      const delta = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();
      const activeMode = modeRef.current;

      if (!prefersReducedMotion) {
        const targetScale = activeMode === 'launch' ? 1.06 : 1.0;
        currentScale = THREE.MathUtils.damp(currentScale, targetScale, 6.5, delta);
        heroGroup.scale.setScalar(currentScale);

        const floatOffset = Math.sin(elapsed * 2.2) * 0.11;
        heroGroup.position.y = floatOffset;

        // Ground shadow breathes subtly with levitation
        const shadowScale = 1 - floatOffset * 0.42;
        shadowMesh.scale.set(shadowScale, shadowScale, 1);
        shadowMat.opacity = 0.68 - floatOffset * 0.6;

        if (activeMode === 'launch') {
          currentRotY += delta * 2.75;
          currentRotX = THREE.MathUtils.damp(
            currentRotX,
            Math.sin(elapsed * 2.8) * 0.18,
            5,
            delta
          );
          gyroGroup.rotation.z -= delta * 2.4;
          gyroGroup.rotation.y += delta * 1.4;
        } else {
          const idleSpinTarget =
            Math.sin(elapsed * 0.85) * 0.38 + pointerTargetRef.current.x * 0.45;
          const idleTiltTarget =
            0.12 + Math.cos(elapsed * 0.7) * 0.09 + pointerTargetRef.current.y * 0.32;
          currentRotY = THREE.MathUtils.damp(currentRotY, idleSpinTarget, 4.2, delta);
          currentRotX = THREE.MathUtils.damp(currentRotX, idleTiltTarget, 4.2, delta);
          gyroGroup.rotation.z -= delta * 0.75;
          gyroGroup.rotation.y += delta * 0.35;
        }

        heroGroup.rotation.y = currentRotY;
        heroGroup.rotation.x = currentRotX;
      }

      renderer.render(scene, camera);

      if (prefersReducedMotion) {
        return;
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    };

    tick();

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      pointerTargetRef.current.x = THREE.MathUtils.clamp(nx, -1, 1);
      pointerTargetRef.current.y = THREE.MathUtils.clamp(ny, -1, 1);
    };

    const handlePointerLeave = () => {
      pointerTargetRef.current.x = 0;
      pointerTargetRef.current.y = 0;
    };

    container.addEventListener('pointermove', handlePointerMove);
    container.addEventListener('pointerleave', handlePointerLeave);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      container.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerleave', handlePointerLeave);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      renderer.dispose();
    };
  }, [size]);

  if (webglFailed) {
    return (
      <div
        className={`flex items-center justify-center ${className}`}
        style={{ width: size, height: size }}
      >
        <svg
          width={Math.round(size * 0.44)}
          height={Math.round(size * 0.44)}
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <rect x="4" y="4" width="56" height="56" rx="18" fill="#2393F8" />
          <path
            d="M32 16L35.4 26.6L46 30L35.4 33.4L32 44L28.6 33.4L18 30L28.6 26.6L32 16Z"
            fill="white"
          />
        </svg>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      style={{ width: size, height: size }}
      className={`select-none touch-none ${className}`}
      aria-hidden="true"
    />
  );
};
