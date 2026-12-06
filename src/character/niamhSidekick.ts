import * as THREE from 'three';
import type { TerrainSystem } from '../types';

export interface NiamhSidekickHandle {
  root: THREE.Group;
  update(
    dt: number,
    elapsedTime: number,
    playerPos: THREE.Vector3,
    playerFacingYaw: number,
    isPlayerWaving: boolean,
    playerJustScored: boolean,
  ): void;
}

type NiamhAnimState = 'idle' | 'walk' | 'run' | 'swim' | 'wave' | 'cheer';

interface HeartParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  velocity: THREE.Vector3;
  age: number;
  lifetime: number;
  swayPhase: number;
  baseScale: number;
}

const COLORS = {
  // Fair luminous Irish/Scandinavian porcelain-peach complexion
  skin: '#ffe5da',
  skinWarm: '#f7cfc0',
  skinInnerEar: '#efbaa9',
  cheekBlush: '#f59fa8',
  lip: '#d97f85',
  lowerLipTint: '#e99fa4',
  lash: '#3d251b',
  eyebrow: '#b87648',
  sclera: '#ffffff',

  // Rich strawberry-blonde / blonde slightly gingery palette
  hairBase: '#e8b878',
  hairHighlight: '#f5d29c',
  hairCopper: '#d4925a',

  // Cozy stylish Irish outdoor adventure outfit
  parka: '#6f9982',
  parkaTrim: '#577d69',
  parkaLining: '#527462',
  sweater: '#f6f0e4',
  sweaterShade: '#e7dfd0',
  leggings: '#3a414c',
  bootLeather: '#9c6b45',
  bootDarkSole: '#453226',
  bootCuff: '#f2eadb',
  brassHardware: '#d9b574',
  woodToggle: '#7d5336',
} as const;

const NIAMH_RADIUS = 0.44;
const BASE_HIP_Y = 0.90;
const CHEER_DURATION = 1.4;
const TELEPORT_THRESHOLD = 28.0;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function enableShadows(object: THREE.Object3D): void {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

function createTaperedTubeGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  tubularSegments: number,
  radialSegments: number,
  radiusFn: (t: number) => number,
  scaleX = 1,
  scaleZ = 1,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const P = new THREE.Vector3();
  const vertex = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, P);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const r = Math.max(0.0005, radiusFn(t));

    for (let j = 0; j <= radialSegments; j++) {
      const v = (j / radialSegments) * Math.PI * 2;
      const sin = Math.sin(v) * scaleZ;
      const cos = -Math.cos(v) * scaleX;

      vertex.x = P.x + r * (cos * N.x + sin * B.x);
      vertex.y = P.y + r * (cos * N.y + sin * B.y);
      vertex.z = P.z + r * (cos * N.z + sin * B.z);

      positions.push(vertex.x, vertex.y, vertex.z);
      uvs.push(j / radialSegments, t);
    }
  }

  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = (radialSegments + 1) * i + j;
      const b = (radialSegments + 1) * (i + 1) + j;
      const c = (radialSegments + 1) * (i + 1) + (j + 1);
      const d = (radialSegments + 1) * i + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  // Smooth rounded end caps
  const startCenterIdx = positions.length / 3;
  curve.getPointAt(0, P);
  positions.push(P.x, P.y, P.z);
  uvs.push(0.5, 0);
  for (let j = 0; j < radialSegments; j++) {
    indices.push(startCenterIdx, j + 1, j);
  }

  const endCenterIdx = positions.length / 3;
  curve.getPointAt(1, P);
  positions.push(P.x, P.y, P.z);
  uvs.push(0.5, 1);
  const lastRingStart = tubularSegments * (radialSegments + 1);
  for (let j = 0; j < radialSegments; j++) {
    indices.push(endCenterIdx, lastRingStart + j, lastRingStart + j + 1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createBlueGreenIrisTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;

    // Bright clear blue-green sea-glass iris gradient
    const grad = ctx.createRadialGradient(cx, cy + 10, size * 0.08, cx, cy, size * 0.5);
    grad.addColorStop(0.0, '#102026');
    grad.addColorStop(0.36, '#132830');
    grad.addColorStop(0.41, '#68cbbd');
    grad.addColorStop(0.58, '#41b0b4');
    grad.addColorStop(0.8, '#28859a');
    grad.addColorStop(0.94, '#1a5363');
    grad.addColorStop(1.0, '#143e4b');

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle Nordic/Celtic central amber-gold halo around pupil
    const innerRing = ctx.createRadialGradient(cx, cy, size * 0.16, cx, cy, size * 0.31);
    innerRing.addColorStop(0.0, 'rgba(218, 206, 145, 0)');
    innerRing.addColorStop(0.45, 'rgba(222, 205, 138, 0.28)');
    innerRing.addColorStop(1.0, 'rgba(104, 203, 189, 0)');
    ctx.fillStyle = innerRing;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.32, 0, Math.PI * 2);
    ctx.fill();

    // Fine iris radial fibers
    for (let i = 0; i < 42; i++) {
      const a = (i / 42) * Math.PI * 2;
      ctx.strokeStyle =
        i % 2 === 0 ? 'rgba(182, 245, 236, 0.24)' : 'rgba(24, 92, 108, 0.28)';
      ctx.lineWidth = i % 3 === 0 ? 1.8 : 1.1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (size * 0.2), cy + Math.sin(a) * (size * 0.2));
      ctx.lineTo(cx + Math.cos(a) * (size * 0.45), cy + Math.sin(a) * (size * 0.45));
      ctx.stroke();
    }

    // Crisp pupil
    ctx.fillStyle = '#0d1a1f';
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.195, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createCableKnitTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  if (cCtx && bCtx) {
    cCtx.fillStyle = COLORS.sweater;
    cCtx.fillRect(0, 0, size, size);

    bCtx.fillStyle = '#707070';
    bCtx.fillRect(0, 0, size, size);

    // Fine vertical rib stitches across the whole sweater
    const ribStep = 8;
    for (let x = 0; x < size; x += ribStep) {
      cCtx.fillStyle = 'rgba(218, 206, 188, 0.34)';
      cCtx.fillRect(x, 0, 2, size);
      bCtx.fillStyle = '#565656';
      bCtx.fillRect(x, 0, 2, size);
    }

    // Braided Irish Aran cable twists in repeating vertical columns
    const colWidth = 64;
    for (let cx = 32; cx < size; cx += colWidth) {
      for (let y = -16; y < size + 16; y += 4) {
        const phase = (y / 48) * Math.PI * 2;
        const offset1 = Math.sin(phase) * 9;
        const offset2 = -offset1;
        const frontFirst = Math.cos(phase) >= 0;

        const drawStrand = (off: number, bright: boolean): void => {
          const sx = cx + off;
          cCtx.fillStyle = bright ? '#fbf7ee' : '#e9e0cf';
          cCtx.beginPath();
          cCtx.ellipse(sx, y, 5.8, 3.2, 0, 0, Math.PI * 2);
          cCtx.fill();

          bCtx.fillStyle = bright ? '#e2e2e2' : '#ababab';
          bCtx.beginPath();
          bCtx.ellipse(sx, y, 5.5, 3.0, 0, 0, Math.PI * 2);
          bCtx.fill();
        };

        if (frontFirst) {
          drawStrand(offset2, false);
          drawStrand(offset1, true);
        } else {
          drawStrand(offset1, false);
          drawStrand(offset2, true);
        }
      }
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2.5, 2.0);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2.5, 2.0);
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

function createLeatherBootTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = COLORS.bootLeather;
    ctx.fillRect(0, 0, size, size);

    // Subtle soft leather burnish gradient & natural grain
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, 'rgba(235, 188, 145, 0.14)');
    grad.addColorStop(0.6, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(1, 'rgba(65, 38, 22, 0.22)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    let s = 7331;
    const rand = (): number => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < 240; i++) {
      ctx.fillStyle =
        i % 2 === 0 ? 'rgba(255, 226, 195, 0.08)' : 'rgba(68, 40, 22, 0.09)';
      ctx.beginPath();
      ctx.arc(rand() * size, rand() * size, 0.9 + rand() * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createSculptedNiamhHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.166, 40, 32);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const skinColor = new THREE.Color(COLORS.skin);
  const warmSkinColor = new THREE.Color(COLORS.skinWarm);
  const blushColor = new THREE.Color(COLORS.cheekBlush);
  const tempColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Graceful oval-heart adult female proportions
    x *= 0.89;
    y *= 1.05;
    z *= 0.95;

    // Gentle cheekbone definition & slender jawline/chin taper
    if (y < 0.03) {
      const lowerWeight = THREE.MathUtils.clamp((0.03 - y) / 0.19, 0, 1);

      // Soft cheekbones slightly outward & forward just under eyes
      const cheekBand = Math.exp(-Math.pow((y + 0.018) / 0.048, 2));
      if (z > 0.02) {
        const sideFactor = THREE.MathUtils.clamp((Math.abs(x) - 0.025) / 0.1, 0, 1);
        x += Math.sign(x) * 0.008 * cheekBand * sideFactor;
        z += 0.011 * cheekBand * sideFactor;
      }

      // Slender tapering jaw & delicate chin
      const jawTaper = THREE.MathUtils.clamp((-0.025 - y) / 0.145, 0, 1);
      x *= 1 - 0.24 * Math.pow(jawTaper, 1.3);
      if (z > 0 && y < -0.08) {
        const chinWeight = THREE.MathUtils.clamp((-0.08 - y) / 0.09, 0, 1);
        z += 0.015 * chinWeight * Math.max(0, 1 - Math.abs(x) * 9);
      }
      if (z < 0) {
        // Clean slender under-jaw & occiput curve
        z *= 1 - 0.08 * lowerWeight;
      }
    }

    // Subtle brow & eye socket recesses so eyes sit naturally
    for (const side of [-1, 1]) {
      const dx = x - side * 0.049;
      const dy = y - 0.012;
      const dz = z - 0.132;
      const eyeDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (eyeDist < 0.044 && z > 0.06) {
        const recess = (1 - eyeDist / 0.044) * 0.011;
        z -= recess;
      }
    }

    pos.setXYZ(i, x, y, z);

    // Subtle airbrushed rosy cheeks + warm peach nose-bridge/chin glow
    tempColor.copy(skinColor);
    const leftCheekDist = Math.hypot((x - 0.072) * 1.05, (y + 0.024) * 1.25, z - 0.118);
    const rightCheekDist = Math.hypot((x + 0.072) * 1.05, (y + 0.024) * 1.25, z - 0.118);
    const cheekDist = Math.min(leftCheekDist, rightCheekDist);
    const cheekWeight = THREE.MathUtils.smoothstep(0.066 - cheekDist, 0, 0.056) * 0.48;
    tempColor.lerp(blushColor, cheekWeight);

    const noseWarmDist = Math.hypot(x, y + 0.015, z - 0.155);
    const warmWeight = THREE.MathUtils.smoothstep(0.042 - noseWarmDist, 0, 0.038) * 0.35;
    tempColor.lerp(warmSkinColor, warmWeight);

    colors[i * 3] = tempColor.r;
    colors[i * 3 + 1] = tempColor.g;
    colors[i * 3 + 2] = tempColor.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function getSweaterProfileRadius(y: number): number {
  // Smooth adult female silhouette from lower hip (y=-0.04) up to turtleneck base (y=0.50)
  const knots: Array<[number, number]> = [
    [-0.04, 0.116],
    [0.03, 0.123],
    [0.10, 0.108],
    [0.18, 0.095], // Natural slender waist
    [0.27, 0.114],
    [0.34, 0.124], // Ribcage / upper chest
    [0.42, 0.123], // Shoulders
    [0.47, 0.092],
    [0.505, 0.054],
  ];

  if (y <= knots[0][0]) return knots[0][1];
  if (y >= knots[knots.length - 1][0]) return knots[knots.length - 1][1];

  for (let i = 0; i < knots.length - 1; i++) {
    const [y0, r0] = knots[i];
    const [y1, r1] = knots[i + 1];
    if (y >= y0 && y <= y1) {
      const t = (y - y0) / (y1 - y0);
      const smooth = t * t * (3 - 2 * t);
      return THREE.MathUtils.lerp(r0, r1, smooth);
    }
  }
  return 0.1;
}

function createSculptedSweaterGeometry(): THREE.BufferGeometry {
  const rows = 28;
  const cols = 36;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const y = THREE.MathUtils.lerp(-0.04, 0.505, v);
    const baseR = getSweaterProfileRadius(y);

    // Subtle bust curve at chest height (y ~ 0.25..0.37)
    const bustBell = Math.exp(-Math.pow((y - 0.305) / 0.068, 2));

    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let rx = baseR * 1.16;
      let rz = baseR * 0.84;
      if (cosT > 0) {
        const frontFactor = Math.pow(cosT, 1.35);
        rz += bustBell * 0.022 * frontFactor;
        rx += bustBell * 0.004 * frontFactor;
      }

      positions.push(sinT * rx, y, cosT * rz);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = r * (cols + 1) + (c + 1);
      const d = (r + 1) * (cols + 1) + c;
      const e = (r + 1) * (cols + 1) + (c + 1);
      indices.push(a, b, d);
      indices.push(b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function getParkaOuterRadius(y: number): number {
  // Tailored sage-emerald outdoor parka with subtle cinched waist & A-line hem flare
  const knots: Array<[number, number]> = [
    [-0.105, 0.150], // Flared hem for smooth leg stride clearance
    [-0.03, 0.144],
    [0.05, 0.138],
    [0.12, 0.125],
    [0.18, 0.114], // Gently cinched waist
    [0.27, 0.132],
    [0.35, 0.141],
    [0.43, 0.140], // Shoulders
    [0.485, 0.105],
    [0.502, 0.076],
  ];

  if (y <= knots[0][0]) return knots[0][1];
  if (y >= knots[knots.length - 1][0]) return knots[knots.length - 1][1];

  for (let i = 0; i < knots.length - 1; i++) {
    const [y0, r0] = knots[i];
    const [y1, r1] = knots[i + 1];
    if (y >= y0 && y <= y1) {
      const t = (y - y0) / (y1 - y0);
      const smooth = t * t * (3 - 2 * t);
      return THREE.MathUtils.lerp(r0, r1, smooth);
    }
  }
  return 0.12;
}

/**
 * Builds a clean, double-walled open parka shell (open down +Z front so the cream
 * cable-knit sweater shows through) with beveled lapels and smooth hem/collar rims.
 */
function createOpenParkaGeometry(): THREE.BufferGeometry {
  const rows = 24;
  const arcSteps = 26;
  const thickness = 0.013;

  // Closed cross-section sample count around the C-shaped open coat slice
  // Outer (arcSteps + 1) -> Inner reversed (arcSteps + 1) -> duplicate first point for seamless wrap
  const ringPts = (arcSteps + 1) * 2 + 1;

  // Build vertical samples including subtle rounded bottom & top bevel rings
  const ySamples: Array<{ y: number; inset: number }> = [];
  ySamples.push({ y: -0.109, inset: thickness * 0.45 });
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    ySamples.push({
      y: THREE.MathUtils.lerp(-0.105, 0.498, t),
      inset: 0,
    });
  }
  ySamples.push({ y: 0.503, inset: thickness * 0.45 });

  const positions: number[] = [];
  const indices: number[] = [];

  const evalPoint = (
    y: number,
    theta: number,
    radialOffset: number,
  ): [number, number, number] => {
    const baseR = getParkaOuterRadius(y) + radialOffset;
    const bustBell = Math.exp(-Math.pow((y - 0.305) / 0.072, 2));
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    const rx = baseR * 1.18 + (cosT > 0 ? bustBell * 0.005 * cosT : 0);
    let rz = baseR * 0.87;
    if (cosT > 0) {
      rz += bustBell * 0.022 * Math.pow(cosT, 1.3);
    }
    return [sinT * rx, y, cosT * rz];
  };

  for (let r = 0; r < ySamples.length; r++) {
    const { y, inset } = ySamples[r];
    const vNorm = THREE.MathUtils.clamp((y - -0.105) / (0.498 - -0.105), 0, 1);
    // Open slightly wider below chest so front sweater drapes visibly
    const openHalfAngle = THREE.MathUtils.lerp(0.56, 0.43, Math.pow(vNorm, 0.85));
    const thetaStart = openHalfAngle;
    const thetaEnd = Math.PI * 2 - openHalfAngle;

    // Outer surface: from +X lapel around back to -X lapel
    for (let c = 0; c <= arcSteps; c++) {
      const u = c / arcSteps;
      const theta = THREE.MathUtils.lerp(thetaStart, thetaEnd, u);
      const edgeBevel =
        c === 0 || c === arcSteps ? -thickness * 0.22 : 0;
      const [px, py, pz] = evalPoint(y, theta, -inset + edgeBevel);
      positions.push(px, py, pz);
    }

    // Inner lining surface: back from -X lapel around inside back to +X lapel
    for (let c = arcSteps; c >= 0; c--) {
      const u = c / arcSteps;
      const theta = THREE.MathUtils.lerp(thetaStart, thetaEnd, u);
      const edgeBevel =
        c === 0 || c === arcSteps ? thickness * 0.22 : 0;
      const [px, py, pz] = evalPoint(y, theta, -thickness + inset + edgeBevel);
      positions.push(px, py, pz);
    }

    // Repeat start point to close cross-section smoothly
    const [sx, sy, sz] = evalPoint(y, thetaStart, -inset - thickness * 0.22);
    positions.push(sx, sy, sz);
  }

  for (let r = 0; r < ySamples.length - 1; r++) {
    for (let c = 0; c < ringPts - 1; c++) {
      const a = r * ringPts + c;
      const b = r * ringPts + (c + 1);
      const d = (r + 1) * ringPts + c;
      const e = (r + 1) * ringPts + (c + 1);
      indices.push(a, b, d);
      indices.push(b, e, d);
    }
  }

  // Cap bottom rim (connect outer ring to matching inner ring at ySamples[0])
  const bottomStart = 0;
  for (let c = 0; c < arcSteps; c++) {
    const o0 = bottomStart + c;
    const o1 = bottomStart + c + 1;
    const i0 = bottomStart + (arcSteps + 1) + (arcSteps - c);
    const i1 = bottomStart + (arcSteps + 1) + (arcSteps - (c + 1));
    indices.push(o0, i0, o1);
    indices.push(o1, i0, i1);
  }

  // Cap top rim at ySamples[last]
  const topStart = (ySamples.length - 1) * ringPts;
  for (let c = 0; c < arcSteps; c++) {
    const o0 = topStart + c;
    const o1 = topStart + c + 1;
    const i0 = topStart + (arcSteps + 1) + (arcSteps - c);
    const i1 = topStart + (arcSteps + 1) + (arcSteps - (c + 1));
    indices.push(o0, o1, i0);
    indices.push(o1, i1, i0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a smooth continuous wavy hair curtain with rich strawberry-blonde
 * vertex-painted gradient (copper undertones -> strawberry-blonde -> golden crests).
 */
function createWavyHairCurtainGeometry(
  radialOffset = 0,
  lengthOffset = 0,
  tintMode: 'outer' | 'inner' = 'outer',
): THREE.BufferGeometry {
  const rows = 24;
  const cols = 36;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const baseColor = new THREE.Color(COLORS.hairBase);
  const highlightColor = new THREE.Color(COLORS.hairHighlight);
  const copperColor = new THREE.Color(COLORS.hairCopper);
  const tmpColor = new THREE.Color();

  for (let r = 0; r <= rows; r++) {
    const v = r / rows; // 0 = crown/top, 1 = flowing back hem past shoulders
    const yBase = THREE.MathUtils.lerp(0.085, -0.475 + lengthOffset, v);

    // Smooth outward contour clearing nape & flaring gracefully past shoulders
    const shoulderWave = Math.sin(v * Math.PI * 0.9) * 0.024 + v * 0.024;
    const sWaveZ = Math.sin(v * Math.PI * 2.4 - 0.3) * 0.016 * v;
    const radiusBase = 0.152 + shoulderWave + radialOffset;

    for (let c = 0; c <= cols; c++) {
      const u = c / cols; // 0 = behind right ear (-X), 0.5 = center back (-Z), 1 = behind left ear (+X)
      const angle = (u - 0.5) * Math.PI * 0.94;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);

      // Gentle vertical S-waves + soft scalloped natural tapered ends (side lift keeps shoulders clear)
      const waveFlute = Math.sin(u * Math.PI * 9 + v * 2.8) * 0.008 * Math.min(1, v * 1.5);
      const sideLift = Math.pow(Math.abs(u - 0.5) * 2, 1.75) * 0.145 * v;
      const hemScallop = Math.sin(u * Math.PI * 7) * 0.016 * Math.pow(v, 1.8);

      const rad = radiusBase + waveFlute;
      const x = sinA * rad * 0.98;
      const y = yBase + sideLift + hemScallop;
      const z = -cosA * rad - 0.016 - sWaveZ - v * 0.032;

      positions.push(x, y, z);

      if (tintMode === 'inner') {
        tmpColor.copy(copperColor).lerp(baseColor, v * 0.35);
      } else {
        // Warm copper near roots/nape, golden highlights along wave crests & ends
        const crestFactor = THREE.MathUtils.clamp(
          0.5 + 0.5 * Math.sin(u * Math.PI * 9 + v * 2.8),
          0,
          1,
        );
        const copperUnder = THREE.MathUtils.clamp((1 - v) * 0.35 + (1 - crestFactor) * 0.35, 0, 1);
        tmpColor.copy(baseColor).lerp(copperColor, copperUnder);
        tmpColor.lerp(highlightColor, crestFactor * 0.42 + Math.pow(v, 1.4) * 0.25);
      }
      colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = (r + 1) * (cols + 1) + c;
      const d = r * (cols + 1) + (c + 1);
      const e = (r + 1) * (cols + 1) + (c + 1);
      // Outward-facing winding (-Z at center back)
      indices.push(a, d, b);
      indices.push(d, e, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createContouredLegPartGeometry(
  yTop: number,
  yBottom: number,
  radii: Array<[number, number]>,
): THREE.BufferGeometry {
  const points: THREE.Vector2[] = [];
  const steps = 20;
  const loY = Math.min(yTop, yBottom);
  const hiY = Math.max(yTop, yBottom);

  // Build points strictly bottom-to-top (ascending Y) so LatheGeometry normals face outward
  for (let i = 0; i <= steps; i++) {
    const ascendFrac = i / steps;
    const y = THREE.MathUtils.lerp(loY, hiY, ascendFrac);
    const t = yTop >= yBottom ? 1 - ascendFrac : ascendFrac;

    let r = radii[0][1];
    for (let k = 0; k < radii.length - 1; k++) {
      const [t0, r0] = radii[k];
      const [t1, r1] = radii[k + 1];
      if (t >= t0 && t <= t1) {
        const localT = (t - t0) / (t1 - t0);
        const smooth = localT * localT * (3 - 2 * localT);
        r = THREE.MathUtils.lerp(r0, r1, smooth);
        break;
      }
    }
    points.push(new THREE.Vector2(r, y));
  }
  const geo = new THREE.LatheGeometry(points, 24);
  geo.computeVertexNormals();
  return geo;
}

function createHeartGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.14);
  shape.bezierCurveTo(0.22, 0.02, 0.22, 0.24, 0, 0.14);
  shape.bezierCurveTo(-0.22, 0.24, -0.22, 0.02, 0, -0.14);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  geom.center();
  return geom;
}

/**
 * Creates Niamh ("Nih" / Mama), Rose's loving ~6ft (1.85 units) Irish-Scandinavian
 * adventure sidekick with smooth Pixar/Nintendo-style geometry, articulated rig,
 * companion follow AI, terrain collider avoidance, swimming, waving, and cheer particles.
 */
export function createNiamhSidekick(
  scene: THREE.Scene,
  terrain: TerrainSystem,
): NiamhSidekickHandle {
  const root = new THREE.Group();
  root.name = 'NiamhSidekickRoot';
  scene.add(root);

  const particleGroup = new THREE.Group();
  particleGroup.name = 'NiamhHeartParticles';
  scene.add(particleGroup);

  // =========================================================================
  // MATERIALS (smooth flatShading: false everywhere, soft Pixar subsurface feel)
  // =========================================================================
  const skinMat = new THREE.MeshStandardMaterial({
    color: COLORS.skin,
    roughness: 0.48,
    metalness: 0.0,
    emissive: '#ffd5c6',
    emissiveIntensity: 0.14,
    flatShading: false,
  });

  const headSkinMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.46,
    metalness: 0.0,
    emissive: '#ffd6c7',
    emissiveIntensity: 0.14,
    flatShading: false,
  });

  const warmSkinMat = new THREE.MeshStandardMaterial({
    color: COLORS.skinWarm,
    roughness: 0.48,
    metalness: 0.0,
    emissive: '#ffd0c0',
    emissiveIntensity: 0.12,
    flatShading: false,
  });

  const innerEarMat = new THREE.MeshStandardMaterial({
    color: COLORS.skinInnerEar,
    roughness: 0.58,
    metalness: 0.0,
    emissive: '#f0b8a8',
    emissiveIntensity: 0.1,
    flatShading: false,
  });

  const lipMat = new THREE.MeshStandardMaterial({
    color: COLORS.lip,
    roughness: 0.36,
    metalness: 0.0,
    emissive: '#d97f85',
    emissiveIntensity: 0.08,
    flatShading: false,
  });

  const lowerLipMat = new THREE.MeshStandardMaterial({
    color: COLORS.lowerLipTint,
    roughness: 0.4,
    metalness: 0.0,
    emissive: '#e99fa4',
    emissiveIntensity: 0.06,
    flatShading: false,
  });

  const scleraMat = new THREE.MeshStandardMaterial({
    color: COLORS.sclera,
    roughness: 0.22,
    metalness: 0.0,
    flatShading: false,
  });

  const irisMat = new THREE.MeshStandardMaterial({
    map: createBlueGreenIrisTexture(),
    roughness: 0.14,
    metalness: 0.0,
    flatShading: false,
  });

  const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const lashMat = new THREE.MeshStandardMaterial({
    color: COLORS.lash,
    roughness: 0.45,
    metalness: 0.0,
    flatShading: false,
  });

  const eyebrowMat = new THREE.MeshStandardMaterial({
    color: COLORS.eyebrow,
    roughness: 0.68,
    metalness: 0.0,
    flatShading: false,
  });

  // Silky strawberry-blonde hair materials
  const hairCurtainMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.38,
    metalness: 0.06,
    emissive: '#a87442',
    emissiveIntensity: 0.15,
    side: THREE.DoubleSide,
    flatShading: false,
  });

  const hairMat = new THREE.MeshStandardMaterial({
    color: COLORS.hairBase,
    roughness: 0.38,
    metalness: 0.06,
    emissive: '#a87542',
    emissiveIntensity: 0.15,
    side: THREE.DoubleSide,
    flatShading: false,
  });

  const hairHighlightMat = new THREE.MeshStandardMaterial({
    color: COLORS.hairHighlight,
    roughness: 0.34,
    metalness: 0.08,
    emissive: '#bd8a52',
    emissiveIntensity: 0.16,
    side: THREE.DoubleSide,
    flatShading: false,
  });

  const hairCopperMat = new THREE.MeshStandardMaterial({
    color: COLORS.hairCopper,
    roughness: 0.42,
    metalness: 0.05,
    emissive: '#945d32',
    emissiveIntensity: 0.14,
    side: THREE.DoubleSide,
    flatShading: false,
  });

  const parkaMat = new THREE.MeshStandardMaterial({
    color: COLORS.parka,
    roughness: 0.64,
    metalness: 0.02,
    flatShading: false,
  });

  const parkaTrimMat = new THREE.MeshStandardMaterial({
    color: COLORS.parkaTrim,
    roughness: 0.68,
    metalness: 0.02,
    flatShading: false,
  });

  const cableKnit = createCableKnitTextures();
  const sweaterMat = new THREE.MeshStandardMaterial({
    map: cableKnit.map,
    bumpMap: cableKnit.bumpMap,
    bumpScale: 0.008,
    roughness: 0.84,
    metalness: 0.0,
    flatShading: false,
  });

  const sweaterPlainMat = new THREE.MeshStandardMaterial({
    color: COLORS.sweater,
    roughness: 0.86,
    metalness: 0.0,
    flatShading: false,
  });

  const leggingsMat = new THREE.MeshStandardMaterial({
    color: COLORS.leggings,
    roughness: 0.76,
    metalness: 0.02,
    flatShading: false,
  });

  const bootMat = new THREE.MeshStandardMaterial({
    map: createLeatherBootTexture(),
    roughness: 0.46,
    metalness: 0.04,
    flatShading: false,
  });

  const bootSoleMat = new THREE.MeshStandardMaterial({
    color: COLORS.bootDarkSole,
    roughness: 0.72,
    metalness: 0.02,
    flatShading: false,
  });

  const bootCuffMat = new THREE.MeshStandardMaterial({
    color: COLORS.bootCuff,
    roughness: 0.88,
    metalness: 0.0,
    flatShading: false,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: COLORS.brassHardware,
    roughness: 0.28,
    metalness: 0.65,
    flatShading: false,
  });

  const toggleMat = new THREE.MeshStandardMaterial({
    color: COLORS.woodToggle,
    roughness: 0.56,
    metalness: 0.05,
    flatShading: false,
  });

  // =========================================================================
  // HIERARCHICAL ARTICULATED RIG (~1.85 units tall, feet at y = 0, facing +Z)
  // =========================================================================
  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'bodyPivot';
  bodyPivot.position.set(0, BASE_HIP_Y, 0);
  root.add(bodyPivot);

  const torso = new THREE.Group();
  torso.name = 'torso';
  bodyPivot.add(torso);

  // Pelvis / upper leggings hip bridge so strides never reveal a seam
  const pelvisGeo = new THREE.SphereGeometry(0.114, 28, 20);
  pelvisGeo.scale(1.18, 0.76, 0.85);
  const pelvisMesh = new THREE.Mesh(pelvisGeo, leggingsMat);
  pelvisMesh.position.y = -0.01;
  torso.add(pelvisMesh);

  // Cozy cream cable-knit sweater underneath open parka
  const sweaterMesh = new THREE.Mesh(createSculptedSweaterGeometry(), sweaterMat);
  torso.add(sweaterMesh);

  // Soft folded ribbed turtleneck / cozy sweater collar
  const sweaterCollarPoints: THREE.Vector2[] = [
    new THREE.Vector2(0.055, 0.494),
    new THREE.Vector2(0.058, 0.515),
    new THREE.Vector2(0.056, 0.538),
    new THREE.Vector2(0.046, 0.548),
    new THREE.Vector2(0.041, 0.534),
  ];
  const sweaterCollar = new THREE.Mesh(
    new THREE.LatheGeometry(sweaterCollarPoints, 28),
    sweaterPlainMat,
  );
  sweaterCollar.scale.set(1.04, 1, 0.98);
  torso.add(sweaterCollar);

  // Open sage-emerald outdoor parka/coat wrapping smoothly over sweater
  const parkaShell = new THREE.Mesh(createOpenParkaGeometry(), parkaMat);
  torso.add(parkaShell);

  // Plush folded parka collar framing back & sides of neck (open cleanly at +Z front)
  const parkaCollarArc = new THREE.TorusGeometry(0.088, 0.025, 16, 32, Math.PI * 1.48);
  const parkaCollar = new THREE.Mesh(parkaCollarArc, parkaMat);
  parkaCollar.rotation.x = Math.PI / 2;
  parkaCollar.rotation.z = Math.PI * 0.76;
  parkaCollar.position.set(0, 0.502, -0.008);
  parkaCollar.scale.set(1.08, 0.96, 1.18);
  torso.add(parkaCollar);

  for (const side of [-1, 1]) {
    const collarTip = new THREE.Mesh(new THREE.SphereGeometry(0.025, 14, 12), parkaMat);
    const ang = side * 0.74;
    collarTip.position.set(Math.sin(ang) * 0.095, 0.502, Math.cos(ang) * 0.084 - 0.008);
    collarTip.scale.set(1, 1.18, 0.95);
    torso.add(collarTip);
  }

  // Waist cinch band around back & sides + wooden toggle buttons along open front lapels
  const cinchArc = new THREE.TorusGeometry(0.112, 0.007, 10, 32, Math.PI * 1.56);
  const waistCinch = new THREE.Mesh(cinchArc, parkaTrimMat);
  waistCinch.rotation.x = Math.PI / 2;
  waistCinch.rotation.z = Math.PI * 0.72;
  waistCinch.position.set(0, 0.18, 0.002);
  waistCinch.scale.set(1.18, 0.88, 1);
  torso.add(waistCinch);

  for (const side of [-1, 1]) {
    // Angled side parka pocket welts
    const pocketWelt = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.072, 8, 12), parkaTrimMat);
    pocketWelt.position.set(side * 0.118, 0.018, 0.068);
    pocketWelt.rotation.z = side * -0.26;
    pocketWelt.rotation.y = side * 0.68;
    pocketWelt.rotation.x = 0.08;
    torso.add(pocketWelt);

    // Subtle wooden toggle + brass eyelet accents down front lapels
    for (const toggleY of [0.04, 0.15, 0.26, 0.37]) {
      const vNorm = THREE.MathUtils.clamp((toggleY - -0.105) / (0.498 - -0.105), 0, 1);
      const openAng = THREE.MathUtils.lerp(0.56, 0.43, Math.pow(vNorm, 0.85)) + 0.09;
      const rOuter = getParkaOuterRadius(toggleY) + 0.002;
      const bustBell = Math.exp(-Math.pow((toggleY - 0.305) / 0.072, 2));
      const tx = Math.sin(side * openAng) * (rOuter * 1.18);
      const tz =
        Math.cos(side * openAng) *
        (rOuter * 0.87 + bustBell * 0.022 * Math.pow(Math.cos(openAng), 1.3));

      const toggle = new THREE.Mesh(new THREE.CapsuleGeometry(0.005, 0.015, 6, 10), toggleMat);
      toggle.position.set(tx, toggleY, tz);
      toggle.rotation.z = Math.PI / 2 - side * 0.25;
      toggle.rotation.y = side * -0.45;
      torso.add(toggle);
    }
  }

  // --- NECK & HEAD GROUP ---
  const headGroup = new THREE.Group();
  headGroup.name = 'headGroup';
  headGroup.position.set(0, 0.51, 0.004);
  torso.add(headGroup);

  const neckPoints: THREE.Vector2[] = [
    new THREE.Vector2(0.043, 0.0),
    new THREE.Vector2(0.036, 0.045),
    new THREE.Vector2(0.035, 0.085),
    new THREE.Vector2(0.040, 0.135),
  ];
  const neckMesh = new THREE.Mesh(new THREE.LatheGeometry(neckPoints, 24), skinMat);
  headGroup.add(neckMesh);

  // Head center at local y = 0.245 -> world y = 0.90 + 0.51 + 0.245 = 1.655
  const faceGroup = new THREE.Group();
  faceGroup.name = 'faceGroup';
  faceGroup.position.set(0, 0.245, 0.006);
  headGroup.add(faceGroup);

  const headMesh = new THREE.Mesh(createSculptedNiamhHeadGeometry(), headSkinMat);
  faceGroup.add(headMesh);

  // Delicate ears + tiny warm gold stud earrings
  for (const side of [-1, 1]) {
    const earGroup = new THREE.Group();
    earGroup.position.set(side * 0.146, -0.012, -0.01);
    earGroup.rotation.y = side * 0.26;
    earGroup.rotation.z = side * -0.12;

    const outerEar = new THREE.Mesh(new THREE.SphereGeometry(0.028, 16, 12), skinMat);
    outerEar.scale.set(0.48, 1.15, 0.82);
    earGroup.add(outerEar);

    const innerEar = new THREE.Mesh(new THREE.SphereGeometry(0.017, 12, 10), innerEarMat);
    innerEar.position.set(side * 0.005, -0.002, 0.005);
    innerEar.scale.set(0.42, 0.9, 0.68);
    earGroup.add(innerEar);

    const earring = new THREE.Mesh(new THREE.SphereGeometry(0.0072, 10, 8), brassMat);
    earring.position.set(side * 0.005, -0.028, 0.002);
    earGroup.add(earring);

    faceGroup.add(earGroup);
  }

  // Delicate sculpted feminine nose (slender bridge + soft tip)
  const noseBridgeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.018, 0.146),
    new THREE.Vector3(0, -0.004, 0.158),
    new THREE.Vector3(0, -0.022, 0.165),
  ]);
  const noseBridge = new THREE.Mesh(
    createTaperedTubeGeometry(noseBridgeCurve, 12, 10, (t) => 0.0078 + t * 0.0022, 0.9, 1.05),
    skinMat,
  );
  faceGroup.add(noseBridge);

  const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 14, 12), warmSkinMat);
  noseTip.position.set(0, -0.024, 0.165);
  noseTip.scale.set(1.02, 0.84, 0.92);
  faceGroup.add(noseTip);

  // Warm gentle smile + soft lower lip
  const smileCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.033, -0.059, 0.145),
    new THREE.Vector3(-0.015, -0.068, 0.155),
    new THREE.Vector3(0, -0.069, 0.157),
    new THREE.Vector3(0.015, -0.068, 0.155),
    new THREE.Vector3(0.033, -0.059, 0.145),
  ]);
  const smileMesh = new THREE.Mesh(
    createTaperedTubeGeometry(
      smileCurve,
      18,
      10,
      (t) => 0.0038 * (1 - 0.35 * Math.pow(t * 2 - 1, 2)),
    ),
    lipMat,
  );
  faceGroup.add(smileMesh);

  const lowerLip = new THREE.Mesh(new THREE.SphereGeometry(0.011, 14, 10), lowerLipMat);
  lowerLip.position.set(0, -0.079, 0.149);
  lowerLip.scale.set(1.55, 0.52, 0.58);
  faceGroup.add(lowerLip);

  // Bright clear blue-green eyes with white sclera, specular highlights & natural blinking
  const eyelids: THREE.Mesh[] = [];
  const eyebrows: THREE.Mesh[] = [];
  const EYE_RADIUS = 0.031;

  for (const side of [-1, 1]) {
    const eyePivot = new THREE.Group();
    eyePivot.position.set(side * 0.049, 0.012, 0.128);
    eyePivot.rotation.y = side * 0.19;
    faceGroup.add(eyePivot);

    const sclera = new THREE.Mesh(new THREE.SphereGeometry(EYE_RADIUS, 24, 18), scleraMat);
    sclera.scale.set(1.1, 0.94, 0.65);
    eyePivot.add(sclera);

    const iris = new THREE.Mesh(
      new THREE.SphereGeometry(EYE_RADIUS * 0.68, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.5),
      irisMat,
    );
    iris.rotation.x = Math.PI / 2;
    iris.position.set(side * -0.001, 0, EYE_RADIUS * 0.38);
    iris.scale.set(1.0, 0.6, 1.0);
    eyePivot.add(iris);

    // Specular catchlights
    const mainHighlight = new THREE.Mesh(new THREE.SphereGeometry(0.0056, 12, 10), highlightMat);
    mainHighlight.position.set(-0.0082, 0.0084, EYE_RADIUS * 0.67);
    mainHighlight.scale.set(1, 1, 0.5);
    eyePivot.add(mainHighlight);

    const subHighlight = new THREE.Mesh(new THREE.SphereGeometry(0.0028, 10, 8), highlightMat);
    subHighlight.position.set(0.0068, -0.0068, EYE_RADIUS * 0.66);
    subHighlight.scale.set(1, 1, 0.5);
    eyePivot.add(subHighlight);

    // Curved lash rim
    const lashRim = new THREE.Mesh(
      new THREE.TorusGeometry(EYE_RADIUS * 1.01, 0.0028, 10, 22, Math.PI * 0.96),
      lashMat,
    );
    lashRim.position.z = EYE_RADIUS * 0.16;
    lashRim.rotation.z = 0.06;
    lashRim.scale.set(1.12, 0.96, 0.8);
    eyePivot.add(lashRim);

    // Blinking upper eyelid dome
    const eyelidGeo = new THREE.SphereGeometry(
      EYE_RADIUS * 1.09,
      20,
      14,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.48,
    );
    const eyelid = new THREE.Mesh(eyelidGeo, skinMat);
    eyelid.scale.set(1.12, 0.96, 0.72);
    eyelid.rotation.x = -0.86;
    eyePivot.add(eyelid);
    eyelids.push(eyelid);

    const movingLash = new THREE.Mesh(
      new THREE.TorusGeometry(EYE_RADIUS * 1.09, 0.0022, 8, 20, Math.PI),
      lashMat,
    );
    movingLash.rotation.x = Math.PI / 2;
    movingLash.scale.set(1.12, 0.72, 1);
    eyelid.add(movingLash);

    // Arched warm strawberry-blonde eyebrows
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.025, 0.052, 0.141),
      new THREE.Vector3(side * 0.052, 0.064, 0.144),
      new THREE.Vector3(side * 0.083, 0.05, 0.125),
    ]);
    const brow = new THREE.Mesh(
      createTaperedTubeGeometry(
        browCurve,
        14,
        10,
        (t) => 0.0052 * (1 - 0.55 * Math.pow(t, 1.6)) * (0.7 + 0.3 * Math.sin(t * Math.PI)),
      ),
      eyebrowMat,
    );
    faceGroup.add(brow);
    eyebrows.push(brow);
  }

  // --- HAIR: Cap, Side-Swept Scandinavian Bangs, Continuous Wavy Curtain ---
  // Smooth hair cap pulled cleanly behind forehead hairline (top reaches world ~1.85!)
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.174, 34, 24, 0, Math.PI * 2, 0, Math.PI * 0.48),
    hairMat,
  );
  hairCap.position.set(0, 0.018, -0.016);
  hairCap.rotation.x = -0.38;
  hairCap.scale.set(0.95, 1.04, 0.99);
  faceGroup.add(hairCap);

  // Soft crown highlight lift on parted hair top
  const crownSweep = new THREE.Mesh(
    new THREE.SphereGeometry(0.168, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.36),
    hairHighlightMat,
  );
  crownSweep.position.set(0.012, 0.025, -0.012);
  crownSweep.rotation.x = -0.32;
  crownSweep.rotation.z = -0.14;
  crownSweep.scale.set(0.94, 1.03, 0.97);
  faceGroup.add(crownSweep);

  // Back skull core volume strictly behind ears (-Z)
  const backSkullHair = new THREE.Mesh(
    new THREE.SphereGeometry(0.168, 28, 20, Math.PI * 1.02, Math.PI * 0.96, 0.2, Math.PI * 0.66),
    hairCopperMat,
  );
  backSkullHair.position.set(0, -0.006, -0.02);
  backSkullHair.scale.set(0.96, 1.08, 0.98);
  faceGroup.add(backSkullHair);

  // Soft side-swept Scandinavian bangs + graceful cheek/collarbone framing waves
  const bangRibbons: Array<{
    pts: [number, number, number][];
    maxR: number;
    mat: THREE.Material;
  }> = [
    // Main soft Scandinavian side-swept bang (sweeping from upper-left part gracefully across upper forehead to right temple & down)
    {
      pts: [
        [0.036, 0.168, 0.056],
        [-0.018, 0.15, 0.124],
        [-0.078, 0.112, 0.132],
        [-0.126, 0.058, 0.098],
        [-0.152, -0.015, 0.056],
      ],
      maxR: 0.024,
      mat: hairMat,
    },
    {
      pts: [
        [0.032, 0.162, 0.076],
        [-0.012, 0.138, 0.138],
        [-0.062, 0.1, 0.144],
        [-0.106, 0.056, 0.118],
      ],
      maxR: 0.018,
      mat: hairHighlightMat,
    },
    // Opposite soft side-part sweep framing left temple & ear
    {
      pts: [
        [0.04, 0.166, 0.058],
        [0.088, 0.142, 0.114],
        [0.128, 0.096, 0.106],
        [0.148, 0.028, 0.062],
        [0.152, -0.048, 0.038],
      ],
      maxR: 0.022,
      mat: hairMat,
    },
    {
      pts: [
        [0.044, 0.158, 0.078],
        [0.084, 0.128, 0.126],
        [0.118, 0.084, 0.118],
      ],
      maxR: 0.016,
      mat: hairHighlightMat,
    },
    // Long silky cheek-and-collarbone framing waves gently flowing past shoulders in front
    {
      pts: [
        [-0.142, 0.03, 0.01],
        [-0.158, -0.07, 0.02],
        [-0.152, -0.18, 0.052],
        [-0.134, -0.275, 0.068],
      ],
      maxR: 0.022,
      mat: hairHighlightMat,
    },
    {
      pts: [
        [0.142, 0.03, 0.01],
        [0.158, -0.07, 0.02],
        [0.152, -0.18, 0.052],
        [0.134, -0.275, 0.068],
      ],
      maxR: 0.022,
      mat: hairHighlightMat,
    },
  ];

  for (const cfg of bangRibbons) {
    const curve = new THREE.CatmullRomCurve3(
      cfg.pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
    );
    const geo = createTaperedTubeGeometry(
      curve,
      18,
      10,
      (t) => cfg.maxR * Math.sin(Math.pow(t, 0.58) * Math.PI * 0.92 + 0.15),
      1.2,
      0.68,
    );
    faceGroup.add(new THREE.Mesh(geo, cfg.mat));
  }

  // Long continuous sculpted wavy hair curtain flowing past shoulders down upper back
  const backHairGroup = new THREE.Group();
  backHairGroup.name = 'backHairGroup';
  backHairGroup.position.set(0, 0.06, -0.04);
  faceGroup.add(backHairGroup);

  const outerHairCurtain = new THREE.Mesh(
    createWavyHairCurtainGeometry(0, 0, 'outer'),
    hairCurtainMat,
  );
  backHairGroup.add(outerHairCurtain);

  const innerHairCurtain = new THREE.Mesh(
    createWavyHairCurtainGeometry(-0.012, 0.02, 'inner'),
    hairCurtainMat,
  );
  backHairGroup.add(innerHairCurtain);

  // --- ARMS & SAGE-EMERALD PARKA SLEEVES ---
  function buildArm(side: -1 | 1): { armPivot: THREE.Group; forearmPivot: THREE.Group } {
    const armPivot = new THREE.Group();
    armPivot.name = side > 0 ? 'leftArmPivot' : 'rightArmPivot';
    armPivot.position.set(side * 0.158, 0.442, -0.004);
    torso.add(armPivot);

    // Smooth shoulder cap
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.048, 18, 14), parkaMat);
    shoulder.scale.set(0.98, 0.96, 0.94);
    armPivot.add(shoulder);

    // Contoured upper parka sleeve (0 to -0.27)
    const upperSleeve = new THREE.Mesh(
      createContouredLegPartGeometry(0, -0.27, [
        [0, 0.046],
        [0.35, 0.043],
        [0.85, 0.038],
        [1, 0.037],
      ]),
      parkaMat,
    );
    armPivot.add(upperSleeve);

    const forearmPivot = new THREE.Group();
    forearmPivot.name = side > 0 ? 'leftForearmPivot' : 'rightForearmPivot';
    forearmPivot.position.set(0, -0.27, 0);
    armPivot.add(forearmPivot);

    // Smooth elbow joint
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.037, 16, 12), parkaMat);
    forearmPivot.add(elbow);

    // Contoured forearm sleeve (0 to -0.23)
    const lowerSleeve = new THREE.Mesh(
      createContouredLegPartGeometry(0, -0.23, [
        [0, 0.037],
        [0.45, 0.035],
        [0.88, 0.032],
        [1, 0.033],
      ]),
      parkaMat,
    );
    forearmPivot.add(lowerSleeve);

    // Folded parka cuff band + cozy cream cable-knit sweater cuff peeking out
    const sleeveCuff = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.007, 10, 20), parkaTrimMat);
    sleeveCuff.rotation.x = Math.PI / 2;
    sleeveCuff.position.y = -0.226;
    forearmPivot.add(sleeveCuff);

    const sweaterCuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.024, 0.022, 18),
      sweaterPlainMat,
    );
    sweaterCuff.position.y = -0.242;
    forearmPivot.add(sweaterCuff);

    // Graceful adult hand (palm, thumb, 4 tapered fingers)
    const handGroup = new THREE.Group();
    handGroup.position.set(0, -0.265, 0.004);
    forearmPivot.add(handGroup);

    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 12), skinMat);
    palm.scale.set(0.62, 1.15, 0.92);
    handGroup.add(palm);

    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0062, 0.02, 6, 10), skinMat);
    thumb.position.set(-side * 0.011, -0.01, 0.02);
    thumb.rotation.x = 0.52;
    thumb.rotation.z = side * 0.3;
    handGroup.add(thumb);

    for (let f = 0; f < 4; f++) {
      const zOff = (f - 1.5) * 0.0092;
      const fingerLen = f === 1 || f === 2 ? 0.028 : f === 0 ? 0.023 : 0.019;
      const finger = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.0048, fingerLen, 6, 10),
        skinMat,
      );
      finger.position.set(-side * 0.002, -0.032, zOff);
      finger.rotation.z = -side * 0.08;
      handGroup.add(finger);
    }

    return { armPivot, forearmPivot };
  }

  const leftArm = buildArm(1);
  const rightArm = buildArm(-1);

  // --- LEGS, DARK CHARCOAL/NAVY LEGGINGS & WARM TAN LEATHER ANKLE BOOTS ---
  function buildLeg(side: -1 | 1): { legPivot: THREE.Group; shinPivot: THREE.Group } {
    const legPivot = new THREE.Group();
    legPivot.name = side > 0 ? 'leftLegPivot' : 'rightLegPivot';
    legPivot.position.set(side * 0.092, 0, 0);
    bodyPivot.add(legPivot);

    const hipCap = new THREE.Mesh(new THREE.SphereGeometry(0.066, 18, 14), leggingsMat);
    legPivot.add(hipCap);

    // Slender long adult thigh (0 to -0.41)
    const thigh = new THREE.Mesh(
      createContouredLegPartGeometry(0, -0.41, [
        [0, 0.066],
        [0.24, 0.064],
        [0.55, 0.055],
        [0.85, 0.045],
        [1, 0.042],
      ]),
      leggingsMat,
    );
    legPivot.add(thigh);

    // Knee / Shin pivot (world y = 0.90 - 0.41 = 0.49)
    const shinPivot = new THREE.Group();
    shinPivot.name = side > 0 ? 'leftShinPivot' : 'rightShinPivot';
    shinPivot.position.set(0, -0.41, 0);
    legPivot.add(shinPivot);

    const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12), leggingsMat);
    shinPivot.add(kneeCap);

    // Graceful contoured calf down to ankle (0 to -0.42)
    const calf = new THREE.Mesh(
      createContouredLegPartGeometry(0, -0.42, [
        [0, 0.042],
        [0.26, 0.047],
        [0.62, 0.036],
        [0.88, 0.029],
        [1, 0.028],
      ]),
      leggingsMat,
    );
    shinPivot.add(calf);

    // Stylish warm tan leather ankle boot resting cleanly at local y = -0.49 (world y = 0.00!)
    const bootGroup = new THREE.Group();
    bootGroup.position.set(0, -0.49, 0.018);
    shinPivot.add(bootGroup);

    // Dark outsole (flat bottom at bootGroup local y = 0.00 -> world y = 0.00)
    const sole = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.092, 10, 18), bootSoleMat);
    sole.rotation.x = Math.PI / 2;
    sole.scale.set(0.86, 1, 0.24);
    sole.position.set(0, 0.01, 0.012);
    bootGroup.add(sole);

    // Subtle low stacked heel
    const heel = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.032, 0.026, 18), bootSoleMat);
    heel.position.set(0, 0.013, -0.036);
    bootGroup.add(heel);

    // Tan leather ankle shaft (concentric around ankle at shinPivot z = 0)
    const bootShaft = new THREE.Mesh(
      createContouredLegPartGeometry(0.145, 0.034, [
        [0, 0.041],
        [0.45, 0.036],
        [1, 0.04],
      ]),
      bootMat,
    );
    bootShaft.position.set(0, 0, -0.018);
    bootGroup.add(bootShaft);

    // Sleek almond-toe tan leather vamp
    const bootToe = new THREE.Mesh(new THREE.SphereGeometry(0.038, 18, 14), bootMat);
    bootToe.scale.set(0.86, 0.62, 1.56);
    bootToe.position.set(0, 0.035, 0.026);
    bootGroup.add(bootToe);

    // Smooth instep bridge between toe and shaft
    const instep = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.042, 8, 14), bootMat);
    instep.position.set(0, 0.056, 0.002);
    instep.rotation.x = 0.72;
    instep.scale.set(1.06, 1, 0.78);
    bootGroup.add(instep);

    // Cozy cream boot-sock cuff + brass buckle ankle strap
    const sockCuff = new THREE.Mesh(new THREE.TorusGeometry(0.037, 0.0085, 10, 20), bootCuffMat);
    sockCuff.rotation.x = Math.PI / 2;
    sockCuff.position.set(0, 0.148, -0.018);
    bootGroup.add(sockCuff);

    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.037, 0.004, 8, 20), bootMat);
    strap.rotation.x = Math.PI / 2;
    strap.position.set(0, 0.088, -0.018);
    bootGroup.add(strap);

    const buckle = new THREE.Mesh(new THREE.TorusGeometry(0.0075, 0.0022, 8, 14), brassMat);
    buckle.rotation.y = Math.PI / 2;
    buckle.position.set(-side * 0.039, 0.088, -0.014);
    bootGroup.add(buckle);

    return { legPivot, shinPivot };
  }

  const leftLeg = buildLeg(1);
  const rightLeg = buildLeg(-1);

  enableShadows(root);

  // Ensure hair & bangs never cast muddy self-shadow acne onto her fair face
  faceGroup.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.receiveShadow = false;
    }
  });

  // =========================================================================
  // HEART PARTICLE POOL (spawned during celebratory cheers!)
  // =========================================================================
  const heartGeo = createHeartGeometry();
  const heartParticles: HeartParticle[] = [];

  function spawnHeartParticles(origin: THREE.Vector3, count: number): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xff6b9d : 0xff9ec4,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(heartGeo, mat);
      mesh.position.set(
        origin.x + (Math.random() - 0.5) * 0.8,
        origin.y + 1.55 + Math.random() * 0.4,
        origin.z + (Math.random() - 0.5) * 0.8,
      );
      const velocity = new THREE.Vector3(
        (Math.random() - 0.5) * 0.85,
        1.35 + Math.random() * 0.85,
        (Math.random() - 0.5) * 0.85,
      );
      particleGroup.add(mesh);
      heartParticles.push({
        mesh,
        mat,
        velocity,
        age: 0,
        lifetime: 1.15 + Math.random() * 0.4,
        swayPhase: Math.random() * Math.PI * 2,
        baseScale: 0.72 + Math.random() * 0.36,
      });
    }
  }

  function updateHeartParticles(dt: number): void {
    for (let i = heartParticles.length - 1; i >= 0; i--) {
      const p = heartParticles[i];
      p.age += dt;
      if (p.age >= p.lifetime) {
        particleGroup.remove(p.mesh);
        p.mat.dispose();
        heartParticles.splice(i, 1);
        continue;
      }
      const sway = Math.sin(p.age * 5.2 + p.swayPhase) * 0.45;
      p.mesh.position.x += (p.velocity.x + sway) * dt;
      p.mesh.position.y += p.velocity.y * dt;
      p.mesh.position.z += p.velocity.z * dt;
      p.mesh.rotation.y += 2.1 * dt;

      const lifeRatio = 1 - p.age / p.lifetime;
      p.mat.opacity = Math.min(1, lifeRatio * 1.4);
      const scale = p.baseScale * (0.75 + (1 - lifeRatio) * 0.45);
      p.mesh.scale.setScalar(Math.max(0.01, scale));
    }
  }

  // =========================================================================
  // COMPANION AI & ANIMATION STATE
  // =========================================================================
  const spawnX = 2.2;
  const spawnZ = 4.5;
  const spawnGroundY = terrain.getHeightAt(spawnX, spawnZ);
  const initialY =
    spawnGroundY < terrain.waterLevel - 0.35
      ? terrain.waterLevel - 0.55
      : spawnGroundY;

  const pos = new THREE.Vector3(spawnX, initialY, spawnZ);
  const vel = new THREE.Vector3(0, 0, 0);
  let facingYaw = Math.PI - 0.28; // Standing alongside Rose, subtly angled toward her

  root.position.copy(pos);
  root.rotation.y = facingYaw;

  const prevPlayerPos = new THREE.Vector3();
  let hasPrevPlayerPos = false;
  let smoothedPlayerSpeed = 0;

  let isMoving = false;
  let animState: NiamhAnimState = 'idle';
  let gaitPhase = 0;
  let swimPhase = 0;

  let blinkTimer = 3.1;
  let blinkAmount = 0;

  let cheerTimer = 0;
  let cheerHeartTimer = 0;
  let prevPlayerJustScored = false;

  let prevBodyY = BASE_HIP_Y;
  let hairBounce = 0;

  function resolveColliders(): void {
    const colliders = terrain.getColliders();
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      if (col.height !== undefined) {
        const colBaseY = terrain.getHeightAt(col.x, col.z);
        if (pos.y > colBaseY + col.height) {
          continue;
        }
      }

      const dx = pos.x - col.x;
      const dz = pos.z - col.z;
      const minDist = NIAMH_RADIUS + col.radius;
      const distSq = dx * dx + dz * dz;

      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const overlap = minDist - dist;
          const nx = dx / dist;
          const nz = dz / dist;
          pos.x += nx * overlap;
          pos.z += nz * overlap;

          const vn = vel.x * nx + vel.z * nz;
          if (vn < 0) {
            vel.x -= nx * vn;
            vel.z -= nz * vn;
          }
        } else {
          pos.x += minDist;
        }
      }
    }

    // Gentle island radius boundary clamp
    const distCenter = Math.hypot(pos.x, pos.z);
    const maxRadius = terrain.islandRadius * 0.96;
    if (distCenter > maxRadius && distCenter > 0.001) {
      const scale = maxRadius / distCenter;
      pos.x *= scale;
      pos.z *= scale;
    }
  }

  function isSpotBlocked(x: number, z: number): boolean {
    if (Math.hypot(x, z) > terrain.islandRadius * 0.94) return true;
    const colliders = terrain.getColliders();
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      if (col.height !== undefined && col.height < 0.8) continue;
      const minDist = NIAMH_RADIUS + col.radius + 0.15;
      const dx = x - col.x;
      const dz = z - col.z;
      if (dx * dx + dz * dz < minDist * minDist) {
        return true;
      }
    }
    return false;
  }

  function computeFollowSweetSpot(
    playerPos: THREE.Vector3,
    playerFacingYaw: number,
  ): { x: number; z: number } {
    const fwdX = Math.sin(playerFacingYaw);
    const fwdZ = Math.cos(playerFacingYaw);
    // Right-side unit vector (+X when player faces -Z at yaw = PI)
    const sideX = -Math.cos(playerFacingYaw);
    const sideZ = Math.sin(playerFacingYaw);

    // Primary sweet spot: ~2.3m to Rose's right side and slightly behind
    const primaryX = playerPos.x + sideX * 2.15 - fwdX * 0.85;
    const primaryZ = playerPos.z + sideZ * 2.15 - fwdZ * 0.85;
    if (!isSpotBlocked(primaryX, primaryZ)) {
      return { x: primaryX, z: primaryZ };
    }

    // Fallback to opposite side if a tree/rock occupies primary side
    const mirrorX = playerPos.x - sideX * 2.15 - fwdX * 0.85;
    const mirrorZ = playerPos.z - sideZ * 2.15 - fwdZ * 0.85;
    if (!isSpotBlocked(mirrorX, mirrorZ)) {
      return { x: mirrorX, z: mirrorZ };
    }

    return { x: primaryX, z: primaryZ };
  }

  function updatePose(
    dt: number,
    elapsedTime: number,
    playerPos: THREE.Vector3,
    horizSpeed: number,
    isSwimming: boolean,
  ): void {
    // Natural periodic blinking
    blinkTimer -= dt;
    if (blinkTimer <= 0) {
      const blinkProgress = -blinkTimer / 0.17;
      if (blinkProgress >= 1) {
        blinkAmount = 0;
        blinkTimer = 3.0 + (Math.sin(elapsedTime * 5.73) * 0.5 + 0.5) * 2.6;
      } else {
        blinkAmount = Math.sin(blinkProgress * Math.PI);
      }
    } else {
      blinkAmount = 0;
    }

    const lidAngle = THREE.MathUtils.lerp(-0.86, 0.86, blinkAmount);
    for (const lid of eyelids) {
      lid.rotation.x = lidAngle;
    }

    // Advance rhythmic locomotion / swim phases
    if (animState === 'walk') {
      const ratio = clamp(horizSpeed / 4.8, 0.45, 1.35);
      gaitPhase += dt * 7.6 * ratio;
    } else if (animState === 'run') {
      const ratio = clamp(horizSpeed / 8.5, 0.7, 1.45);
      gaitPhase += dt * 11.4 * ratio;
    } else if (animState === 'swim') {
      const swimRate = horizSpeed > 0.6 ? 4.8 : 3.1;
      swimPhase += dt * swimRate;
    }

    // Compute affectionate relative look angle toward Rose
    const dxP = playerPos.x - pos.x;
    const dzP = playerPos.z - pos.z;
    const distP = Math.max(0.75, Math.hypot(dxP, dzP));
    const angleToPlayer = Math.atan2(dxP, dzP);
    const relLookYaw = clamp(shortestAngleDiff(facingYaw, angleToPlayer), -0.62, 0.62);
    const eyeDy = playerPos.y + 0.92 - (pos.y + 1.66);
    const lookDownPitch = clamp(-Math.atan2(eyeDy, distP) * 0.52, -0.14, 0.26);

    // Joint targets (neutral resting stance defaults)
    let targetBodyY = BASE_HIP_Y;
    let targetBodyRotX = 0;
    let targetBodyRotZ = 0;
    let targetTorsoY = 0;
    let targetTorsoRotX = 0;
    let targetTorsoRotY = 0;
    let targetTorsoScaleXZ = 1;

    let targetHeadRotX = 0;
    let targetHeadRotY = 0;
    let targetHeadRotZ = 0;
    let browLift = 0;

    let targetLeftArmX = 0.03;
    let targetLeftArmZ = 0.19;
    let targetLeftForearmX = -0.16;
    let targetLeftForearmZ = 0;

    let targetRightArmX = 0.03;
    let targetRightArmZ = -0.19;
    let targetRightForearmX = -0.16;
    let targetRightForearmZ = 0;

    let targetLeftLegX = 0;
    let targetLeftLegZ = 0;
    let targetLeftShinX = 0;

    let targetRightLegX = 0;
    let targetRightLegZ = 0;
    let targetRightShinX = 0;

    let blendRate = 10;

    switch (animState) {
      case 'idle': {
        const breath = Math.sin(elapsedTime * 2.0);
        targetTorsoY = breath * 0.004;
        targetTorsoScaleXZ = 1 + breath * 0.01;
        targetHeadRotY = relLookYaw * 0.72 + Math.sin(elapsedTime * 0.65) * 0.035;
        targetHeadRotX = lookDownPitch * 0.75 + Math.sin(elapsedTime * 1.2) * 0.015;
        targetHeadRotZ = Math.sin(elapsedTime * 0.85) * 0.035;
        targetLeftArmZ = 0.18 + breath * 0.015;
        targetRightArmZ = -0.18 - breath * 0.015;
        targetLeftArmX = 0.02 + Math.sin(elapsedTime * 1.3) * 0.018;
        targetRightArmX = 0.02 - Math.sin(elapsedTime * 1.3) * 0.018;
        blendRate = 8;
        break;
      }

      case 'walk': {
        const s = Math.sin(gaitPhase);
        const c = Math.cos(gaitPhase);
        const amp = clamp(horizSpeed / 4.8, 0.5, 1.15);

        targetBodyY = BASE_HIP_Y + Math.abs(s) * 0.022 * amp;
        targetBodyRotZ = s * 0.032 * amp;
        targetTorsoRotX = 0.055 * amp;
        targetTorsoRotY = -s * 0.075 * amp;

        targetHeadRotY = relLookYaw * 0.25;
        targetHeadRotX = -0.02 + lookDownPitch * 0.25;
        targetHeadRotZ = -s * 0.025;

        targetLeftLegX = -s * 0.44 * amp;
        targetRightLegX = s * 0.44 * amp;
        targetLeftShinX = Math.max(0, c) * 0.56 * amp + 0.06;
        targetRightShinX = Math.max(0, -c) * 0.56 * amp + 0.06;

        targetLeftArmX = s * 0.36 * amp;
        targetRightArmX = -s * 0.36 * amp;
        targetLeftArmZ = 0.21;
        targetRightArmZ = -0.21;
        targetLeftForearmX = -0.24 - Math.max(0, -s) * 0.16 * amp;
        targetRightForearmX = -0.24 - Math.max(0, s) * 0.16 * amp;
        blendRate = 13;
        break;
      }

      case 'run': {
        const s = Math.sin(gaitPhase);
        const c = Math.cos(gaitPhase);
        const amp = clamp(horizSpeed / 8.5, 0.75, 1.25);

        targetBodyY = BASE_HIP_Y + Math.abs(s) * 0.045 * amp;
        targetBodyRotZ = s * 0.045;
        targetTorsoRotX = 0.16;
        targetTorsoRotY = -s * 0.12;

        targetHeadRotX = -0.11;
        targetHeadRotY = relLookYaw * 0.15;
        targetHeadRotZ = -s * 0.035;

        targetLeftLegX = -s * 0.72 * amp;
        targetRightLegX = s * 0.72 * amp;
        targetLeftShinX = Math.max(0, c * 0.8 + 0.22) * 0.95;
        targetRightShinX = Math.max(0, -c * 0.8 + 0.22) * 0.95;

        targetLeftArmX = s * 0.68 * amp;
        targetRightArmX = -s * 0.68 * amp;
        targetLeftArmZ = 0.24;
        targetRightArmZ = -0.24;
        targetLeftForearmX = -0.95;
        targetRightForearmX = -0.95;
        blendRate = 15;
        break;
      }

      case 'swim': {
        // Graceful breaststroke paddle while floating buoyantly at water surface
        const strokeSin = Math.sin(swimPhase);
        const strokeCos = Math.cos(swimPhase);
        const glideBob = Math.sin(swimPhase * 2) * 0.025;

        targetBodyY = 0.38 + glideBob;
        targetBodyRotX = 0.96; // Forward swimming lean keeps chest near waterline & face clear
        targetBodyRotZ = Math.sin(swimPhase) * 0.04;
        targetTorsoRotX = -0.05;

        // Lift head comfortably above waves while looking warmly forward / toward Rose
        targetHeadRotX = -0.78 + Math.sin(swimPhase * 2) * 0.03;
        targetHeadRotY = relLookYaw * 0.38;

        // Smooth continuous breaststroke arm sweep
        targetLeftArmX = -1.45 - strokeCos * 0.65;
        targetRightArmX = -1.45 - strokeCos * 0.65;
        targetLeftArmZ = 0.72 - strokeSin * 0.52;
        targetRightArmZ = -0.72 + strokeSin * 0.52;
        targetLeftForearmX = -0.58 - Math.max(0, strokeSin) * 0.45;
        targetRightForearmX = -0.58 - Math.max(0, strokeSin) * 0.45;

        // Gentle underwater frog/flutter kick
        const kick = Math.sin(swimPhase * 2);
        targetLeftLegX = 0.26 + kick * 0.24;
        targetRightLegX = 0.26 - kick * 0.24;
        targetLeftLegZ = 0.14 + Math.max(0, -strokeSin) * 0.14;
        targetRightLegZ = -0.14 - Math.max(0, -strokeSin) * 0.14;
        targetLeftShinX = 0.36 + Math.max(0, -kick) * 0.32;
        targetRightShinX = 0.36 + Math.max(0, kick) * 0.32;
        blendRate = 9;
        break;
      }

      case 'wave': {
        const waveCycle = Math.sin(elapsedTime * 8.2);
        const warmBob = Math.abs(Math.sin(elapsedTime * 4.1));

        targetBodyY = BASE_HIP_Y + warmBob * 0.012;
        targetTorsoRotX = -0.03;
        targetTorsoRotY = -0.08;
        targetHeadRotY = relLookYaw * 0.75;
        targetHeadRotX = lookDownPitch * 0.75 - 0.03;
        targetHeadRotZ = -0.1 + Math.sin(elapsedTime * 4.1) * 0.03;
        browLift = 0.006;

        // Big loving right-hand wave!
        targetRightArmX = -0.34;
        targetRightArmZ = -2.24;
        targetRightForearmX = -0.26;
        targetRightForearmZ = -0.16 + waveCycle * 0.38;

        // Left arm gently poised at hip/side
        targetLeftArmX = 0.08;
        targetLeftArmZ = 0.28;
        targetLeftForearmX = -0.35;
        blendRate = 13;
        break;
      }

      case 'cheer': {
        // Joyful double-hand clap / cheer + happy bounce!
        const clapCycle = Math.sin(elapsedTime * 11.5);
        const happyHop = Math.abs(Math.sin(elapsedTime * 9.5));

        targetBodyY = (isSwimming ? 0.38 : BASE_HIP_Y) + happyHop * (isSwimming ? 0.04 : 0.065);
        targetBodyRotX = isSwimming ? 0.84 : 0;
        targetBodyRotZ = Math.sin(elapsedTime * 6.0) * 0.055;
        targetTorsoRotX = -0.06;

        targetHeadRotY = relLookYaw * 0.78;
        targetHeadRotX = isSwimming ? -0.72 : lookDownPitch * 0.65 - 0.05;
        targetHeadRotZ = Math.sin(elapsedTime * 5.8) * 0.06;
        browLift = 0.008;

        // Both hands clapping joyfully in front of chest / raised happily
        targetLeftArmX = -1.32 + Math.sin(elapsedTime * 9.5) * 0.14;
        targetRightArmX = -1.32 + Math.sin(elapsedTime * 9.5) * 0.14;
        targetLeftArmZ = 0.38 + clapCycle * 0.14;
        targetRightArmZ = -0.38 - clapCycle * 0.14;
        targetLeftForearmX = -0.82;
        targetRightForearmX = -0.82;
        targetLeftForearmZ = -0.44 - clapCycle * 0.26;
        targetRightForearmZ = 0.44 + clapCycle * 0.26;

        if (!isSwimming) {
          targetLeftLegX = -happyHop * 0.14;
          targetRightLegX = -happyHop * 0.14;
          targetLeftShinX = happyHop * 0.24;
          targetRightShinX = happyHop * 0.24;
        } else {
          targetLeftLegX = 0.25;
          targetRightLegX = 0.25;
          targetLeftShinX = 0.42;
          targetRightShinX = 0.42;
        }
        blendRate = 16;
        break;
      }
    }

    // Damp all hierarchical joints smoothly
    bodyPivot.position.y = damp(bodyPivot.position.y, targetBodyY, blendRate, dt);
    bodyPivot.rotation.x = damp(bodyPivot.rotation.x, targetBodyRotX, blendRate, dt);
    bodyPivot.rotation.z = damp(bodyPivot.rotation.z, targetBodyRotZ, blendRate, dt);

    torso.position.y = damp(torso.position.y, targetTorsoY, blendRate, dt);
    torso.rotation.x = damp(torso.rotation.x, targetTorsoRotX, blendRate, dt);
    torso.rotation.y = damp(torso.rotation.y, targetTorsoRotY, blendRate, dt);
    const curXZ = damp(torso.scale.x, targetTorsoScaleXZ, blendRate, dt);
    torso.scale.set(curXZ, 1, curXZ);

    headGroup.rotation.x = damp(headGroup.rotation.x, targetHeadRotX, blendRate, dt);
    headGroup.rotation.y = damp(headGroup.rotation.y, targetHeadRotY, blendRate, dt);
    headGroup.rotation.z = damp(headGroup.rotation.z, targetHeadRotZ, blendRate, dt);

    for (const brow of eyebrows) {
      brow.position.y = damp(brow.position.y, browLift, 14, dt);
    }

    leftArm.armPivot.rotation.x = damp(leftArm.armPivot.rotation.x, targetLeftArmX, blendRate, dt);
    leftArm.armPivot.rotation.z = damp(leftArm.armPivot.rotation.z, targetLeftArmZ, blendRate, dt);
    leftArm.forearmPivot.rotation.x = damp(
      leftArm.forearmPivot.rotation.x,
      targetLeftForearmX,
      blendRate,
      dt,
    );
    leftArm.forearmPivot.rotation.z = damp(
      leftArm.forearmPivot.rotation.z,
      targetLeftForearmZ,
      blendRate,
      dt,
    );

    rightArm.armPivot.rotation.x = damp(
      rightArm.armPivot.rotation.x,
      targetRightArmX,
      blendRate,
      dt,
    );
    rightArm.armPivot.rotation.z = damp(
      rightArm.armPivot.rotation.z,
      targetRightArmZ,
      blendRate,
      dt,
    );
    rightArm.forearmPivot.rotation.x = damp(
      rightArm.forearmPivot.rotation.x,
      targetRightForearmX,
      blendRate,
      dt,
    );
    rightArm.forearmPivot.rotation.z = damp(
      rightArm.forearmPivot.rotation.z,
      targetRightForearmZ,
      blendRate,
      dt,
    );

    leftLeg.legPivot.rotation.x = damp(leftLeg.legPivot.rotation.x, targetLeftLegX, blendRate, dt);
    leftLeg.legPivot.rotation.z = damp(leftLeg.legPivot.rotation.z, targetLeftLegZ, blendRate, dt);
    leftLeg.shinPivot.rotation.x = damp(
      leftLeg.shinPivot.rotation.x,
      targetLeftShinX,
      blendRate,
      dt,
    );

    rightLeg.legPivot.rotation.x = damp(
      rightLeg.legPivot.rotation.x,
      targetRightLegX,
      blendRate,
      dt,
    );
    rightLeg.legPivot.rotation.z = damp(
      rightLeg.legPivot.rotation.z,
      targetRightLegZ,
      blendRate,
      dt,
    );
    rightLeg.shinPivot.rotation.x = damp(
      rightLeg.shinPivot.rotation.x,
      targetRightShinX,
      blendRate,
      dt,
    );

    // Gentle secondary wavy hair curtain sway (always >= 0.03 so hair trails behind coat, never clips!)
    const bodyVelY = (bodyPivot.position.y - prevBodyY) / Math.max(dt, 1e-4);
    prevBodyY = bodyPivot.position.y;
    const speedHairLift = clamp(horizSpeed / 9.0, 0, 1) * 0.16;
    const bounceTarget = clamp(
      0.04 + speedHairLift - bodyVelY * 0.08 + (isSwimming ? 0.18 : 0),
      0.02,
      0.34,
    );
    hairBounce = damp(hairBounce, bounceTarget, 9, dt);

    backHairGroup.rotation.x = hairBounce + Math.sin(elapsedTime * 2.4) * 0.018;
    backHairGroup.rotation.z = Math.sin(elapsedTime * 1.65) * 0.022 - targetBodyRotZ * 0.6;
  }

  return {
    root,

    update(
      dt: number,
      elapsedTime: number,
      playerPos: THREE.Vector3,
      playerFacingYaw: number,
      isPlayerWaving: boolean,
      playerJustScored: boolean,
    ): void {
      const safeDt = Math.min(Math.max(dt, 0), 0.05);
      if (safeDt <= 0) {
        updateHeartParticles(0);
        return;
      }

      // Estimate Rose's horizontal speed smoothly
      if (hasPrevPlayerPos) {
        const instPlayerSpeed =
          Math.hypot(playerPos.x - prevPlayerPos.x, playerPos.z - prevPlayerPos.z) / safeDt;
        smoothedPlayerSpeed = damp(smoothedPlayerSpeed, instPlayerSpeed, 8, safeDt);
      } else {
        hasPrevPlayerPos = true;
      }
      prevPlayerPos.copy(playerPos);

      // Trigger joyful ~1.4s cheer + floating warm hearts on scoring event
      if (playerJustScored && !prevPlayerJustScored) {
        cheerTimer = CHEER_DURATION;
        cheerHeartTimer = 0.28;
        spawnHeartParticles(pos, 6);
      }
      prevPlayerJustScored = playerJustScored;

      if (cheerTimer > 0) {
        cheerTimer = Math.max(0, cheerTimer - safeDt);
        cheerHeartTimer -= safeDt;
        if (cheerHeartTimer <= 0) {
          cheerHeartTimer = 0.35;
          spawnHeartParticles(pos, 2);
        }
      }

      // Teleport gently closer if Niamh ever falls > 28m behind
      const distToPlayer = Math.hypot(playerPos.x - pos.x, playerPos.z - pos.z);
      if (distToPlayer > TELEPORT_THRESHOLD) {
        const sweet = computeFollowSweetSpot(playerPos, playerFacingYaw);
        pos.x = sweet.x;
        pos.z = sweet.z;
        resolveColliders();
        const tpGround = terrain.getHeightAt(pos.x, pos.z);
        pos.y = tpGround < terrain.waterLevel - 0.35 ? terrain.waterLevel - 0.55 : tpGround;
        vel.set(0, 0, 0);
        isMoving = false;
      }

      const groundHere = terrain.getHeightAt(pos.x, pos.z);
      const isSwimming = groundHere < terrain.waterLevel - 0.35;

      // Follow target sweet spot (~2.3m to Rose's side/slightly behind)
      const sweet = computeFollowSweetSpot(playerPos, playerFacingYaw);
      const dxSweet = sweet.x - pos.x;
      const dzSweet = sweet.z - pos.z;
      const distToSweet = Math.hypot(dxSweet, dzSweet);
      const currDistToPlayer = Math.hypot(playerPos.x - pos.x, playerPos.z - pos.z);

      // Pause locomotion cleanly while waving back or cheering beside Rose
      const isSocialPause =
        !isSwimming &&
        ((cheerTimer > 0 && currDistToPlayer < 4.5) ||
          (isPlayerWaving && currDistToPlayer < 10));

      // Prevent spinning/orbiting around Rose when Rose turns in place nearby
      const playerMostlyStill = smoothedPlayerSpeed < 0.55;
      const comfortablyClose = currDistToPlayer >= 1.55 && currDistToPlayer <= 3.35;

      if (isSocialPause) {
        isMoving = false;
      } else if (playerMostlyStill && comfortablyClose && distToSweet < 2.2) {
        isMoving = false;
      } else if (!isMoving && (distToSweet > 0.78 || currDistToPlayer > 3.15)) {
        isMoving = true;
      } else if (isMoving && distToSweet < 0.36 && currDistToPlayer < 3.0) {
        isMoving = false;
      }

      let desiredVx = 0;
      let desiredVz = 0;
      let wantsRun = false;

      if (isMoving && distToSweet > 0.05) {
        let dirX = dxSweet / distToSweet;
        let dirZ = dzSweet / distToSweet;

        // Smooth predictive collider deflection so Niamh glides around trees/rocks
        const colliders = terrain.getColliders();
        for (let i = 0; i < colliders.length; i++) {
          const col = colliders[i];
          if (col.height !== undefined) {
            const colBaseY = terrain.getHeightAt(col.x, col.z);
            if (pos.y > colBaseY + col.height) continue;
          }
          const ox = pos.x - col.x;
          const oz = pos.z - col.z;
          const distCol = Math.hypot(ox, oz);
          const avoidRange = NIAMH_RADIUS + col.radius + 1.35;
          if (distCol < avoidRange && distCol > 0.001) {
            const strength = (1 - distCol / avoidRange) * 1.45;
            dirX += (ox / distCol) * strength;
            dirZ += (oz / distCol) * strength;
          }
        }

        const dirLen = Math.hypot(dirX, dirZ);
        if (dirLen > 0.001) {
          dirX /= dirLen;
          dirZ /= dirLen;
        }

        wantsRun = currDistToPlayer > 3.2 || distToSweet > 3.4 || smoothedPlayerSpeed > 6.2;

        let targetSpeed: number;
        if (isSwimming) {
          targetSpeed = currDistToPlayer > 5.0 ? 6.4 : 4.6;
        } else if (wantsRun) {
          targetSpeed = currDistToPlayer > 10.0 ? 11.2 : Math.max(7.2, Math.min(9.8, smoothedPlayerSpeed + 0.8));
        } else {
          targetSpeed = clamp(distToSweet * 2.4 + smoothedPlayerSpeed * 0.55, 2.4, 5.2);
        }

        desiredVx = dirX * targetSpeed;
        desiredVz = dirZ * targetSpeed;
      }

      const accelLambda = isSwimming ? 5.5 : isMoving ? 10.0 : 12.0;
      vel.x = damp(vel.x, desiredVx, accelLambda, safeDt);
      vel.z = damp(vel.z, desiredVz, accelLambda, safeDt);

      pos.x += vel.x * safeDt;
      pos.z += vel.z * safeDt;

      // Hard circle-circle collider push-out + island boundary clamp
      resolveColliders();

      // Ground / deep-water buoyancy vertical positioning
      const postGroundY = terrain.getHeightAt(pos.x, pos.z);
      const nowSwimming = postGroundY < terrain.waterLevel - 0.35;
      const targetY = nowSwimming ? terrain.waterLevel - 0.55 : postGroundY;
      pos.y = damp(pos.y, targetY, nowSwimming ? 7.5 : 22.0, safeDt);

      const horizSpeed = Math.hypot(vel.x, vel.z);

      // Select animation state cleanly
      if (cheerTimer > 0) {
        animState = 'cheer';
      } else if (nowSwimming) {
        animState = 'swim';
      } else if (isPlayerWaving && !isMoving && currDistToPlayer < 12) {
        animState = 'wave';
      } else if (horizSpeed > 5.8 || (wantsRun && horizSpeed > 4.2)) {
        animState = 'run';
      } else if (horizSpeed > 0.45) {
        animState = 'walk';
      } else {
        animState = 'idle';
      }

      // Smooth facing orientation: face Rose during social moments or idle, face movement when traveling
      let targetYaw = facingYaw;
      if (animState === 'wave' || animState === 'cheer') {
        targetYaw = Math.atan2(playerPos.x - pos.x, playerPos.z - pos.z);
      } else if (horizSpeed > 0.35) {
        targetYaw = Math.atan2(vel.x, vel.z);
      } else if (currDistToPlayer < 8.5) {
        targetYaw = Math.atan2(playerPos.x - pos.x, playerPos.z - pos.z);
      }
      const yawDiff = shortestAngleDiff(facingYaw, targetYaw);
      facingYaw += yawDiff * (1 - Math.exp(-(horizSpeed > 0.35 ? 10.0 : 6.0) * safeDt));

      root.position.copy(pos);
      root.rotation.y = facingYaw;

      updatePose(safeDt, elapsedTime, playerPos, horizSpeed, nowSwimming);
      updateHeartParticles(safeDt);
    },
  };
}
