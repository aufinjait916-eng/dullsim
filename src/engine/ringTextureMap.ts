import * as THREE from 'three';
import { RingRenderSpec, SimulationResult } from '../types/cnc';
import { clamp } from './kinematics';

export type GoldFinishId = '18k' | '22k' | '14k' | 'rose';

export interface GoldAlloySpec {
  id: GoldFinishId;
  label: string;
  baseHex: string;
  cutHex: string;
  bandRgb: [number, number, number];
  facetRgb: [number, number, number];
  keelRgb: [number, number, number];
}

export const GOLD_FINISHES: Record<GoldFinishId, GoldAlloySpec> = {
  '18k': {
    id: '18k',
    label: '18K Gold',
    baseHex: '#f0be4a',
    cutHex: '#ffe38c',
    bandRgb: [228, 180, 74],
    facetRgb: [255, 224, 128],
    keelRgb: [148, 102, 24],
  },
  '22k': {
    id: '22k',
    label: '22K Rich',
    baseHex: '#eba924',
    cutHex: '#ffd460',
    bandRgb: [224, 162, 38],
    facetRgb: [255, 208, 86],
    keelRgb: [138, 86, 12],
  },
  '14k': {
    id: '14k',
    label: '14K Champagne',
    baseHex: '#e2c483',
    cutHex: '#faebb8',
    bandRgb: [216, 186, 126],
    facetRgb: [250, 229, 174],
    keelRgb: [138, 112, 62],
  },
  rose: {
    id: 'rose',
    label: '18K Rose',
    baseHex: '#e39e82',
    cutHex: '#fccab4',
    bandRgb: [218, 154, 128],
    facetRgb: [252, 200, 178],
    keelRgb: [136, 78, 58],
  },
};

export interface RingSurfaceMaps {
  albedoMap: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  maxCarveDepthMm: number;
  textureWidth: number;
  textureHeight: number;
  dispose: () => void;
}

/**
 * Procedurally rasterizes every simulated CNC V-tool cut into razor-sharp
 * high-resolution analytical V-facet normal, roughness, and gold albedo textures.
 * Uses exact per-pixel analytical flank normals (zero finite-difference blur)
 * so V-keels, facet intersections, and cut rims remain crisp at macro zoom.
 */
export function buildRingSurfaceMaps(
  ringSpec: RingRenderSpec,
  sim: SimulationResult,
  finishId: GoldFinishId,
  maxAnisotropy: number,
  maxTextureSize = 4096,
  isSoftwareGl = false
): RingSurfaceMaps {
  // Always prioritize sharp pixel density per mm (4096x1024 on GPU, 2048x512 on software GL)
  const targetW = isSoftwareGl ? 2048 : Math.min(4096, maxTextureSize);
  const texW = targetW >= 4096 ? 4096 : 2048;
  const texH = texW === 4096 ? 1024 : 512;
  const totalPx = texW * texH;

  const circMm = Math.max(1, sim.circumferenceMm);
  const widthMm = Math.max(0.5, ringSpec.ringWidth);
  const mmPerPxU = circMm / texW;
  const mmPerPxV = widthMm / texH;

  // Per-pixel geometric buffers for winning (deepest) cut at each surface point
  const depthBuf = new Float32Array(totalPx);
  const normXBuf = new Float32Array(totalPx);
  const normYBuf = new Float32Array(totalPx);
  const normZBuf = new Float32Array(totalPx);
  // Distance to V-keel normalized (0 = directly on V-keel, 1 = on outer rim)
  const keelProxBuf = new Float32Array(totalPx);
  // Rim proximity (1 = right inside sharp cut rim edge)
  const rimEdgeBuf = new Float32Array(totalPx);

  let maxCarveDepthMm = Math.max(0.02, ringSpec.zDepth);

  // Boost analytical flank slope slightly so mirror-cut V-facets catch dramatic bright/dark studio contrast
  const flankNormalBoost = 1.45;
  const pxScaleMin = Math.min(mmPerPxU, mmPerPxV);

  if (!sim.yOutOfRing) {
    for (let idx = 0; idx < sim.cuts.length; idx++) {
      const cut = sim.cuts[idx];
      if (cut.cutLengthMm <= 1e-4 || cut.cutWidthTotalMm <= 1e-4) continue;

      const dMax = cut.effectiveDepthMm;
      if (dMax > maxCarveDepthMm) maxCarveDepthMm = dMax;

      const dsKeel = cut.keelEnd.s - cut.keelStart.s;
      const dxKeel = cut.keelEnd.x - cut.keelStart.x;
      const len = Math.hypot(dsKeel, dxKeel);
      if (len <= 1e-5) continue;

      const ux = dsKeel / len;
      const uy = dxKeel / len;
      const nx = uy;
      const ny = -ux;
      const halfL = len / 2;
      const wL = Math.max(1e-5, cut.cutWidthLeftMm);
      const wR = Math.max(1e-5, cut.cutWidthRightMm);
      const maxW = Math.max(wL, wR);

      // Exact analytical cross-flank slopes (constant planar V-walls for razor-sharp facets)
      const slopeLeft = dMax / wL;
      const slopeRight = dMax / wR;

      const extentS = Math.abs(ux) * halfL + Math.abs(nx) * maxW + mmPerPxU;
      const extentX = Math.abs(uy) * halfL + Math.abs(ny) * maxW + mmPerPxV;

      const s0 = cut.circumferenceMm;
      const x0 = cut.xPosMm;

      // Skip air cuts completely outside the ring band [0, widthMm]
      if (x0 + extentX < 0 || x0 - extentX > widthMm) continue;

      const minPy = Math.max(0, Math.floor((x0 - extentX) / mmPerPxV));
      const maxPy = Math.min(texH - 1, Math.ceil((x0 + extentX) / mmPerPxV));
      const minPx = Math.floor((s0 - extentS) / mmPerPxU);
      const maxPx = Math.ceil((s0 + extentS) / mmPerPxU);

      for (let py = minPy; py <= maxPy; py++) {
        const xMm = (py + 0.5) * mmPerPxV;
        const dx = xMm - x0;
        const rowOffset = py * texW;

        for (let px = minPx; px <= maxPx; px++) {
          const sMm = (px + 0.5) * mmPerPxU;
          const ds = sMm - s0;

          const u = ds * ux + dx * uy;
          const tau = u / halfL;
          if (tau <= -1 || tau >= 1) continue;

          const arcProfile = 1 - tau * tau;
          const v = ds * nx + dx * ny;
          const isLeft = v < 0;
          const wSide = (isLeft ? wL : wR) * arcProfile;
          if (wSide <= 1e-5) continue;

          const absV = Math.abs(v);
          if (absV >= wSide) continue;

          // Linear V-wall depth from crisp rim (0) to razor-sharp V-keel (dMax * arcProfile)
          const tAcross = absV / wSide; // 0 = keel, 1 = rim
          const grooveDepth = dMax * arcProfile * (1 - tAcross);

          const wrappedPx = ((px % texW) + texW) % texW;
          const cell = rowOffset + wrappedPx;

          // Deepest cut wins cleanly -> produces razor-sharp facet intersection ridges
          if (grooveDepth > depthBuf[cell]) {
            depthBuf[cell] = grooveDepth;

            // Exact analytical height gradient h = -depth along (u, v)
            const dhDuLocal = (2 * dMax * tau) / halfL;
            const dhDvLocal = isLeft ? -slopeLeft : slopeRight;

            // Transform to surface (s, x) then UV (+U = +s, +V = -x with flipY=true)
            const dhDs = dhDuLocal * ux + dhDvLocal * nx;
            const dhDx = dhDuLocal * uy + dhDvLocal * ny;
            const dhDU = dhDs;
            const dhDV = -dhDx;

            let nX = -dhDU * flankNormalBoost;
            let nY = -dhDV * flankNormalBoost;
            let nZ = 1.0;
            const invLen = 1 / Math.hypot(nX, nY, nZ);
            normXBuf[cell] = nX * invLen;
            normYBuf[cell] = nY * invLen;
            normZBuf[cell] = nZ * invLen;

            // Keel proximity (sharp valley crease within ~1.4 px or 12% of flank width)
            const keelBandMm = Math.max(pxScaleMin * 1.15, wSide * 0.14);
            keelProxBuf[cell] = clamp(1 - absV / keelBandMm, 0, 1);

            // Sharp cut rim catchlight right at the outer boundary of the V-groove
            const distToRimMm = wSide - absV;
            const rimBandMm = Math.max(pxScaleMin * 1.1, wSide * 0.1);
            rimEdgeBuf[cell] = clamp(1 - distToRimMm / rimBandMm, 0, 1);
          }
        }
      }
    }
  }

  const alloy = GOLD_FINISHES[finishId];
  const albedoData = new Uint8Array(totalPx * 4);
  const normalData = new Uint8Array(totalPx * 4);
  const roughData = new Uint8Array(totalPx * 4);

  for (let py = 0; py < texH; py++) {
    const rowOff = py * texW;

    // Fine circumferential satin brush grain strictly on the UNCUT outer gold surface
    const brushWave =
      Math.sin(py * 0.92) * 0.45 +
      Math.sin(py * 2.63 + 1.1) * 0.35 +
      Math.sin(py * 6.17 + 0.4) * 0.2;

    for (let px = 0; px < texW; px++) {
      const cell = rowOff + px;
      const d = depthBuf[cell];
      const outIdx = cell * 4;

      if (d > 1e-5) {
        // Inside a diamond-cut V-facet: exact analytical normal (zero blur)
        const nX = normXBuf[cell];
        const nY = normYBuf[cell];
        const nZ = normZBuf[cell];

        normalData[outIdx] = Math.round(clamp(nX * 0.5 + 0.5, 0, 1) * 255);
        normalData[outIdx + 1] = Math.round(clamp(nY * 0.5 + 0.5, 0, 1) * 255);
        normalData[outIdx + 2] = Math.round(clamp(nZ * 0.5 + 0.5, 0, 1) * 255);
        normalData[outIdx + 3] = 255;

        const normDepth = clamp(d / maxCarveDepthMm, 0, 1);
        const keelCrease = keelProxBuf[cell];
        const rimCatch = rimEdgeBuf[cell];

        // Mirror-sharp diamond-turned metal roughness (~0.045) with tiny crease variation
        const roughVal = clamp(0.042 + keelCrease * 0.065 + normDepth * 0.015, 0.035, 0.14);
        const roughByte = Math.round(roughVal * 255);
        roughData[outIdx] = roughByte;
        roughData[outIdx + 1] = roughByte;
        roughData[outIdx + 2] = roughByte;
        roughData[outIdx + 3] = 255;

        // Crisp V-facet gold albedo: bright diamond-turned walls, sharp recessed V-keel AO, subtle crisp rim glint
        const keelBlend = keelCrease * (0.42 + 0.32 * normDepth);
        const depthShade = 1 - normDepth * 0.14;
        const rimBoost = 1 + rimCatch * 0.06;

        const r =
          (alloy.facetRgb[0] * (1 - keelBlend) + alloy.keelRgb[0] * keelBlend) *
          depthShade *
          rimBoost;
        const g =
          (alloy.facetRgb[1] * (1 - keelBlend) + alloy.keelRgb[1] * keelBlend) *
          depthShade *
          rimBoost;
        const b =
          (alloy.facetRgb[2] * (1 - keelBlend) + alloy.keelRgb[2] * keelBlend) *
          depthShade *
          rimBoost;

        albedoData[outIdx] = Math.round(clamp(r, 0, 255));
        albedoData[outIdx + 1] = Math.round(clamp(g, 0, 255));
        albedoData[outIdx + 2] = Math.round(clamp(b, 0, 255));
        albedoData[outIdx + 3] = 255;
      } else {
        // Uncut satin-brushed gold outer band: flat normal + matte satin roughness for maximum contrast vs shiny cuts
        const brushTiltY = brushWave * 0.025;
        normalData[outIdx] = 128;
        normalData[outIdx + 1] = Math.round((brushTiltY * 0.5 + 0.5) * 255);
        normalData[outIdx + 2] = 255;
        normalData[outIdx + 3] = 255;

        const roughVal = clamp(0.31 + brushWave * 0.03, 0.25, 0.38);
        const roughByte = Math.round(roughVal * 255);
        roughData[outIdx] = roughByte;
        roughData[outIdx + 1] = roughByte;
        roughData[outIdx + 2] = roughByte;
        roughData[outIdx + 3] = 255;

        const grain = 1 + brushWave * 0.028;
        albedoData[outIdx] = Math.round(clamp(alloy.bandRgb[0] * grain, 0, 255));
        albedoData[outIdx + 1] = Math.round(clamp(alloy.bandRgb[1] * grain, 0, 255));
        albedoData[outIdx + 2] = Math.round(clamp(alloy.bandRgb[2] * grain, 0, 255));
        albedoData[outIdx + 3] = 255;
      }
    }
  }

  const configureTex = (
    data: Uint8Array,
    isColor: boolean
  ): THREE.DataTexture => {
    const tex = new THREE.DataTexture(data, texW, texH, THREE.RGBAFormat);
    tex.flipY = true;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = Math.min(16, Math.max(1, maxAnisotropy));
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const albedoMap = configureTex(albedoData, true);
  const normalMap = configureTex(normalData, false);
  const roughnessMap = configureTex(roughData, false);

  return {
    albedoMap,
    normalMap,
    roughnessMap,
    maxCarveDepthMm,
    textureWidth: texW,
    textureHeight: texH,
    dispose: () => {
      albedoMap.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}
