import * as THREE from 'three';
import type { BiomeId, TerrainCollider, TerrainSystem } from '../types';

const WORLD_SIZE = 240;
const TERRAIN_SEGMENTS = 192;
const WATER_SIZE = 560;
const WATER_SEGMENTS = 128;
const ISLAND_RADIUS = 95;
const WATER_LEVEL = 0;

// Deterministic 256-entry permutation table for fast, artifact-free 2D gradient noise
const PERM_BASE = [
  151, 160, 137, 91, 90, 15, 131, 13, 201, 95, 96, 53, 194, 233, 7, 225,
  140, 36, 103, 30, 69, 142, 8, 99, 37, 240, 21, 10, 23, 190, 6, 148,
  247, 120, 234, 75, 0, 26, 197, 62, 94, 252, 219, 203, 117, 35, 11, 32,
  57, 177, 33, 88, 237, 149, 56, 87, 174, 20, 125, 136, 171, 168, 68, 175,
  74, 165, 71, 134, 139, 48, 27, 166, 77, 146, 158, 231, 83, 111, 229, 122,
  60, 211, 133, 230, 220, 105, 92, 41, 55, 46, 245, 40, 244, 102, 143, 54,
  65, 25, 63, 161, 1, 216, 80, 73, 209, 76, 132, 187, 208, 89, 18, 169,
  200, 196, 135, 130, 116, 188, 159, 86, 164, 100, 109, 198, 173, 186, 3, 64,
  52, 217, 226, 250, 124, 123, 5, 202, 38, 147, 118, 126, 255, 82, 85, 212,
  207, 206, 59, 227, 47, 16, 58, 17, 182, 189, 28, 42, 223, 183, 170, 213,
  119, 248, 152, 2, 44, 154, 163, 70, 221, 153, 101, 155, 167, 43, 172, 9,
  129, 22, 39, 253, 19, 98, 108, 110, 79, 113, 224, 232, 178, 185, 112, 104,
  218, 246, 97, 228, 251, 34, 242, 193, 238, 210, 144, 12, 191, 179, 162, 241,
  81, 51, 145, 235, 249, 14, 239, 107, 49, 192, 214, 31, 181, 199, 106, 157,
  184, 84, 204, 176, 115, 121, 50, 45, 127, 4, 150, 254, 138, 236, 205, 93,
  222, 114, 67, 29, 24, 72, 243, 141, 128, 195, 78, 66, 215, 61, 156, 180,
];

const PERM = new Uint8Array(512);
for (let i = 0; i < 512; i++) {
  PERM[i] = PERM_BASE[i & 255];
}

const GRAD_X = [1, -1, 1, -1, 1, -1, 0, 0];
const GRAD_Y = [1, 1, -1, -1, 0, 0, 1, -1];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function noise2D(x: number, y: number): number {
  const xi = Math.floor(x) & 255;
  const yi = Math.floor(y) & 255;
  const xf = x - Math.floor(x);
  const yf = y - Math.floor(y);

  const u = fade(xf);
  const v = fade(yf);

  const aa = PERM[PERM[xi] + yi] & 7;
  const ab = PERM[PERM[xi] + yi + 1] & 7;
  const ba = PERM[PERM[xi + 1] + yi] & 7;
  const bb = PERM[PERM[xi + 1] + yi + 1] & 7;

  const x1 = lerp(
    GRAD_X[aa] * xf + GRAD_Y[aa] * yf,
    GRAD_X[ba] * (xf - 1) + GRAD_Y[ba] * yf,
    u
  );
  const x2 = lerp(
    GRAD_X[ab] * xf + GRAD_Y[ab] * (yf - 1),
    GRAD_X[bb] * (xf - 1) + GRAD_Y[bb] * (yf - 1),
    u
  );

  return lerp(x1, x2, v);
}

function fbm2D(x: number, y: number, octaves = 4, lacunarity = 2.02, gain = 0.5): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2D(x * freq, y * freq);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

/**
 * Tileable periodic 2D gradient noise over normalized coordinates u, v in [0, 1).
 * Wrapping lattice indices modulo integer period guarantees zero texture seams.
 */
function tileableNoise2D(u: number, v: number, periodX: number, periodY = periodX): number {
  const x = u * periodX;
  const y = v * periodY;
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const xf = x - fx;
  const yf = y - fy;

  const xi0 = ((fx % periodX) + periodX) % periodX;
  const yi0 = ((fy % periodY) + periodY) % periodY;
  const xi1 = (xi0 + 1) % periodX;
  const yi1 = (yi0 + 1) % periodY;

  const p0 = PERM[xi0 & 255];
  const p1 = PERM[xi1 & 255];

  const aa = PERM[(p0 + (yi0 & 255)) & 255] & 7;
  const ab = PERM[(p0 + (yi1 & 255)) & 255] & 7;
  const ba = PERM[(p1 + (yi0 & 255)) & 255] & 7;
  const bb = PERM[(p1 + (yi1 & 255)) & 255] & 7;

  const su = fade(xf);
  const sv = fade(yf);

  const x1 = lerp(
    GRAD_X[aa] * xf + GRAD_Y[aa] * yf,
    GRAD_X[ba] * (xf - 1) + GRAD_Y[ba] * yf,
    su
  );
  const x2 = lerp(
    GRAD_X[ab] * xf + GRAD_Y[ab] * (yf - 1),
    GRAD_X[bb] * (xf - 1) + GRAD_Y[bb] * (yf - 1),
    su
  );

  return lerp(x1, x2, sv);
}

function tileableFbm2D(u: number, v: number, basePeriod: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileableNoise2D(u, v, period, period);
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

/**
 * Generates seamless 512x512 procedural ground micro-detail textures:
 * - albedoMap: warm-neutral velvety grass/sand/soil grain multiplied over vertex colors
 * - bumpMap: matching relief heightfield for subtle tactile ground micro-shading
 */
function createGroundMicroTextures(): {
  albedoMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const albedoCtx = albedoCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bumpCtx = bumpCanvas.getContext('2d');

  if (!albedoCtx || !bumpCtx) {
    const fallback = new THREE.CanvasTexture(albedoCanvas);
    return { albedoMap: fallback, bumpMap: fallback };
  }

  const albedoImg = albedoCtx.createImageData(size, size);
  const bumpImg = bumpCtx.createImageData(size, size);
  const aData = albedoImg.data;
  const bData = bumpImg.data;

  for (let py = 0; py < size; py++) {
    const v = py / size;
    for (let px = 0; px < size; px++) {
      const u = px / size;

      // Multi-scale organic turf/soil mottling
      const macro = tileableFbm2D(u, v, 8, 3);
      // Soft velvety blade/ripple grain in two slightly crossed orientations
      const bladesA = tileableNoise2D(u, v, 36, 18);
      const bladesB = tileableNoise2D(u, v, 24, 54);
      // Fine mineral sand & soil pore speckles
      const micro = tileableNoise2D(u, v, 72, 72);
      const pores = tileableNoise2D(u + 0.13, v + 0.37, 128, 128);

      const relief = clamp(
        0.5 + macro * 0.48 + bladesA * 0.24 + bladesB * 0.18 + micro * 0.22 + pores * 0.14,
        0,
        1
      );

      // Keep albedo luminance bright (218..255) so vertex colors remain vibrant while micro-grain reads clearly
      const baseVal = 236 + (relief - 0.5) * 44;
      // Subtle warm sunlit tip vs cool mossy pocket tinting
      const warmTint = (bladesA + macro * 0.5) * 8;
      const r = clamp(Math.round(baseVal + warmTint * 0.65), 206, 255);
      const g = clamp(Math.round(baseVal + warmTint * 0.95), 210, 255);
      const b = clamp(Math.round(baseVal - warmTint * 0.45), 204, 255);

      const idx = (py * size + px) * 4;
      aData[idx] = r;
      aData[idx + 1] = g;
      aData[idx + 2] = b;
      aData[idx + 3] = 255;

      const bumpByte = clamp(Math.round(relief * 238 + 8), 0, 255);
      bData[idx] = bumpByte;
      bData[idx + 1] = bumpByte;
      bData[idx + 2] = bumpByte;
      bData[idx + 3] = 255;
    }
  }

  albedoCtx.putImageData(albedoImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.RepeatWrapping;
  albedoMap.repeat.set(44, 44);
  albedoMap.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(44, 44);
  bumpMap.anisotropy = 4;

  return { albedoMap, bumpMap };
}

/**
 * Generates a seamless 256x256 tangent-space normal map of gentle ocean ripples.
 */
function createWaterNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const heights = new Float32Array(size * size);

  for (let py = 0; py < size; py++) {
    const v = py / size;
    for (let px = 0; px < size; px++) {
      const u = px / size;
      const swell =
        Math.sin((u * 4 + v * 2) * Math.PI * 2) * 0.22 +
        Math.cos((u * 3 - v * 5) * Math.PI * 2) * 0.18;
      const ripples =
        tileableNoise2D(u, v, 8, 8) * 0.45 +
        tileableNoise2D(u + 0.27, v + 0.61, 16, 16) * 0.32 +
        tileableNoise2D(u + 0.53, v + 0.19, 32, 32) * 0.16;
      heights[py * size + px] = swell + ripples;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new THREE.CanvasTexture(canvas);
  }

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const strength = 2.6;

  for (let py = 0; py < size; py++) {
    const pyPrev = (py - 1 + size) % size;
    const pyNext = (py + 1) % size;
    for (let px = 0; px < size; px++) {
      const pxPrev = (px - 1 + size) % size;
      const pxNext = (px + 1) % size;

      const hL = heights[py * size + pxPrev];
      const hR = heights[py * size + pxNext];
      const hD = heights[pyPrev * size + px];
      const hU = heights[pyNext * size + px];

      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (py * size + px) * 4;
      data[idx] = clamp(Math.round((dx * invLen * 0.5 + 0.5) * 255), 0, 255);
      data[idx + 1] = clamp(Math.round((dy * invLen * 0.5 + 0.5) * 255), 0, 255);
      data[idx + 2] = clamp(Math.round((dz * invLen * 0.5 + 0.5) * 255), 0, 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  const normalMap = new THREE.CanvasTexture(canvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(28, 28);
  normalMap.anisotropy = 4;
  return normalMap;
}

interface BiomeWeights {
  meadow: number;
  forest: number;
  crystal: number;
  hilltop: number;
  coveMask: number;
}

function computeBiomeWeights(x: number, z: number): BiomeWeights {
  const rawHill =
    smoothstep(-22, -33, z) * (1 - smoothstep(42, 70, Math.abs(x)));
  const rawForest =
    smoothstep(-14, -26, x) * (1 - 0.85 * rawHill);
  const rawCrystal =
    smoothstep(18, 28, x) *
    smoothstep(-26, -15, z) *
    (1 - smoothstep(24, 37, z));

  const others = rawHill + rawForest + rawCrystal;
  const rawMeadow = Math.max(0, 1 - Math.min(1, others));

  const sum = rawHill + rawForest + rawCrystal + rawMeadow || 1;
  const coveMask =
    smoothstep(22, 46, z) * (1 - smoothstep(18, 44, Math.abs(x)));

  return {
    meadow: rawMeadow / sum,
    forest: rawForest / sum,
    crystal: rawCrystal / sum,
    hilltop: rawHill / sum,
    coveMask,
  };
}

function computeCoastRadius(x: number, z: number, r: number, coveMask: number): number {
  const invR = r > 0.0001 ? 1 / r : 0;
  const nx = x * invR;
  const nz = z * invR;

  const organic =
    7.5 * fbm2D(nx * 2.1 + 3.1, nz * 2.1 - 1.7, 3) +
    3.0 * noise2D(nx * 4.3 - 2.2, nz * 4.3 + 5.4);

  // Pull coastline inward on the south side to form the wide crescent Golden Cove
  const coveIndent = 20.0 * coveMask;
  // Slightly bulge out twin sandy headlands flanking the cove for scenic lighthouse placement
  const headlandBulge =
    6.5 *
    smoothstep(34, 58, z) *
    (smoothstep(18, 30, Math.abs(x)) * (1 - smoothstep(32, 48, Math.abs(x))));

  return 90.0 + organic - coveIndent + headlandBulge;
}

function rampCenterX(z: number): number {
  return 2.4 * Math.sin((z + 52) * 0.085);
}

function sampleTerrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const weights = computeBiomeWeights(x, z);
  const coastR = computeCoastRadius(x, z, r, weights.coveMask);
  const normR = r / coastR;

  // 1. Meadow (central sunlit rolling hills + flat spawn clearing around origin)
  let hMeadow =
    4.0 +
    1.5 * fbm2D(x * 0.032 + 1.2, z * 0.032 - 0.8, 3) +
    0.6 * fbm2D(x * 0.068 - 2.0, z * 0.068 + 1.1, 2);
  const spawnFlat = 1 - smoothstep(6.5, 15.0, r);
  hMeadow = lerp(hMeadow, 3.4, spawnFlat);

  // 2. Whispering Forest (western deeper-green hills + gentle mossy hollow for log bridge)
  let hForest =
    5.6 +
    2.45 * fbm2D(x * 0.035 - 4.1, z * 0.035 + 2.3, 4) +
    0.75 * fbm2D(x * 0.08 + 1.5, z * 0.08 - 3.2, 2);
  const streamDip = Math.exp(-(((x + 36) * (x + 36)) / 24 + ((z - 6) * (z - 6)) / 95));
  hForest -= 1.35 * streamDip;

  // 3. Crystal Grove (eastern mossy-lavender valley with soft walkable rock terraces)
  const hCrystalRaw =
    5.9 +
    2.7 * fbm2D(x * 0.038 + 8.5, z * 0.038 + 4.2, 3) +
    0.7 * noise2D(x * 0.09, z * 0.09);
  const terraceStep = 1.6;
  const terraceFrac = ((hCrystalRaw % terraceStep) + terraceStep) % terraceStep / terraceStep;
  const hCrystalTerraced =
    Math.floor(hCrystalRaw / terraceStep) * terraceStep +
    smoothstep(0.14, 0.72, terraceFrac) * terraceStep;
  const hCrystal = lerp(hCrystalRaw, hCrystalTerraced, 0.54);

  // 4. Starlight Hilltop (northern peak ridge 10..18 + flat lookout plateau at (0, -56))
  let hHilltop =
    13.0 +
    3.0 * fbm2D(x * 0.036 + 2.0, z * 0.036 - 6.0, 3) +
    2.1 * Math.exp(-((x * x) / 340 + ((z + 56) * (z + 56)) / 210));
  const summitDist = Math.hypot(x, z + 56);
  const summitFlat = 1 - smoothstep(8.0, 15.0, summitDist);
  hHilltop = lerp(hHilltop, 16.0, summitFlat);

  // Blend biome elevations smoothly
  let hLand =
    weights.meadow * hMeadow +
    weights.forest * hForest +
    weights.crystal * hCrystal +
    weights.hilltop * hHilltop;

  // Walkable gentle ramp connecting central Meadow (z ~ -15, y ~ 4.1) to Starlight Peak (z ~ -50, y ~ 16.0)
  const rampT = clamp((-15 - z) / 35, 0, 1);
  const rampCurve = lerp(rampT, rampT * rampT * (3 - 2 * rampT), 0.42);
  const rampTargetY = lerp(4.0, 16.0, rampCurve);
  const rampDx = Math.abs(x - rampCenterX(z));
  const rampMask =
    (1 - smoothstep(4.2, 10.8, rampDx)) *
    smoothstep(-12, -18, z) *
    (1 - smoothstep(-49, -55, z));
  hLand = lerp(hLand, rampTargetY, rampMask);

  // Southern sandy cove low beach gradient for z > 30
  const southFlatMask = smoothstep(26, 44, z) * (1 - smoothstep(22, 52, Math.abs(x)));
  hLand = lerp(hLand, 1.55 + 0.35 * noise2D(x * 0.05, z * 0.05), southFlatMask * 0.78);

  // Lighthouse sandy headland bump at (-26, 53) so lighthouse sits comfortably above tide
  const headlandDist = Math.hypot(x + 26, z - 53);
  const headlandLift = 1 - smoothstep(5.5, 13.0, headlandDist);
  hLand = Math.max(hLand, lerp(0, 2.55, headlandLift));

  // Coastal slope & underwater seabed shelf
  if (normR >= 1.0) {
    const seaT = smoothstep(1.0, 1.34, normR);
    const seabed = -5.4 * seaT + 0.35 * fbm2D(x * 0.05, z * 0.05, 2) * seaT;
    return Math.min(-0.02, seabed);
  }

  // Smooth beach skirt tapering down to waterLevel = 0 at normR = 1.0
  const beachStart = lerp(0.76, 0.56, weights.coveMask);
  const shoreFade = 1 - smoothstep(beachStart, 1.0, normR);
  // Gentle curved beach slope near 0..2.1 that lands cleanly at 0 at normR = 1.0
  const sandySlope =
    2.05 * Math.pow(clamp((1.0 - normR) / (1.0 - beachStart), 0, 1), 0.92) +
    headlandLift * 1.15 * (1 - smoothstep(0.95, 1.0, normR));
  const shoreMix = smoothstep(beachStart - 0.05, beachStart + 0.12, normR);

  return lerp(hLand, sandySlope, shoreMix) * clamp(shoreFade + (1 - shoreMix), 0, 1);
}

function determineBiomeAt(x: number, z: number, height: number): BiomeId {
  if (height < WATER_LEVEL) {
    return 'water';
  }

  const weights = computeBiomeWeights(x, z);
  const inSouthCove = z > 35 && Math.abs(x) < 44;
  if (height <= 2.15 || (inSouthCove && height <= 2.45)) {
    return 'beach';
  }

  // Pick dominant land biome
  if (weights.hilltop >= weights.forest && weights.hilltop >= weights.crystal && weights.hilltop >= weights.meadow) {
    return 'hilltop';
  }
  if (weights.crystal >= weights.forest && weights.crystal >= weights.meadow) {
    return 'crystal_grove';
  }
  if (weights.forest >= weights.meadow) {
    return 'forest';
  }
  return 'meadow';
}

function computeSmoothTerrainNormals(
  posAttr: THREE.BufferAttribute,
  normalAttr: THREE.BufferAttribute
): void {
  const eps = 0.35;
  const invTwoEps = 1 / (2 * eps);
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const hL = sampleTerrainHeight(x - eps, z);
    const hR = sampleTerrainHeight(x + eps, z);
    const hD = sampleTerrainHeight(x, z - eps);
    const hU = sampleTerrainHeight(x, z + eps);

    const nx = (hL - hR) * invTwoEps;
    const ny = 1.0;
    const nz = (hD - hU) * invTwoEps;
    const invLen = 1 / Math.hypot(nx, ny, nz);
    normalAttr.setXYZ(i, nx * invLen, ny * invLen, nz * invLen);
  }
  normalAttr.needsUpdate = true;
}

function buildTerrainColors(
  geometry: THREE.BufferGeometry,
  posAttr: THREE.BufferAttribute,
  normalAttr: THREE.BufferAttribute
): void {
  const count = posAttr.count;
  const colors = new Float32Array(count * 3);

  const cMeadowA = new THREE.Color('#6ec95b');
  const cMeadowB = new THREE.Color('#8be068');
  const cForestA = new THREE.Color('#3a8748');
  const cForestB = new THREE.Color('#509e55');
  const cCrystalA = new THREE.Color('#7b70ba');
  const cCrystalB = new THREE.Color('#5ea8a2');
  const cHillA = new THREE.Color('#6db87a');
  const cHillB = new THREE.Color('#a4c4b5');
  const cBeachDry = new THREE.Color('#f7e0a3');
  const cBeachWet = new THREE.Color('#e3c178');
  const cSeabed = new THREE.Color('#68b8a8');
  const cRockWarm = new THREE.Color('#9c9186');
  const cRockCrystal = new THREE.Color('#8274a6');
  const cPath = new THREE.Color('#c7ba8b');

  const tmp = new THREE.Color();
  const tmp2 = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const ny = normalAttr.getY(i);

    const micro = 0.5 + 0.5 * fbm2D(x * 0.085 + 4.7, z * 0.085 - 2.3, 2);
    const w = computeBiomeWeights(x, z);

    // Biome turf blend
    const colMeadow = tmp.copy(cMeadowA).lerp(cMeadowB, micro);
    const colForest = tmp2.copy(cForestA).lerp(cForestB, micro);

    const r =
      colMeadow.r * w.meadow +
      colForest.r * w.forest +
      lerp(cCrystalA.r, cCrystalB.r, micro) * w.crystal +
      lerp(cHillA.r, cHillB.r, micro) * w.hilltop;
    const g =
      colMeadow.g * w.meadow +
      colForest.g * w.forest +
      lerp(cCrystalA.g, cCrystalB.g, micro) * w.crystal +
      lerp(cHillA.g, cHillB.g, micro) * w.hilltop;
    const b =
      colMeadow.b * w.meadow +
      colForest.b * w.forest +
      lerp(cCrystalA.b, cCrystalB.b, micro) * w.crystal +
      lerp(cHillA.b, cHillB.b, micro) * w.hilltop;

    tmp.setRGB(r, g, b);

    // Subtle sunlit dirt/grass trail tint along the hilltop ramp
    const rampDx = Math.abs(x - rampCenterX(z));
    const onRamp =
      (1 - smoothstep(2.2, 5.2, rampDx)) *
      smoothstep(-12, -17, z) *
      (1 - smoothstep(-50, -54, z));
    if (onRamp > 0.01) {
      tmp.lerp(cPath, onRamp * 0.55);
    }

    // Coastal beach sand & underwater seabed
    const beachFactor = 1 - smoothstep(1.65, 2.55, y);
    if (beachFactor > 0.001) {
      const wetFactor = 1 - smoothstep(-0.2, 0.55, y);
      tmp2.copy(cBeachDry).lerp(cBeachWet, wetFactor);
      if (y < -0.15) {
        tmp2.lerp(cSeabed, smoothstep(-0.15, -2.5, y));
      }
      tmp.lerp(tmp2, beachFactor);
    }

    // Steep cliff / terrace wall rock coloring
    const slopeFactor = smoothstep(0.84, 0.62, ny) * smoothstep(1.2, 2.6, y);
    if (slopeFactor > 0.001) {
      tmp2.copy(cRockWarm).lerp(cRockCrystal, w.crystal);
      tmp.lerp(tmp2, slopeFactor * 0.85);
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function createWaterMesh(): {
  waterMesh: THREE.Mesh;
  waterUniforms: { uTime: { value: number } };
} {
  const geom = new THREE.PlaneGeometry(WATER_SIZE, WATER_SIZE, WATER_SEGMENTS, WATER_SEGMENTS);
  geom.rotateX(-Math.PI / 2);

  const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;
  const count = posAttr.count;
  const colors = new Float32Array(count * 4);
  const depths = new Float32Array(count);

  const cFoam = new THREE.Color('#c8fff8');
  const cShallow = new THREE.Color('#4af0de');
  const cMid = new THREE.Color('#23c4db');
  const cDeep = new THREE.Color('#167db8');
  const tmp = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const terrainH = sampleTerrainHeight(x, z);
    const depth = Math.max(0, WATER_LEVEL - terrainH);
    depths[i] = depth;

    if (depth < 0.4) {
      const t = smoothstep(0, 0.4, depth);
      tmp.copy(cFoam).lerp(cShallow, t);
    } else if (depth < 2.3) {
      const t = smoothstep(0.4, 2.3, depth);
      tmp.copy(cShallow).lerp(cMid, t);
    } else {
      const t = smoothstep(2.3, 5.4, depth);
      tmp.copy(cMid).lerp(cDeep, t);
    }

    const alpha =
      terrainH > 0.35
        ? 0.25
        : lerp(0.46, 0.94, smoothstep(0, 4.4, depth));

    colors[i * 4] = tmp.r;
    colors[i * 4 + 1] = tmp.g;
    colors[i * 4 + 2] = tmp.b;
    colors[i * 4 + 3] = alpha;
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  geom.setAttribute('aWaterDepth', new THREE.BufferAttribute(depths, 1));

  const waterNormalTex = createWaterNormalTexture();
  const waterUniforms = {
    uTime: { value: 0 },
  };

  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    normalMap: waterNormalTex,
    normalScale: new THREE.Vector2(0.44, 0.44),
    roughness: 0.12,
    metalness: 0.15,
    clearcoat: 0.72,
    clearcoatRoughness: 0.08,
    ior: 1.333,
    reflectivity: 0.9,
    transparent: true,
    opacity: 1.0,
    depthWrite: false,
    flatShading: false,
  });

  material.customProgramCacheKey = () => 'starlight_water_v2';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterUniforms.uTime;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aWaterDepth;
        varying float vWaterDepth;
        varying vec3 vWaterWorldPos;
        uniform float uTime;`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        float shoreAtten = smoothstep(0.0, 1.35, aWaterDepth);
        float wDx = (cos(position.x * 0.21 + uTime * 1.35) * 0.036 + sin((position.x + position.z) * 0.14 - uTime * 0.95) * 0.026) * shoreAtten;
        float wDz = (sin(position.z * 0.19 - uTime * 1.15) * 0.036 + sin((position.x + position.z) * 0.14 - uTime * 0.95) * 0.026) * shoreAtten;
        objectNormal = normalize(vec3(-wDx, 1.0, -wDz));`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float waveAmp = mix(0.28, 1.0, smoothstep(0.0, 1.35, aWaterDepth));
        float wave1 = sin(position.x * 0.21 + uTime * 1.35) * 0.075;
        float wave2 = cos(position.z * 0.19 - uTime * 1.15) * 0.065;
        float wave3 = sin((position.x - position.z) * 0.13 + uTime * 0.85) * 0.045;
        transformed.y += (wave1 + wave2 + wave3) * waveAmp;
        vWaterDepth = aWaterDepth;
        vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vWaterDepth;
        varying vec3 vWaterWorldPos;
        uniform float uTime;`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#ifdef USE_NORMALMAP_TANGENTSPACE
          vec2 uvRippleA = vNormalMapUv + vec2(uTime * 0.024, uTime * 0.015);
          vec2 uvRippleB = vNormalMapUv * 1.52 + vec2(-uTime * 0.018, uTime * 0.028);
          vec3 mapNA = texture2D( normalMap, uvRippleA ).xyz * 2.0 - 1.0;
          vec3 mapNB = texture2D( normalMap, uvRippleB ).xyz * 2.0 - 1.0;
          vec3 mapN = normalize(vec3((mapNA.xy + mapNB.xy) * 0.68, mapNA.z + mapNB.z));
          mapN.xy *= normalScale;
          normal = normalize( tbn * mapN );
        #endif`
      )
      .replace(
        '#include <clearcoat_normal_fragment_maps>',
        `#ifdef USE_CLEARCOAT
          clearcoatNormal = normal;
        #endif`
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          // Grazing-angle sky reflection Fresnel sheen driven by actual sky irradiance
          float viewDot = saturate(dot(geometryNormal, geometryViewDir));
          float fresnel = pow(1.0 - viewDot, 3.6);
          vec3 skyIrr = vec3(0.72);
          #ifdef RE_IndirectDiffuse
            skyIrr = irradiance * 0.46;
          #endif
          float skyLum = clamp(max(skyIrr.r, max(skyIrr.g, skyIrr.b)), 0.14, 1.15);
          vec3 skyReflection = mix(vec3(0.38, 0.85, 0.96), vec3(0.72, 0.93, 1.0), fresnel) * skyLum;
          outgoingLight = mix(outgoingLight, skyReflection, fresnel * 0.52);

          // Gentle sparkling sun glints across animated wave crests
          float directSpecLum = max(reflectedLight.directSpecular.r, max(reflectedLight.directSpecular.g, reflectedLight.directSpecular.b));
          #ifdef USE_CLEARCOAT
            directSpecLum += max(clearcoatSpecularDirect.r, max(clearcoatSpecularDirect.g, clearcoatSpecularDirect.b));
          #endif
          float sparkleMask = 0.45 + 0.55 * sin(vWaterWorldPos.x * 1.85 + uTime * 2.2) * cos(vWaterWorldPos.z * 2.05 - uTime * 1.9);
          float sunGlint = smoothstep(0.16, 0.95, directSpecLum) * sparkleMask;
          outgoingLight += vec3(1.0, 0.98, 0.88) * sunGlint * 0.65;

          // Subtle lacy shoreline foam shimmer kissing the beach
          if (vWaterDepth < 0.65) {
            float shoreBand = 1.0 - smoothstep(0.05, 0.65, vWaterDepth);
            float foamWave = sin(vWaterDepth * 15.0 - uTime * 2.4 + sin(vWaterWorldPos.x * 0.35 + vWaterWorldPos.z * 0.35) * 1.4);
            float lacyFoam = shoreBand * smoothstep(0.25, 0.85, foamWave) * clamp(skyLum, 0.2, 1.0);
            outgoingLight = mix(outgoingLight, vec3(0.95, 1.0, 0.99), lacyFoam * 0.45);
            diffuseColor.a = clamp(diffuseColor.a + lacyFoam * 0.28, 0.0, 0.98);
          }
        }
        #include <opaque_fragment>`
      );
  };

  const waterMesh = new THREE.Mesh(geom, material);
  waterMesh.position.y = WATER_LEVEL;
  waterMesh.receiveShadow = true;
  waterMesh.renderOrder = 2;

  return { waterMesh, waterUniforms };
}

export function createTerrain(scene: THREE.Scene): TerrainSystem {
  const geometry = new THREE.PlaneGeometry(
    WORLD_SIZE,
    WORLD_SIZE,
    TERRAIN_SEGMENTS,
    TERRAIN_SEGMENTS
  );
  geometry.rotateX(-Math.PI / 2);

  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    posAttr.setY(i, sampleTerrainHeight(x, z));
  }

  const normalAttr = geometry.getAttribute('normal') as THREE.BufferAttribute;
  computeSmoothTerrainNormals(posAttr, normalAttr);
  buildTerrainColors(geometry, posAttr, normalAttr);

  const groundTextures = createGroundMicroTextures();
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: groundTextures.albedoMap,
    bumpMap: groundTextures.bumpMap,
    bumpScale: 0.14,
    roughness: 0.86,
    metalness: 0.02,
    flatShading: false,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);

  const { waterMesh, waterUniforms } = createWaterMesh();
  scene.add(waterMesh);

  const colliders: TerrainCollider[] = [];

  return {
    mesh,
    waterMesh,
    islandRadius: ISLAND_RADIUS,
    waterLevel: WATER_LEVEL,

    getHeightAt(x: number, z: number): number {
      return sampleTerrainHeight(x, z);
    },

    getNormalAt(x: number, z: number, out?: THREE.Vector3): THREE.Vector3 {
      const eps = 0.25;
      const hL = sampleTerrainHeight(x - eps, z);
      const hR = sampleTerrainHeight(x + eps, z);
      const hD = sampleTerrainHeight(x, z - eps);
      const hU = sampleTerrainHeight(x, z + eps);

      const target = out ?? new THREE.Vector3();
      return target.set(hL - hR, 2 * eps, hD - hU).normalize();
    },

    getBiomeAt(x: number, z: number): BiomeId {
      const h = sampleTerrainHeight(x, z);
      return determineBiomeAt(x, z, h);
    },

    addCollider(collider: TerrainCollider): void {
      colliders.push(collider);
    },

    getColliders(): TerrainCollider[] {
      return colliders;
    },

    update(time: number, _dt: number): void {
      waterUniforms.uTime.value = time;
    },
  };
}
