import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { Camera, ChevronDown, ChevronUp, Download } from 'lucide-react';
import { MachineId, RingRenderSpec, SimulationResult } from '../types/cnc';
import {
  GOLD_FINISHES,
  GoldFinishId,
  RingSurfaceMaps,
  buildRingSurfaceMaps,
} from '../engine/ringTextureMap';

interface Ring3DViewProps {
  ringSpec: RingRenderSpec;
  sim: SimulationResult;
  machineId: MachineId;
  machineName: string;
}

type CameraPresetId = 'hero' | 'top' | 'side' | 'macro';
type BackdropMode = 'light' | 'velvet';

interface CameraPreset {
  id: CameraPresetId;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'hero', label: 'Hero 3/4', position: [17.5, 12.5, 22], target: [0, 0, 0] },
  { id: 'top', label: 'Top Band', position: [0.5, 27, 8.5], target: [0, 0, 0] },
  { id: 'side', label: 'Side Profile', position: [26, 3.2, 4.5], target: [0, 0, 0] },
  { id: 'macro', label: 'Macro Facet', position: [6.8, 4.8, 13.4], target: [0, 0.3, 6.2] },
];

/**
 * Builds a high-contrast jewelry photography studio light-box scene for PMREM reflections.
 * Alternating bright softbox panels and dark negative-fill baffles make diamond-cut
 * V-facets catch razor-sharp bright/dark metallic contrast.
 */
function createJewelryStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#181c24');

  const disposables: Array<{ dispose: () => void }> = [];

  const addPanel = (
    w: number,
    h: number,
    pos: [number, number, number],
    lookAt: [number, number, number],
    colorHex: string,
    intensity: number
  ) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const col = new THREE.Color(colorHex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
    disposables.push(geo, mat);
  };

  // Overhead warm-white main jewelry tent softbox
  addPanel(26, 16, [0, 22, 2], [0, 0, 0], '#fffaf0', 3.4);
  // Crisp front-right key strip light
  addPanel(14, 18, [18, 9, 14], [0, 0, 0], '#fff3d6', 4.2);
  // Crisp front-left specular strip
  addPanel(10, 16, [-18, 8, 12], [0, 0, 0], '#f8fbff', 3.8);
  // Sharp narrow rim strips around horizon to ignite V-groove facets at every orbit angle
  addPanel(5, 22, [22, 4, -8], [0, 0, 0], '#ffffff', 4.8);
  addPanel(5, 22, [-20, 4, -14], [0, 0, 0], '#fff5e0', 4.4);
  addPanel(12, 8, [0, 12, -22], [0, 0, 0], '#e8f1ff', 3.4);
  // Lower bounce reflector so bottom facets never clip to dead black
  addPanel(32, 32, [0, -18, 0], [0, 0, 0], '#64748b', 0.9);

  // Dark negative-fill baffles between light strips for knife-edge diamond-cut contrast
  addPanel(10, 20, [9, 6, 20], [0, 0, 0], '#090b10', 1.0);
  addPanel(10, 20, [-8, 5, 21], [0, 0, 0], '#0b0e14', 1.0);
  addPanel(12, 18, [16, 4, -18], [0, 0, 0], '#090b10', 1.0);
  addPanel(12, 18, [-16, 4, 2], [0, 0, 0], '#0b0e14', 1.0);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  // sigma = 0 preserves sharp studio strip edges in reflections
  const envTarget = pmrem.fromScene(envScene, 0.0);
  pmrem.dispose();
  disposables.forEach((d) => d.dispose());

  return envTarget;
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * Generates a soft radial contact shadow texture procedurally (zero external assets).
 */
function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.14,
      size / 2,
      size / 2,
      size * 0.48
    );
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.34)');
    grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.14)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Assembles a composite 4-part procedural gold ring (outer diamond-cut band,
 * inner comfort-fit bore, top chamfer bevel, bottom chamfer bevel).
 */
function buildCompositeGoldRing(
  ringSpec: RingRenderSpec,
  maps: RingSurfaceMaps,
  finishId: GoldFinishId
): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  const alloy = GOLD_FINISHES[finishId];

  const outerR = Math.max(4, ringSpec.ringOuterDiameter / 2);
  const bandW = Math.max(1, ringSpec.ringWidth);
  const thickness = Math.max(1.2, Math.min(2.6, outerR * 0.18));
  const innerR = Math.max(2, outerR - thickness);
  const bevel = Math.min(0.32, bandW * 0.08, thickness * 0.22);
  const halfH = bandW / 2;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  // 1. Primary Outer Diamond-Cut Band (smooth high-seg cylinder + 4K analytical V-facet normal & roughness maps)
  const outerCylHeight = Math.max(0.2, bandW - bevel * 2);
  const outerGeo = new THREE.CylinderGeometry(
    outerR,
    outerR,
    outerCylHeight,
    320,
    8,
    true
  );
  outerGeo.computeTangents();
  geometries.push(outerGeo);

  // Bare precision-machined gold (no blurry clearcoat varnish or coarse vertex displacement)
  const outerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    map: maps.albedoMap,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: maps.roughnessMap,
    roughness: 1.0,
    metalness: 0.98,
    envMapIntensity: 1.35,
  });
  materials.push(outerMat);

  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  outerMesh.castShadow = true;
  outerMesh.receiveShadow = true;
  group.add(outerMesh);

  // Shared polished interior / bevel gold material (distinct lower roughness for luxury jewelry contrast)
  const polishedGoldMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(alloy.baseHex),
    metalness: 0.98,
    roughness: 0.10,
    clearcoat: 0.25,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.45,
  });
  materials.push(polishedGoldMat);

  // 2. Inner Comfort-Fit Crowned Bore (LatheGeometry)
  const innerPoints: THREE.Vector2[] = [];
  const innerSteps = 16;
  for (let i = 0; i <= innerSteps; i++) {
    const t = i / innerSteps; // 0 = bottom, 1 = top
    const y = -halfH + bevel + t * (bandW - bevel * 2);
    // Subtle comfort-fit inward crown at band center
    const crown = Math.sin(t * Math.PI) * Math.min(0.28, thickness * 0.18);
    innerPoints.push(new THREE.Vector2(innerR + crown, y));
  }
  const innerGeo = new THREE.LatheGeometry(innerPoints, 128);
  // Flip faces inward for interior bore
  innerGeo.scale(1, 1, 1);
  geometries.push(innerGeo);
  const innerMat = polishedGoldMat.clone();
  innerMat.side = THREE.BackSide;
  materials.push(innerMat);
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  innerMesh.castShadow = true;
  innerMesh.receiveShadow = true;
  group.add(innerMesh);

  // 3. Top Beveled Rim (connecting inner bore cleanly to outer diamond-cut band)
  const topRimPts: THREE.Vector2[] = [
    new THREE.Vector2(innerR, halfH - bevel),
    new THREE.Vector2(innerR + bevel, halfH),
    new THREE.Vector2(outerR - bevel, halfH),
    new THREE.Vector2(outerR, halfH - bevel),
  ];
  const topRimGeo = new THREE.LatheGeometry(topRimPts, 128);
  geometries.push(topRimGeo);
  const topRimMesh = new THREE.Mesh(topRimGeo, polishedGoldMat);
  topRimMesh.castShadow = true;
  topRimMesh.receiveShadow = true;
  group.add(topRimMesh);

  // 4. Bottom Beveled Rim
  const botRimPts: THREE.Vector2[] = [
    new THREE.Vector2(outerR, -halfH + bevel),
    new THREE.Vector2(outerR - bevel, -halfH),
    new THREE.Vector2(innerR + bevel, -halfH),
    new THREE.Vector2(innerR, -halfH + bevel),
  ];
  const botRimGeo = new THREE.LatheGeometry(botRimPts, 128);
  geometries.push(botRimGeo);
  const botRimMesh = new THREE.Mesh(botRimGeo, polishedGoldMat);
  botRimMesh.castShadow = true;
  botRimMesh.receiveShadow = true;
  group.add(botRimMesh);

  // Slight dramatic jewelry-photography tilt so both outer diamond cuts & comfort-fit interior read cleanly
  group.rotation.x = THREE.MathUtils.degToRad(26);
  group.rotation.z = THREE.MathUtils.degToRad(-12);

  // Lift bottom-center flush onto studio ground plane (y = 0)
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  group.position.y = -box.min.y + 0.06;

  return {
    group,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

export const Ring3DView: React.FC<Ring3DViewProps> = ({
  ringSpec,
  sim,
  machineId,
  machineName,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const machineIdRef = useRef<MachineId>(machineId);
  machineIdRef.current = machineId;
  const ringScaleRef = useRef<number>(Math.max(1, ringSpec.ringOuterDiameter / 20));
  ringScaleRef.current = Math.max(0.75, ringSpec.ringOuterDiameter / 20);
  const [goldFinish, setGoldFinish] = useState<GoldFinishId>('18k');
  const [backdrop, setBackdrop] = useState<BackdropMode>('light');
  const [activeCamPreset, setActiveCamPreset] = useState<CameraPresetId>('hero');
  const [dockOpen, setDockOpen] = useState<boolean>(true);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  // Refs for persistent Three.js engine across React state updates
  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    ringContainer: THREE.Group;
    groundMesh: THREE.Mesh;
    shadowMesh: THREE.Mesh;
    isSoftwareGl: boolean;
    requestRender: () => void;
    transitionToPreset: (preset: CameraPreset) => void;
    exportJpg: () => void;
    disposeRing: (() => void) | null;
    disposeMaps: (() => void) | null;
  } | null>(null);

  // Initialize Three.js WebGL scene once on mount
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
    } catch {
      setWebglError('WebGL is unavailable in this browser context.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initW = Math.max(300, container.clientWidth);
    const initH = Math.max(240, container.clientHeight);
    renderer.setSize(initW, initH);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f1f5f9');
    scene.fog = new THREE.Fog('#f1f5f9', 55, 130);

    // High-contrast Jewelry Photography Light-Box Environment (zero blur sigma for crisp V-facets)
    const envTarget = createJewelryStudioEnvironment(renderer);
    scene.environment = envTarget.texture;

    const camera = new THREE.PerspectiveCamera(32, initW / initH, 0.2, 250);
    camera.position.set(17.5, 12.5, 22);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 8;
    controls.maxDistance = 68;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.target.set(0, 4.5, 0);

    // Balanced 3-Point Warm/Cool Jewelry Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight('#f8fafc', '#cbd5e1', 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff6e5', 2.4);
    keyLight.position.set(18, 28, 20);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -22;
    keyLight.shadow.camera.right = 22;
    keyLight.shadow.camera.top = 22;
    keyLight.shadow.camera.bottom = -22;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#dbeafe', 1.4);
    rimLight.position.set(-20, 14, -18);
    scene.add(rimLight);

    // Studio softbox panel highlights on GPU
    let softbox1: THREE.RectAreaLight | null = null;
    let softbox2: THREE.RectAreaLight | null = null;
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      softbox1 = new THREE.RectAreaLight('#fff9eb', 3.2, 18, 8);
      softbox1.position.set(-14, 18, 14);
      softbox1.lookAt(0, 4, 0);
      scene.add(softbox1);

      softbox2 = new THREE.RectAreaLight('#e0f2fe', 2.0, 14, 6);
      softbox2.position.set(16, 12, -14);
      softbox2.lookAt(0, 4, 0);
      scene.add(softbox2);
    }

    // Studio Ground Floor & Soft Radial Contact Shadow Plane
    const groundGeo = new THREE.PlaneGeometry(160, 160);
    const groundMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      roughness: 0.78,
      metalness: 0.04,
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = 0;
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(30, 30);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = 0.03; // >= 0.02 offset prevents Z-fighting
    scene.add(shadowMesh);

    const ringContainer = new THREE.Group();
    scene.add(ringContainer);

    // On-demand render scheduler with Software-WebGL fence pacing & smooth camera damping
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTimestamp = performance.now();

    let camTransition: {
      pos: THREE.Vector3;
      target: THREE.Vector3;
    } | null = null;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        renderDirty = false;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTimestamp) / 1000));
        lastTimestamp = now;

        let needsMoreFrames = false;

        if (camTransition) {
          if (isSoftwareGl) {
            camera.position.copy(camTransition.pos);
            controls.target.copy(camTransition.target);
            camTransition = null;
          } else {
            camera.position.x = THREE.MathUtils.damp(camera.position.x, camTransition.pos.x, 7, dt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, camTransition.pos.y, 7, dt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, camTransition.pos.z, 7, dt);
            controls.target.x = THREE.MathUtils.damp(controls.target.x, camTransition.target.x, 7, dt);
            controls.target.y = THREE.MathUtils.damp(controls.target.y, camTransition.target.y, 7, dt);
            controls.target.z = THREE.MathUtils.damp(controls.target.z, camTransition.target.z, 7, dt);
            if (
              camera.position.distanceTo(camTransition.pos) < 0.08 &&
              controls.target.distanceTo(camTransition.target) < 0.05
            ) {
              camera.position.copy(camTransition.pos);
              controls.target.copy(camTransition.target);
              camTransition = null;
            } else {
              needsMoreFrames = true;
            }
          }
        }

        const dampingChanged = controls.update();
        if (!isSoftwareGl && dampingChanged) {
          needsMoreFrames = true;
        }

        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsMoreFrames) {
            requestRender();
          }
        };

        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    const onControlChange = () => requestRender();
    const onControlStart = () => {
      camTransition = null;
    };
    controls.addEventListener('change', onControlChange);
    controls.addEventListener('start', onControlStart);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('3D WebGL context was interrupted. Reloading view restores it.');
    };
    const handleContextRestored = () => {
      setWebglError(null);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 10 || rect.height < 10) return;
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      renderer.setSize(rect.width, rect.height);
      requestRender();
    });
    resizeObserver.observe(container);

    const transitionToPreset = (preset: CameraPreset) => {
      const box = new THREE.Box3().setFromObject(ringContainer);
      const centerY = Number.isFinite(box.max.y) ? (box.min.y + box.max.y) * 0.5 : 4.5;
      const scale = ringScaleRef.current;
      camTransition = {
        pos: new THREE.Vector3(
          preset.position[0] * scale,
          preset.position[1] * scale + centerY * 0.35,
          preset.position[2] * scale
        ),
        target: new THREE.Vector3(
          preset.target[0] * scale,
          centerY + preset.target[1] * scale,
          preset.target[2] * scale
        ),
      };
      requestRender();
    };

    const exportJpg = () => {
      const prevW = container.clientWidth || 1024;
      const prevH = container.clientHeight || 680;
      const prevPixelRatio = renderer.getPixelRatio();

      // Render crisp high-resolution 2560×1706 JPEG studio render
      const exportW = 2560;
      const exportH = 1706;
      renderer.setPixelRatio(1);
      renderer.setSize(exportW, exportH, false);
      camera.aspect = exportW / exportH;
      camera.updateProjectionMatrix();

      // Synchronous render immediately before toDataURL so drawing buffer is fresh
      renderer.render(scene, camera);
      const dataUrl = renderer.domElement.toDataURL('image/jpeg', 0.97);

      // Restore live viewport dimensions
      renderer.setPixelRatio(prevPixelRatio);
      renderer.setSize(prevW, prevH, false);
      camera.aspect = prevW / prevH;
      camera.updateProjectionMatrix();
      requestRender();

      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `ringcut-${machineIdRef.current}-3d-gold-render.jpg`;
      a.click();
      setExportStatus('Downloaded 2560×1706 sharp gold ring JPG render.');
      window.setTimeout(() => setExportStatus(null), 3500);
    };

    engineRef.current = {
      renderer,
      scene,
      camera,
      controls,
      ringContainer,
      groundMesh,
      shadowMesh,
      isSoftwareGl,
      requestRender,
      transitionToPreset,
      exportJpg,
      disposeRing: null,
      disposeMaps: null,
    };

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', onControlChange);
      controls.removeEventListener('start', onControlStart);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.dispose();
      engineRef.current?.disposeRing?.();
      engineRef.current?.disposeMaps?.();
      envTarget.dispose();
      groundGeo.dispose();
      groundMat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      shadowTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      engineRef.current = null;
    };
  }, []);

  // Rebuild gold ring geometry & procedural CNC cut normal/roughness maps when params or finish change
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    engine.disposeRing?.();
    engine.disposeMaps?.();
    engine.ringContainer.clear();

    const maxAniso = engine.renderer.capabilities.getMaxAnisotropy();
    const maxTexSize = engine.renderer.capabilities.maxTextureSize;
    const maps = buildRingSurfaceMaps(
      ringSpec,
      sim,
      goldFinish,
      maxAniso,
      maxTexSize,
      engine.isSoftwareGl
    );
    const built = buildCompositeGoldRing(ringSpec, maps, goldFinish);
    engine.ringContainer.add(built.group);

    // Scale contact shadow plane, orbit limits & camera framing to match ring diameter (up to 70 mm)
    const diamScale = Math.max(0.75, ringSpec.ringOuterDiameter / 20);
    engine.shadowMesh.scale.set(diamScale, diamScale, 1);
    engine.controls.minDistance = Math.max(8, 8 * diamScale);
    engine.controls.maxDistance = Math.max(68, 68 * diamScale);

    // Update target center Y cleanly for current ring diameter and reframe if camera is too close
    const box = new THREE.Box3().setFromObject(engine.ringContainer);
    const centerY = (box.min.y + box.max.y) * 0.5;
    engine.controls.target.y = centerY;
    const minSafeCamDist = ringSpec.ringOuterDiameter * 0.95;
    if (engine.camera.position.distanceTo(engine.controls.target) < minSafeCamDist) {
      const hero = CAMERA_PRESETS[0];
      engine.camera.position.set(
        hero.position[0] * diamScale,
        hero.position[1] * diamScale + centerY * 0.35,
        hero.position[2] * diamScale
      );
    }

    engine.disposeRing = built.dispose;
    engine.disposeMaps = maps.dispose;

    if (!engine.isSoftwareGl) {
      engine.renderer.compile(engine.scene, engine.camera);
    }
    engine.requestRender();
  }, [ringSpec, sim, goldFinish]);

  // Update studio backdrop palette (Light Studio vs Dark Velvet)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    const bgHex = backdrop === 'light' ? '#f1f5f9' : '#0f172a';
    const floorHex = backdrop === 'light' ? '#e2e8f0' : '#111827';
    engine.scene.background = new THREE.Color(bgHex);
    engine.scene.fog = new THREE.Fog(bgHex, 55, 130);
    const groundMat = engine.groundMesh.material as THREE.MeshStandardMaterial;
    groundMat.color.set(floorHex);
    const shadowMat = engine.shadowMesh.material as THREE.MeshBasicMaterial;
    shadowMat.opacity = backdrop === 'light' ? 0.85 : 0.45;
    engine.requestRender();
  }, [backdrop]);

  const handleSelectCamera = (preset: CameraPreset) => {
    setActiveCamPreset(preset.id);
    engineRef.current?.transitionToPreset(preset);
  };

  const handleDownloadJpg = () => {
    engineRef.current?.exportJpg();
  };

  return (
    <div className="relative w-full h-full min-h-[460px] bg-slate-100 overflow-hidden select-none">
      {/* Dedicated WebGL Mount Container */}
      <div ref={mountRef} className="w-full h-full" />

      {/* WebGL Error Fallback */}
      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-100 p-6">
          <div className="max-w-md bg-white border border-slate-200 rounded-md p-5 text-center space-y-2">
            <div className="text-sm font-semibold text-slate-900">
              3D Preview Unavailable
            </div>
            <p className="text-xs text-slate-600">{webglError}</p>
          </div>
        </div>
      )}

      {/* Minimal Top-Left Spec Bar (Zero Pills, No Backdrop Blur over WebGL) */}
      <div className="absolute top-3.5 left-4 z-10 pointer-events-none">
        <div
          className={`px-3 py-1.5 rounded border text-xs font-mono tabular-nums ${
            backdrop === 'light'
              ? 'bg-white/95 border-slate-200 text-slate-800'
              : 'bg-slate-900/95 border-slate-700 text-slate-100'
          }`}
        >
          <span className="font-semibold">{machineName}</span>
          <span className="mx-2 opacity-40" aria-hidden="true">·</span>
          <span>{GOLD_FINISHES[goldFinish].label}</span>
          <span className="mx-2 opacity-40" aria-hidden="true">·</span>
          <span>OD {ringSpec.ringOuterDiameter.toFixed(1)} mm</span>
          <span className="mx-2 opacity-40" aria-hidden="true">·</span>
          <span>{sim.cuts.length} cuts{sim.cycleCount === 2 ? ' (2 cycles)' : ''}</span>
        </div>
      </div>

      {/* Export Feedback Notice */}
      {exportStatus && (
        <div className="absolute top-3.5 right-4 z-10">
          <div className="px-3 py-1.5 rounded bg-emerald-700 text-white text-xs font-medium shadow-sm">
            {exportStatus}
          </div>
        </div>
      )}

      {/* Collapsible Unified Bottom Control Dock (Zero Side-Panel Clutter, No backdrop-filter) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 w-[min(920px,94%)] flex flex-col items-center pointer-events-none">
        <button
          type="button"
          onClick={() => setDockOpen((o) => !o)}
          className={`pointer-events-auto mb-1.5 inline-flex items-center gap-1 px-3 py-1 rounded border text-[11px] font-medium transition-colors whitespace-nowrap ${
            backdrop === 'light'
              ? 'bg-white border-slate-200 text-slate-700 hover:text-slate-900'
              : 'bg-slate-900 border-slate-700 text-slate-200 hover:text-white'
          }`}
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          <span>{dockOpen ? 'Hide Controls' : 'Show Controls'}</span>
        </button>

        {dockOpen && (
          <div
            className={`pointer-events-auto w-full px-3.5 py-2.5 rounded-md border flex flex-wrap items-center justify-between gap-3 ${
              backdrop === 'light'
                ? 'bg-white border-slate-200 text-slate-800'
                : 'bg-slate-900 border-slate-700 text-slate-100'
            }`}
          >
            {/* Camera Presets */}
            <div className="flex items-center gap-1 flex-wrap">
              <Camera className="w-3.5 h-3.5 opacity-60 mr-1 shrink-0" aria-hidden="true" />
              {CAMERA_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectCamera(preset)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    activeCamPreset === preset.id
                      ? 'bg-blue-700 text-white'
                      : backdrop === 'light'
                        ? 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Gold Finish Swatches */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {(Object.keys(GOLD_FINISHES) as GoldFinishId[]).map((id) => {
                const spec = GOLD_FINISHES[id];
                const active = goldFinish === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setGoldFinish(id)}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? backdrop === 'light'
                          ? 'border-slate-900 bg-slate-100 text-slate-900'
                          : 'border-amber-400 bg-slate-800 text-white'
                        : backdrop === 'light'
                          ? 'border-slate-200 text-slate-600 hover:border-slate-300'
                          : 'border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/20"
                      style={{ backgroundColor: spec.baseHex }}
                    />
                    <span>{spec.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Studio Backdrop + Download 3D JPG Action */}
            <div className="flex items-center gap-2">
              <div
                className={`flex items-center p-0.5 rounded border ${
                  backdrop === 'light'
                    ? 'bg-slate-100 border-slate-200'
                    : 'bg-slate-800 border-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setBackdrop('light')}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    backdrop === 'light'
                      ? 'bg-white text-slate-900'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Light
                </button>
                <button
                  type="button"
                  onClick={() => setBackdrop('velvet')}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    backdrop === 'velvet'
                      ? 'bg-slate-950 text-white'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Velvet
                </button>
              </div>

              <button
                type="button"
                onClick={handleDownloadJpg}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download 3D JPG</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
