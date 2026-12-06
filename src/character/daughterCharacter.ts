import * as THREE from 'three';
import type { AnimationState, CharacterControllerHandle } from '../types';
import { loadNormalizedGLB } from './glbLoader';

// Palette calibrated directly to the turnaround reference (fair porcelain-peach skin, light golden-brown hair)
const COLORS = {
  skin: '#ffe2d6',
  skinWarm: '#f9cec0',
  skinInnerEar: '#f0b6a6',
  cheekBlush: '#f59aa6',
  lip: '#d6828a',
  eyebrow: '#a8875a',
  lash: '#3f261b',
  sclera: '#ffffff',
  hairBase: '#e4c587',
  hairHighlight: '#f4daa2',
  hairShadow: '#cca96c',
  hairTie: '#b89258',
  jacketMint: '#c5e4d4',
  jacketMintSeam: '#a9cfbc',
  jacketPurple: '#a189cf',
  jacketPurpleTrim: '#856db3',
  jacketPink: '#e6a3b8',
  jacketPinkSeam: '#cf879f',
  innerShirt: '#ebb2c0',
  zipperMetal: '#ebe5f0',
  leggingBase: '#ebeded',
  sneakerPink: '#edc0cc',
  sneakerSole: '#f8f6f4',
  sneakerLace: '#ffffff',
  gliderCanopyA: '#c6b8f2',
  gliderCanopyB: '#aee6de',
  gliderGold: '#f7df94',
  gliderHandle: '#ebd2b4',
} as const;

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function enableShadows(object: THREE.Object3D): void {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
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

  // Cap both ends cleanly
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

function createFloralLeggingTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = COLORS.leggingBase;
    ctx.fillRect(0, 0, size, size);

    const rand = createSeededRandom(4217);

    // Subtle fabric grain
    for (let i = 0; i < 650; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(205,212,212,0.22)';
      ctx.fillRect(rand() * size, rand() * size, 2, 2);
    }

    const drawLeaf = (cx: number, cy: number, angle: number, len: number, wid: number, tone: string) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(len * 0.5, -wid, len, 0);
      ctx.quadraticCurveTo(len * 0.5, wid, 0, 0);
      ctx.fill();
      ctx.strokeStyle = 'rgba(85, 118, 92, 0.45)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(1, 0);
      ctx.lineTo(len * 0.82, 0);
      ctx.stroke();
      ctx.restore();
    };

    const drawRose = (cx: number, cy: number, r: number, rot: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);

      // Outer blush petals
      ctx.fillStyle = '#f0a8bc';
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42, r * 0.54, 0, Math.PI * 2);
        ctx.fill();
      }

      // Inner deeper rose petals
      ctx.fillStyle = '#d87a98';
      for (let p = 0; p < 4; p++) {
        const a = (p / 4) * Math.PI * 2 + 0.35;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 0.22, Math.sin(a) * r * 0.22, r * 0.34, 0, Math.PI * 2);
        ctx.fill();
      }

      // Highlight center curl
      ctx.fillStyle = '#c46384';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f7cbd8';
      ctx.beginPath();
      ctx.arc(-r * 0.1, -r * 0.1, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const clusters: Array<{ x: number; y: number; r: number; rot: number }> = [
      { x: 28, y: 30, r: 12, rot: 0.2 },
      { x: 96, y: 24, r: 9.5, rot: 1.1 },
      { x: 168, y: 42, r: 13, rot: 2.3 },
      { x: 226, y: 26, r: 10, rot: 0.7 },
      { x: 56, y: 92, r: 13.5, rot: 1.9 },
      { x: 132, y: 98, r: 11, rot: 0.5 },
      { x: 204, y: 102, r: 12.5, rot: 2.8 },
      { x: 24, y: 158, r: 11, rot: 1.4 },
      { x: 98, y: 166, r: 13, rot: 2.1 },
      { x: 170, y: 156, r: 10, rot: 0.9 },
      { x: 234, y: 170, r: 12, rot: 1.7 },
      { x: 52, y: 222, r: 12.5, rot: 2.6 },
      { x: 136, y: 228, r: 11.5, rot: 0.3 },
      { x: 208, y: 224, r: 10.5, rot: 1.5 },
    ];

    const leafColors = ['#7fa886', '#91b997', '#6d9775'];

    for (const c of clusters) {
      const leafAngles = [c.rot - 0.5, c.rot + 1.6, c.rot + 3.4];
      for (let ox = -size; ox <= size; ox += size) {
        for (let oy = -size; oy <= size; oy += size) {
          const px = c.x + ox;
          const py = c.y + oy;
          if (px < -32 || px > size + 32 || py < -32 || py > size + 32) continue;

          leafAngles.forEach((ang, idx) => {
            drawLeaf(
              px + Math.cos(ang) * c.r * 0.45,
              py + Math.sin(ang) * c.r * 0.45,
              ang,
              c.r * (1.25 + (idx % 2) * 0.25),
              c.r * 0.48,
              leafColors[idx % leafColors.length],
            );
          });
          drawRose(px, py, c.r, c.rot);
        }
      }
    }

    // Small scattered buds & sage sprigs for rich floral coverage
    for (let i = 0; i < 24; i++) {
      const bx = rand() * size;
      const by = rand() * size;
      const ang = rand() * Math.PI * 2;
      const br = 4 + rand() * 2.5;
      for (let ox = -size; ox <= size; ox += size) {
        for (let oy = -size; oy <= size; oy += size) {
          const px = bx + ox;
          const py = by + oy;
          if (px < -16 || px > size + 16 || py < -16 || py > size + 16) continue;
          drawLeaf(px, py, ang, br * 2.0, br * 0.72, '#86af8d');
          ctx.fillStyle = i % 2 === 0 ? '#e89bb2' : '#f2b8c9';
          ctx.beginPath();
          ctx.arc(px, py, br, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1.6, 1.3);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createSneakerUpperTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = COLORS.sneakerPink;
    ctx.fillRect(0, 0, size, size);

    const rand = createSeededRandom(9011);
    const dotColors = ['#ffffff', '#f5dce3', '#bfe0cf', '#d6829e'];
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = dotColors[i % dotColors.length];
      ctx.beginPath();
      ctx.arc(rand() * size, rand() * size, 1.5 + rand() * 1.4, 0, Math.PI * 2);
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

function createIrisTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;
    const grad = ctx.createRadialGradient(cx, cy + 8, 8, cx, cy, size * 0.5);
    grad.addColorStop(0.0, '#180d09');
    grad.addColorStop(0.42, '#1c0f0a');
    grad.addColorStop(0.45, '#683f28');
    grad.addColorStop(0.75, '#462818');
    grad.addColorStop(0.95, '#26140c');
    grad.addColorStop(1.0, '#1e100a');

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle iris radial strokes
    ctx.strokeStyle = 'rgba(145, 96, 62, 0.25)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 28, cy + Math.sin(a) * 28);
      ctx.lineTo(cx + Math.cos(a) * 56, cy + Math.sin(a) * 56);
      ctx.stroke();
    }

    // Crisp pupil
    ctx.fillStyle = '#140a07';
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createSculptedHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.188, 36, 28);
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

    // Toddler Pixar proportions: slightly wider lower cheeks, soft brow, gentle chin
    x *= 1.04;
    y *= 1.03;
    z *= 0.97;

    if (y < 0.02) {
      const lowerWeight = THREE.MathUtils.clamp((0.02 - y) / 0.18, 0, 1);
      // Plump rounded 2.5-year-old toddler cheeks outward & forward
      const sideFactor = THREE.MathUtils.clamp((Math.abs(x) - 0.025) / 0.14, 0, 1);
      if (z > 0) {
        x += Math.sign(x) * 0.025 * lowerWeight * sideFactor;
        z += 0.018 * lowerWeight * sideFactor * (1 - Math.abs(y) * 2.1);
      }
      // Subtle soft chin taper at very bottom
      if (y < -0.1) {
        const chinWeight = THREE.MathUtils.clamp((-0.1 - y) / 0.09, 0, 1);
        x *= 1 - 0.12 * chinWeight;
        z += 0.012 * chinWeight * (z > 0 ? 1 : 0);
      }
    }

    // Gentle eye socket recess so large eyes nestle naturally
    for (const side of [-1, 1]) {
      const dx = x - side * 0.068;
      const dy = y - 0.012;
      const dz = z - 0.155;
      const eyeDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (eyeDist < 0.056 && z > 0.08) {
        const recess = (1 - eyeDist / 0.056) * 0.013;
        z -= recess;
      }
    }

    pos.setXYZ(i, x, y, z);

    // Vertex-painted airbrushed rosy cheeks + soft nose warmth
    tempColor.copy(skinColor);

    const leftBlushDist = Math.hypot(x - 0.102, (y + 0.034) * 1.15, z - 0.142);
    const rightBlushDist = Math.hypot(x + 0.102, (y + 0.034) * 1.15, z - 0.142);
    const blushDist = Math.min(leftBlushDist, rightBlushDist);
    const blushWeight = THREE.MathUtils.smoothstep(0.082 - blushDist, 0, 0.072) * 0.72;
    tempColor.lerp(blushColor, blushWeight);

    const noseWarmDist = Math.hypot(x, y + 0.025, z - 0.182);
    const warmWeight = THREE.MathUtils.smoothstep(0.048 - noseWarmDist, 0, 0.045) * 0.45;
    tempColor.lerp(warmSkinColor, warmWeight);

    colors[i * 3] = tempColor.r;
    colors[i * 3 + 1] = tempColor.g;
    colors[i * 3 + 2] = tempColor.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function createJacketSurfaceRadius(yLocal: number): number {
  // Smooth jacket radius curve matching the lower pink baffles (-0.07..0.195) and upper purple yoke (0.195..0.355)
  if (yLocal <= 0.195) {
    // 3 plump horizontal quilted baffles
    const t = THREE.MathUtils.clamp((yLocal - -0.07) / 0.265, 0, 1);
    const baseEnvelope = 0.144 - t * 0.015;
    const hemTuck = t < 0.12 ? (1 - t / 0.12) * 0.022 : 0;
    const baffleWave = Math.sin(t * Math.PI * 3);
    const bulge = Math.abs(baffleWave) * 0.014 - 0.004;
    return baseEnvelope - hemTuck + bulge;
  }
  const t = THREE.MathUtils.clamp((yLocal - 0.195) / 0.16, 0, 1);
  if (t < 0.35) {
    return THREE.MathUtils.lerp(0.128, 0.131, t / 0.35);
  }
  const topT = (t - 0.35) / 0.65;
  return THREE.MathUtils.lerp(0.131, 0.068, Math.pow(topT, 1.45));
}

function createJacketLatheSection(
  yStart: number,
  yEnd: number,
  steps: number,
  capBottom: boolean,
): THREE.BufferGeometry {
  const points: THREE.Vector2[] = [];
  if (capBottom) {
    points.push(new THREE.Vector2(0.001, yStart));
    points.push(new THREE.Vector2(createJacketSurfaceRadius(yStart) * 0.86, yStart + 0.005));
  }
  for (let i = 0; i <= steps; i++) {
    const y = THREE.MathUtils.lerp(yStart, yEnd, i / steps);
    points.push(new THREE.Vector2(createJacketSurfaceRadius(y), y));
  }
  const geo = new THREE.LatheGeometry(points, 40);
  geo.scale(1.06, 1, 0.9);
  geo.computeVertexNormals();
  return geo;
}

function createStarlightGlider(): {
  gliderMesh: THREE.Group;
  charms: THREE.Group[];
} {
  const gliderMesh = new THREE.Group();
  gliderMesh.name = 'StarlightGlider';

  const goldMat = new THREE.MeshStandardMaterial({
    color: COLORS.gliderGold,
    roughness: 0.32,
    metalness: 0.35,
    emissive: '#f5d26b',
    emissiveIntensity: 0.22,
  });

  const handleMat = new THREE.MeshStandardMaterial({
    color: COLORS.gliderHandle,
    roughness: 0.5,
    metalness: 0.05,
  });

  const canopyLavenderMat = new THREE.MeshStandardMaterial({
    color: COLORS.gliderCanopyA,
    roughness: 0.42,
    metalness: 0.08,
    emissive: '#8f7de0',
    emissiveIntensity: 0.16,
    side: THREE.DoubleSide,
  });

  const canopyAquaMat = new THREE.MeshStandardMaterial({
    color: COLORS.gliderCanopyB,
    roughness: 0.42,
    metalness: 0.08,
    emissive: '#7ad8ca',
    emissiveIntensity: 0.16,
    side: THREE.DoubleSide,
  });

  // Handlebar centered at local (0, 0, 0) where her raised hands grip it
  const gripBar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.28, 12), handleMat);
  gripBar.rotation.z = Math.PI / 2;
  gliderMesh.add(gripBar);

  for (const side of [-1, 1]) {
    const gripTip = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), goldMat);
    gripTip.position.set(side * 0.145, 0, 0);
    gliderMesh.add(gripTip);
  }

  // Curved starlight shaft rising from handle up to overhead canopy
  const shaftCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.18, 0.015),
    new THREE.Vector3(0, 0.39, -0.05),
    new THREE.Vector3(0, 0.56, -0.12),
  ]);
  const shaft = new THREE.Mesh(
    createTaperedTubeGeometry(shaftCurve, 18, 10, (t) => 0.015 - t * 0.004),
    goldMat,
  );
  gliderMesh.add(shaft);

  // Canopy group sitting cleanly above the head
  const canopyGroup = new THREE.Group();
  canopyGroup.position.set(0, 0.56, -0.12);
  canopyGroup.rotation.x = 0.06;
  gliderMesh.add(canopyGroup);

  // 8-petal scalloped starlight leaf/parasol canopy
  const petalCount = 8;
  const canopyRadius = 0.56;
  for (let i = 0; i < petalCount; i++) {
    const angle = (i / petalCount) * Math.PI * 2;
    const petalPivot = new THREE.Group();
    petalPivot.rotation.y = angle;

    const petalGeo = new THREE.SphereGeometry(0.24, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.45);
    petalGeo.scale(0.86, 0.34, 1.38);
    const petalMesh = new THREE.Mesh(
      petalGeo,
      i % 2 === 0 ? canopyLavenderMat : canopyAquaMat,
    );
    petalMesh.position.set(0, -0.02, canopyRadius * 0.46);
    petalMesh.rotation.x = 0.24;
    petalPivot.add(petalMesh);

    // Golden parasol rib under each petal
    const ribCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.02, 0.02),
      new THREE.Vector3(0, 0.0, canopyRadius * 0.48),
      new THREE.Vector3(0, -0.09, canopyRadius * 0.94),
    ]);
    const rib = new THREE.Mesh(
      createTaperedTubeGeometry(ribCurve, 10, 6, (t) => 0.009 * (1 - t * 0.45)),
      goldMat,
    );
    petalPivot.add(rib);

    // Little gold pearl tip on every petal edge
    const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), goldMat);
    pearl.position.set(0, -0.095, canopyRadius * 0.96);
    petalPivot.add(pearl);

    canopyGroup.add(petalPivot);
  }

  // Glowing starlight finial at apex
  const finialBase = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.08, 12), goldMat);
  finialBase.position.y = 0.05;
  canopyGroup.add(finialBase);

  const starFinial = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), goldMat);
  starFinial.position.y = 0.12;
  starFinial.scale.set(1, 1.25, 0.55);
  canopyGroup.add(starFinial);

  // Dangling swaying star charms on left & right canopy tips
  const charms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const charmPivot = new THREE.Group();
    charmPivot.position.set(side * (canopyRadius * 0.92), -0.09, 0);

    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.14, 6), goldMat);
    cord.position.y = -0.07;
    charmPivot.add(cord);

    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.032, 0), goldMat);
    star.position.y = -0.15;
    star.scale.set(1, 1.15, 0.55);
    charmPivot.add(star);

    canopyGroup.add(charmPivot);
    charms.push(charmPivot);
  }

  enableShadows(gliderMesh);
  return { gliderMesh, charms };
}

/**
 * Builds the procedural Pixar-like 3D daughter character (~1.35 units tall, facing +Z, feet at y = 0)
 * with hierarchical joint rig, smooth procedural animations, procedural floral leggings,
 * starlight glider, and seamless runtime custom GLB swapping.
 */
export function createDaughterCharacter(): CharacterControllerHandle {
  const root = new THREE.Group();
  root.name = 'DaughterCharacterRoot';

  const proceduralGroup = new THREE.Group();
  proceduralGroup.name = 'ProceduralDaughterRig';
  root.add(proceduralGroup);

  const customGLBWrapper = new THREE.Group();
  customGLBWrapper.name = 'CustomGLBWrapper';
  customGLBWrapper.visible = false;
  root.add(customGLBWrapper);

  // Shared materials — soft Pixar subsurface-like bounce keeps fair skin bright & never muddy
  const skinMat = new THREE.MeshStandardMaterial({
    color: COLORS.skin,
    roughness: 0.52,
    metalness: 0.0,
    emissive: '#ffd5c6',
    emissiveIntensity: 0.16,
  });

  const headSkinMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.5,
    metalness: 0.0,
    emissive: '#ffd8ca',
    emissiveIntensity: 0.16,
  });

  const innerEarMat = new THREE.MeshStandardMaterial({
    color: COLORS.skinInnerEar,
    roughness: 0.62,
    metalness: 0.0,
    emissive: '#f2b8a8',
    emissiveIntensity: 0.12,
  });

  const warmSkinMat = new THREE.MeshStandardMaterial({
    color: COLORS.skinWarm,
    roughness: 0.52,
    metalness: 0.0,
    emissive: '#ffd0c0',
    emissiveIntensity: 0.14,
  });

  const lipMat = new THREE.MeshStandardMaterial({
    color: COLORS.lip,
    roughness: 0.42,
    metalness: 0.0,
    emissive: '#d6828a',
    emissiveIntensity: 0.08,
  });

  const hairMat = new THREE.MeshStandardMaterial({
    color: COLORS.hairBase,
    roughness: 0.44,
    metalness: 0.04,
    emissive: '#a68548',
    emissiveIntensity: 0.16,
    side: THREE.DoubleSide,
  });

  const hairHighlightMat = new THREE.MeshStandardMaterial({
    color: COLORS.hairHighlight,
    roughness: 0.4,
    metalness: 0.05,
    emissive: '#ba9856',
    emissiveIntensity: 0.18,
    side: THREE.DoubleSide,
  });

  const hairShadowMat = new THREE.MeshStandardMaterial({
    color: COLORS.hairShadow,
    roughness: 0.5,
    metalness: 0.03,
    emissive: '#8f6e38',
    emissiveIntensity: 0.14,
    side: THREE.DoubleSide,
  });

  const hairTieMat = new THREE.MeshStandardMaterial({
    color: COLORS.hairTie,
    roughness: 0.78,
    metalness: 0.0,
  });

  const eyebrowMat = new THREE.MeshStandardMaterial({
    color: COLORS.eyebrow,
    roughness: 0.72,
    metalness: 0.0,
  });

  const lashMat = new THREE.MeshStandardMaterial({
    color: COLORS.lash,
    roughness: 0.5,
    metalness: 0.0,
  });

  const scleraMat = new THREE.MeshStandardMaterial({
    color: COLORS.sclera,
    roughness: 0.25,
    metalness: 0.0,
  });

  const irisTex = createIrisTexture();
  const irisMat = new THREE.MeshStandardMaterial({
    map: irisTex,
    roughness: 0.16,
    metalness: 0.0,
  });

  const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const mintMat = new THREE.MeshStandardMaterial({
    color: COLORS.jacketMint,
    roughness: 0.64,
    metalness: 0.02,
  });

  const mintSeamMat = new THREE.MeshStandardMaterial({
    color: COLORS.jacketMintSeam,
    roughness: 0.68,
    metalness: 0.02,
  });

  const purpleMat = new THREE.MeshStandardMaterial({
    color: COLORS.jacketPurple,
    roughness: 0.6,
    metalness: 0.03,
  });

  const purpleTrimMat = new THREE.MeshStandardMaterial({
    color: COLORS.jacketPurpleTrim,
    roughness: 0.56,
    metalness: 0.05,
  });

  const pinkMat = new THREE.MeshStandardMaterial({
    color: COLORS.jacketPink,
    roughness: 0.62,
    metalness: 0.02,
  });

  const pinkSeamMat = new THREE.MeshStandardMaterial({
    color: COLORS.jacketPinkSeam,
    roughness: 0.66,
    metalness: 0.02,
  });

  const innerShirtMat = new THREE.MeshStandardMaterial({
    color: COLORS.innerShirt,
    roughness: 0.78,
    metalness: 0.0,
  });

  const zipperMetalMat = new THREE.MeshStandardMaterial({
    color: COLORS.zipperMetal,
    roughness: 0.35,
    metalness: 0.45,
  });

  const floralTexture = createFloralLeggingTexture();
  const leggingMat = new THREE.MeshStandardMaterial({
    map: floralTexture,
    roughness: 0.82,
    metalness: 0.0,
  });

  const sneakerUpperTexture = createSneakerUpperTexture();
  const sneakerUpperMat = new THREE.MeshStandardMaterial({
    map: sneakerUpperTexture,
    roughness: 0.72,
    metalness: 0.0,
  });

  const sneakerSoleMat = new THREE.MeshStandardMaterial({
    color: COLORS.sneakerSole,
    roughness: 0.65,
    metalness: 0.0,
  });

  const sneakerLaceMat = new THREE.MeshStandardMaterial({
    color: COLORS.sneakerLace,
    roughness: 0.6,
    metalness: 0.0,
  });

  // =========================================================================
  // HIERARCHICAL RIG: 2.5-year-old toddler proportions (~3.1 heads tall, feet at y = 0.00)
  // =========================================================================
  const BASE_HIP_Y = 0.34;
  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'bodyPivot';
  bodyPivot.position.set(0, BASE_HIP_Y, 0);
  proceduralGroup.add(bodyPivot);

  const torso = new THREE.Group();
  torso.name = 'torso';
  // Plumper, shorter bundled-up toddler coat proportions
  torso.scale.set(1.07, 0.86, 1.1);
  bodyPivot.add(torso);

  // --- QUILTED PUFFER JACKET ---
  const lowerJacket = new THREE.Mesh(createJacketLatheSection(-0.07, 0.195, 22, true), pinkMat);
  torso.add(lowerJacket);

  const upperYoke = new THREE.Mesh(createJacketLatheSection(0.195, 0.355, 14, false), purpleMat);
  torso.add(upperYoke);

  // Subtle horizontal stitched seam accents on lower pink baffles
  for (const seamY of [0.025, 0.112]) {
    const r = createJacketSurfaceRadius(seamY);
    const seamRing = new THREE.Mesh(new THREE.TorusGeometry(r * 0.995, 0.0035, 8, 36), pinkSeamMat);
    seamRing.rotation.x = Math.PI / 2;
    seamRing.scale.set(1.06, 0.9, 1);
    seamRing.position.y = seamY;
    torso.add(seamRing);
  }

  // Center front zipper placket hugging the contoured coat profile
  const zipperCurvePoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const y = THREE.MathUtils.lerp(-0.06, 0.352, i / 16);
    const z = createJacketSurfaceRadius(y) * 0.9 + 0.002;
    zipperCurvePoints.push(new THREE.Vector3(0, y, z));
  }
  const zipperCurve = new THREE.CatmullRomCurve3(zipperCurvePoints);

  const zipperTrack = new THREE.Mesh(
    createTaperedTubeGeometry(zipperCurve, 18, 6, () => 0.0045, 1.4, 0.7),
    zipperMetalMat,
  );
  torso.add(zipperTrack);

  for (const side of [-1, 1]) {
    const placketCurve = new THREE.CatmullRomCurve3(
      zipperCurvePoints.map((p) => {
        const matY = p.y;
        const trimX = side * 0.011;
        return new THREE.Vector3(trimX, matY, p.z - 0.001);
      }),
    );
    const placketLower = new THREE.Mesh(
      createTaperedTubeGeometry(
        new THREE.CatmullRomCurve3(placketCurve.getPoints(16).slice(0, 10)),
        10,
        6,
        () => 0.0055,
      ),
      pinkSeamMat,
    );
    torso.add(placketLower);

    const placketUpper = new THREE.Mesh(
      createTaperedTubeGeometry(
        new THREE.CatmullRomCurve3(placketCurve.getPoints(16).slice(9)),
        8,
        6,
        () => 0.0055,
      ),
      purpleTrimMat,
    );
    torso.add(placketUpper);
  }

  // Zipper pull near neck
  const zipperPull = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.018, 0.008), zipperMetalMat);
  zipperPull.position.set(0, 0.34, createJacketSurfaceRadius(0.34) * 0.9 + 0.008);
  zipperPull.rotation.x = -0.25;
  torso.add(zipperPull);

  // Left chest vertical zipper accent (+X is anatomical left when facing +Z)
  const chestZipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.056, 0.232, createJacketSurfaceRadius(0.232) * 0.855 + 0.003),
    new THREE.Vector3(0.056, 0.268, createJacketSurfaceRadius(0.268) * 0.855 + 0.004),
    new THREE.Vector3(0.055, 0.304, createJacketSurfaceRadius(0.304) * 0.84 + 0.004),
  ]);
  const chestZipTrim = new THREE.Mesh(
    createTaperedTubeGeometry(chestZipCurve, 8, 6, () => 0.005),
    purpleTrimMat,
  );
  torso.add(chestZipTrim);

  const chestZipPull = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.014, 0.007), zipperMetalMat);
  chestZipPull.position.set(0.055, 0.298, createJacketSurfaceRadius(0.298) * 0.845 + 0.008);
  torso.add(chestZipPull);

  // Side pocket flaps/welts on lower dusty rose front
  for (const side of [-1, 1]) {
    const pocketWelt = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.068, 6, 10), pinkSeamMat);
    pocketWelt.position.set(side * 0.088, 0.054, 0.103);
    pocketWelt.rotation.z = side * -0.34;
    pocketWelt.rotation.y = side * 0.56;
    pocketWelt.rotation.x = 0.08;
    torso.add(pocketWelt);
  }

  // Stand collar in pastel mint/sage green (#bfe0cf) + soft pink inner neckline peek
  const innerNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.064, 0.045, 20), innerShirtMat);
  innerNeck.position.y = 0.358;
  torso.add(innerNeck);

  const collarArc = new THREE.TorusGeometry(0.072, 0.025, 14, 28, Math.PI * 1.62);
  const standCollar = new THREE.Mesh(collarArc, mintMat);
  standCollar.rotation.x = Math.PI / 2;
  standCollar.rotation.z = Math.PI * 0.69; // Open gap cleanly facing +Z front
  standCollar.position.y = 0.365;
  standCollar.scale.set(1.06, 0.96, 1.15);
  torso.add(standCollar);

  for (const side of [-1, 1]) {
    const collarEnd = new THREE.Mesh(new THREE.SphereGeometry(0.0245, 12, 10), mintMat);
    const angle = side * 0.58;
    collarEnd.position.set(Math.sin(angle) * 0.076, 0.365, Math.cos(angle) * 0.069);
    collarEnd.scale.set(1, 1.15, 0.95);
    torso.add(collarEnd);
  }

  // --- NECK & HEAD GROUP (oversized 2.5-year-old toddler head, compensated for torso scale) ---
  const headGroup = new THREE.Group();
  headGroup.name = 'headGroup';
  headGroup.position.set(0, 0.376, 0.004);
  headGroup.scale.set(1.16 / 1.07, 1.16 / 0.86, 1.16 / 1.1);
  torso.add(headGroup);

  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.05, 0.058, 16), skinMat);
  neckMesh.position.y = 0.018;
  headGroup.add(neckMesh);

  // Head center sits at local y = 0.195 (~world y = 1.063)
  const HEAD_CENTER_Y = 0.195;
  const faceGroup = new THREE.Group();
  faceGroup.position.set(0, HEAD_CENTER_Y, 0);
  headGroup.add(faceGroup);

  const headMesh = new THREE.Mesh(createSculptedHeadGeometry(), headSkinMat);
  faceGroup.add(headMesh);

  // Cute ears
  for (const side of [-1, 1]) {
    const earGroup = new THREE.Group();
    earGroup.position.set(side * 0.192, -0.024, -0.014);
    earGroup.rotation.y = side * 0.28;
    earGroup.rotation.z = side * -0.14;

    const outerEar = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 12), skinMat);
    outerEar.scale.set(0.52, 1.12, 0.85);
    earGroup.add(outerEar);

    const innerEar = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), innerEarMat);
    innerEar.position.set(side * 0.007, -0.002, 0.006);
    innerEar.scale.set(0.45, 0.9, 0.7);
    earGroup.add(innerEar);

    faceGroup.add(earGroup);
  }

  // Cute small button nose
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 12), warmSkinMat);
  nose.position.set(0, -0.024, 0.184);
  nose.scale.set(1.06, 0.84, 0.96);
  faceGroup.add(nose);

  // Gentle warm smile curve
  const smileCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.042, -0.068, 0.172),
    new THREE.Vector3(-0.02, -0.078, 0.181),
    new THREE.Vector3(0, -0.08, 0.183),
    new THREE.Vector3(0.02, -0.078, 0.181),
    new THREE.Vector3(0.042, -0.068, 0.172),
  ]);
  const smile = new THREE.Mesh(
    createTaperedTubeGeometry(smileCurve, 16, 8, (t) => 0.0046 * (1 - 0.35 * Math.pow(t * 2 - 1, 2))),
    lipMat,
  );
  faceGroup.add(smile);

  // Subtle lower lip pillow shadow
  const lowerLip = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), warmSkinMat);
  lowerLip.position.set(0, -0.094, 0.17);
  lowerLip.scale.set(1.5, 0.55, 0.6);
  faceGroup.add(lowerLip);

  // Big expressive toddler eyes + blinking upper eyelids (slightly larger & lower for 2.5yo cuteness)
  const eyelids: THREE.Mesh[] = [];
  const eyebrows: THREE.Mesh[] = [];
  const EYE_RADIUS = 0.04;

  for (const side of [-1, 1]) {
    const eyePivot = new THREE.Group();
    eyePivot.position.set(side * 0.068, 0.006, 0.155);
    eyePivot.rotation.y = side * 0.2;
    faceGroup.add(eyePivot);

    // White sclera dome
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(EYE_RADIUS, 20, 16), scleraMat);
    sclera.scale.set(1.02, 1.06, 0.65);
    eyePivot.add(sclera);

    // Warm dark-brown iris + pupil
    const iris = new THREE.Mesh(
      new THREE.SphereGeometry(EYE_RADIUS * 0.72, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.5),
      irisMat,
    );
    iris.rotation.x = Math.PI / 2;
    iris.position.set(side * -0.001, 0, EYE_RADIUS * 0.38);
    iris.scale.set(1, 0.55, 1.04);
    eyePivot.add(iris);

    // Crisp white specular highlights
    const mainHighlight = new THREE.Mesh(new THREE.SphereGeometry(0.0072, 10, 8), highlightMat);
    mainHighlight.position.set(-0.011, 0.011, EYE_RADIUS * 0.68);
    mainHighlight.scale.set(1, 1, 0.5);
    eyePivot.add(mainHighlight);

    const subHighlight = new THREE.Mesh(new THREE.SphereGeometry(0.0036, 8, 6), highlightMat);
    subHighlight.position.set(0.009, -0.009, EYE_RADIUS * 0.67);
    subHighlight.scale.set(1, 1, 0.5);
    eyePivot.add(subHighlight);

    // Curved upper lash rim
    const lashRim = new THREE.Mesh(
      new THREE.TorusGeometry(EYE_RADIUS * 0.99, 0.0036, 8, 18, Math.PI * 0.96),
      lashMat,
    );
    lashRim.position.z = EYE_RADIUS * 0.16;
    lashRim.rotation.z = 0.06;
    lashRim.scale.set(1.04, 1.08, 0.8);
    eyePivot.add(lashRim);

    // Blinking upper eyelid dome
    const eyelidGeo = new THREE.SphereGeometry(
      EYE_RADIUS * 1.08,
      18,
      12,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.48,
    );
    const eyelid = new THREE.Mesh(eyelidGeo, skinMat);
    eyelid.scale.set(1.04, 1.08, 0.72);
    eyelid.rotation.x = -0.82; // Open resting angle tucked inside socket
    eyePivot.add(eyelid);
    eyelids.push(eyelid);

    // Eyelash line attached to eyelid bottom edge
    const movingLash = new THREE.Mesh(
      new THREE.TorusGeometry(EYE_RADIUS * 1.08, 0.0028, 6, 16, Math.PI),
      lashMat,
    );
    movingLash.rotation.x = Math.PI / 2;
    movingLash.scale.set(1.04, 0.72, 1);
    eyelid.add(movingLash);

    // Soft curved brown eyebrows
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.038, 0.066, 0.165),
      new THREE.Vector3(side * 0.066, 0.078, 0.171),
      new THREE.Vector3(side * 0.098, 0.065, 0.155),
    ]);
    const brow = new THREE.Mesh(
      createTaperedTubeGeometry(browCurve, 12, 8, (t) => 0.0078 * (1 - 0.35 * Math.pow(t * 2 - 1, 2))),
      eyebrowMat,
    );
    faceGroup.add(brow);
    eyebrows.push(brow);
  }

  // --- HAIR: Cap (pulled cleanly behind hairline so forehead & eyes are 100% clear!), Parted Bangs, Wavy Curtain, Twin Space Buns ---
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.194, 28, 22, 0, Math.PI * 2, 0, Math.PI * 0.44),
    hairMat,
  );
  hairCap.position.set(0, 0.018, -0.018);
  hairCap.rotation.x = -0.42; // Tilts front hairline cleanly UP onto top of forehead
  hairCap.scale.set(1.03, 1.02, 1.0);
  faceGroup.add(hairCap);

  // Back skull full base hair volume strictly behind ears (-Z hemisphere only)
  const backHairCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.186, 24, 18, Math.PI * 1.05, Math.PI * 0.9, 0.25, Math.PI * 0.62),
    hairShadowMat,
  );
  backHairCore.position.set(0, -0.012, -0.024);
  backHairCore.scale.set(1.04, 1.12, 1.02);
  faceGroup.add(backHairCore);

  // Parted wispy bangs sweeping gracefully across upper forehead (above eyebrows)
  const bangConfigs: Array<{ pts: [number, number, number][]; maxR: number; highlight?: boolean }> = [
    // Right sweeping bang (from center-left part toward right temple)
    {
      pts: [
        [0.014, 0.184, 0.088],
        [-0.032, 0.166, 0.146],
        [-0.086, 0.128, 0.15],
        [-0.142, 0.072, 0.114],
      ],
      maxR: 0.025,
    },
    {
      pts: [
        [0.008, 0.178, 0.106],
        [-0.024, 0.152, 0.16],
        [-0.068, 0.114, 0.164],
        [-0.108, 0.082, 0.144],
      ],
      maxR: 0.019,
      highlight: true,
    },
    // Left sweeping bang (from part toward left temple)
    {
      pts: [
        [0.02, 0.183, 0.088],
        [0.072, 0.16, 0.142],
        [0.124, 0.122, 0.14],
        [0.158, 0.068, 0.098],
      ],
      maxR: 0.024,
    },
    {
      pts: [
        [0.024, 0.176, 0.108],
        [0.062, 0.146, 0.16],
        [0.102, 0.11, 0.158],
        [0.132, 0.078, 0.132],
      ],
      maxR: 0.018,
      highlight: true,
    },
    // Soft cheek-framing side locks hugging the sides of her face
    {
      pts: [
        [-0.148, 0.105, 0.055],
        [-0.178, 0.032, 0.058],
        [-0.188, -0.045, 0.052],
        [-0.176, -0.105, 0.056],
      ],
      maxR: 0.018,
      highlight: true,
    },
    {
      pts: [
        [0.148, 0.105, 0.055],
        [0.178, 0.032, 0.058],
        [0.188, -0.045, 0.052],
        [0.176, -0.105, 0.056],
      ],
      maxR: 0.018,
      highlight: true,
    },
  ];

  for (const cfg of bangConfigs) {
    const curve = new THREE.CatmullRomCurve3(cfg.pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    const geo = createTaperedTubeGeometry(
      curve,
      14,
      8,
      (t) => cfg.maxR * Math.sin(Math.pow(t, 0.62) * Math.PI * 0.92 + 0.15),
      1.15,
      0.72,
    );
    faceGroup.add(new THREE.Mesh(geo, cfg.highlight ? hairHighlightMat : hairMat));
  }

  // Shoulder-length smooth silky wavy back & side hair curtain (replaces separate rope strands!)
  const backHairGroup = new THREE.Group();
  backHairGroup.name = 'backHairGroup';
  faceGroup.add(backHairGroup);

  const curtainRows = 14;
  const curtainCols = 28;
  const curtainPositions: number[] = [];
  const curtainIndices: number[] = [];

  for (let r = 0; r <= curtainRows; r++) {
    const v = r / curtainRows; // 0 = top crown/back, 1 = shoulder hem
    const yBase = THREE.MathUtils.lerp(0.115, -0.225, v);
    // Gentle outward flare toward shoulders + soft S-wave
    const radiusBase = 0.178 + Math.sin(v * Math.PI * 0.85) * 0.022 + v * 0.018;

    for (let c = 0; c <= curtainCols; c++) {
      const u = c / curtainCols; // 0..1 from behind right ear -> back -> behind left ear
      const angle = (u - 0.5) * Math.PI * 1.24; // centered at back (-Z)
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);

      // Soft sculpted hair waves & subtly scalloped natural hair ends
      const waveFlute = Math.sin(u * Math.PI * 10) * 0.0065 * v;
      const sideLift = Math.pow(Math.abs(u - 0.5) * 2, 1.8) * 0.038 * v;
      const hemScallop = Math.sin(u * Math.PI * 7) * 0.014 * Math.pow(v, 2);

      const rad = radiusBase + waveFlute;
      const x = sinA * rad * 1.03;
      const y = yBase + sideLift + hemScallop;
      const z = -cosA * rad - 0.008 - Math.sin(v * Math.PI) * 0.012;

      curtainPositions.push(x, y, z);
    }
  }

  for (let r = 0; r < curtainRows; r++) {
    for (let c = 0; c < curtainCols; c++) {
      const a = r * (curtainCols + 1) + c;
      const b = (r + 1) * (curtainCols + 1) + c;
      const d = r * (curtainCols + 1) + (c + 1);
      const e = (r + 1) * (curtainCols + 1) + (c + 1);
      curtainIndices.push(a, b, d);
      curtainIndices.push(b, e, d);
    }
  }

  const hairCurtainGeo = new THREE.BufferGeometry();
  hairCurtainGeo.setAttribute('position', new THREE.Float32BufferAttribute(curtainPositions, 3));
  hairCurtainGeo.setIndex(curtainIndices);
  hairCurtainGeo.computeVertexNormals();

  const hairCurtainMesh = new THREE.Mesh(hairCurtainGeo, hairMat);
  backHairGroup.add(hairCurtainMesh);

  // Soft layered inner volume so hair has plush thickness from side & back views
  const hairCurtainInner = new THREE.Mesh(hairCurtainGeo, hairShadowMat);
  hairCurtainInner.scale.set(0.95, 0.98, 0.94);
  hairCurtainInner.position.set(0, 0.004, 0.006);
  backHairGroup.add(hairCurtainInner);

  // Twin high messy space buns (world height reaches ~1.35!)
  const bunGroups: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const bunGroup = new THREE.Group();
    bunGroup.name = side > 0 ? 'leftBunGroup' : 'rightBunGroup';
    bunGroup.position.set(side * 0.132, 0.174, -0.012);
    bunGroup.rotation.z = side * -0.32;
    faceGroup.add(bunGroup);

    // Tie ring at bun root
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.01, 8, 16), hairTieMat);
    tie.rotation.x = Math.PI / 2;
    bunGroup.add(tie);

    // Plump main bun cushion
    const bunCore = new THREE.Mesh(new THREE.SphereGeometry(0.064, 18, 14), hairMat);
    bunCore.position.y = 0.042;
    bunCore.scale.set(1.06, 0.88, 1.0);
    bunGroup.add(bunCore);

    // Messy coiled wrap layer
    const bunWrap = new THREE.Mesh(new THREE.TorusGeometry(0.043, 0.021, 10, 18), hairHighlightMat);
    bunWrap.position.y = 0.044;
    bunWrap.rotation.x = Math.PI / 2 + 0.22;
    bunWrap.rotation.y = side * 0.25;
    bunGroup.add(bunWrap);

    // Soft fluffy bun puffs (natural messy bun texture without spiky sticks)
    const bunPuff = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 12), hairHighlightMat);
    bunPuff.position.set(side * 0.024, 0.066, -0.008);
    bunPuff.scale.set(1.15, 0.85, 0.95);
    bunGroup.add(bunPuff);

    const bunPuff2 = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 10), hairMat);
    bunPuff2.position.set(-side * 0.022, 0.062, 0.012);
    bunPuff2.scale.set(1.0, 0.82, 1.0);
    bunGroup.add(bunPuff2);

    bunGroups.push(bunGroup);
  }

  // --- ARMS & QUILTED MINT SLEEVES ---
  function buildArm(side: -1 | 1): { armPivot: THREE.Group; forearmPivot: THREE.Group } {
    const armPivot = new THREE.Group();
    armPivot.name = side > 0 ? 'leftArmPivot' : 'rightArmPivot';
    armPivot.position.set(side * 0.132, 0.31, 0);
    // Shorter, plumper toddler arms
    armPivot.scale.set(1.04, 0.86, 1.04);
    torso.add(armPivot);

    // Shoulder puff
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.052, 14, 12), mintMat);
    shoulder.scale.set(1.04, 0.94, 0.96);
    armPivot.add(shoulder);

    // Two quilted sleeve baffles on upper arm (length 0.138)
    for (let i = 0; i < 2; i++) {
      const y = -0.034 - i * 0.058;
      const baffle = new THREE.Mesh(new THREE.CapsuleGeometry(0.044 - i * 0.002, 0.026, 8, 14), mintMat);
      baffle.position.y = y;
      baffle.scale.set(1.05, 1, 0.96);
      armPivot.add(baffle);

      const seam = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.003, 6, 16), mintSeamMat);
      seam.rotation.x = Math.PI / 2;
      seam.position.y = y - 0.029;
      armPivot.add(seam);
    }

    const forearmPivot = new THREE.Group();
    forearmPivot.name = side > 0 ? 'leftForearmPivot' : 'rightForearmPivot';
    forearmPivot.position.set(0, -0.132, 0);
    armPivot.add(forearmPivot);

    // Elbow cap
    const elbowCap = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), mintMat);
    forearmPivot.add(elbowCap);

    // Two quilted sleeve baffles on forearm + wrist cuff (length 0.118)
    for (let i = 0; i < 2; i++) {
      const y = -0.03 - i * 0.048;
      const baffle = new THREE.Mesh(new THREE.CapsuleGeometry(0.04 - i * 0.004, 0.022, 8, 14), mintMat);
      baffle.position.y = y;
      forearmPivot.add(baffle);

      const seam = new THREE.Mesh(new THREE.TorusGeometry(0.036 - i * 0.003, 0.003, 6, 16), mintSeamMat);
      seam.rotation.x = Math.PI / 2;
      seam.position.y = y - 0.023;
      forearmPivot.add(seam);
    }

    // Snug cuff ring
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.008, 8, 16), mintSeamMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.106;
    forearmPivot.add(cuff);

    // Cute stylized child hand with thumb + soft fingers
    const handGroup = new THREE.Group();
    handGroup.position.set(0, -0.125, 0.004);
    forearmPivot.add(handGroup);

    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 10), skinMat);
    palm.scale.set(0.85, 1.05, 1.0);
    handGroup.add(palm);

    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0072, 0.016, 4, 8), skinMat);
    thumb.position.set(-side * 0.012, -0.01, 0.022);
    thumb.rotation.x = 0.55;
    thumb.rotation.z = side * 0.35;
    handGroup.add(thumb);

    for (let f = 0; f < 4; f++) {
      const zOff = (f - 1.5) * 0.0105;
      const fingerLen = f === 1 || f === 2 ? 0.022 : 0.017;
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.0058, fingerLen, 4, 8), skinMat);
      finger.position.set(-side * 0.003, -0.026, zOff);
      finger.rotation.z = -side * 0.1;
      handGroup.add(finger);
    }

    return { armPivot, forearmPivot };
  }

  const leftArm = buildArm(1);
  const rightArm = buildArm(-1);

  // Cute stylized cartoon cork pop-gun held in Rose's right hand (wood grip, brass barrel, red cork!)
  const popGunGroup = new THREE.Group();
  popGunGroup.name = 'CartoonCorkPopGun';
  popGunGroup.position.set(0.0, -0.14, 0.045);
  popGunGroup.rotation.set(0.18, 0, 0);
  rightArm.forearmPivot.add(popGunGroup);

  const woodMat = new THREE.MeshStandardMaterial({ color: '#b87b4b', roughness: 0.65 });
  const barrelMat = new THREE.MeshStandardMaterial({ color: '#7a8a99', roughness: 0.35, metalness: 0.45 });
  const brassMat = new THREE.MeshStandardMaterial({ color: '#e8c468', roughness: 0.3, metalness: 0.5 });
  const corkMat = new THREE.MeshStandardMaterial({ color: '#e65c5c', roughness: 0.55 });

  const gunHandle = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.085, 0.042), woodMat);
  gunHandle.position.set(0, -0.02, -0.01);
  gunHandle.rotation.x = 0.28;
  popGunGroup.add(gunHandle);

  const gunStock = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.044, 0.11), woodMat);
  gunStock.position.set(0, 0.02, 0.025);
  popGunGroup.add(gunStock);

  const gunBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.02, 0.22, 12), barrelMat);
  gunBarrel.rotation.x = Math.PI / 2;
  gunBarrel.position.set(0, 0.03, 0.14);
  popGunGroup.add(gunBarrel);

  const barrelRing = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.005, 8, 16), brassMat);
  barrelRing.position.set(0, 0.03, 0.235);
  popGunGroup.add(barrelRing);

  const corkTip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.015, 0.038, 12), corkMat);
  corkTip.rotation.x = Math.PI / 2;
  corkTip.position.set(0, 0.03, 0.262);
  popGunGroup.add(corkTip);

  // --- LEGS, FLORAL LEGGINGS & PASTEL PINK SNEAKERS (short chubby 2.5yo toddler legs) ---
  function buildLeg(side: -1 | 1): { legPivot: THREE.Group; shinPivot: THREE.Group } {
    const legPivot = new THREE.Group();
    legPivot.name = side > 0 ? 'leftLegPivot' : 'rightLegPivot';
    legPivot.position.set(side * 0.074, 0, 0);
    bodyPivot.add(legPivot);

    // Chubby short toddler thigh (0 to -0.15)
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.15, 18), leggingMat);
    thigh.position.y = -0.075;
    legPivot.add(thigh);

    const hipCap = new THREE.Mesh(new THREE.SphereGeometry(0.056, 14, 10), leggingMat);
    legPivot.add(hipCap);

    // Shin pivot at knee (local y = -0.15 -> world y = 0.19)
    const shinPivot = new THREE.Group();
    shinPivot.name = side > 0 ? 'leftShinPivot' : 'rightShinPivot';
    shinPivot.position.set(0, -0.15, 0);
    legPivot.add(shinPivot);

    const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.048, 14, 10), leggingMat);
    shinPivot.add(kneeCap);

    // Short lower leg / calf (-0.01 to -0.135)
    const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.038, 0.13, 18), leggingMat);
    calf.position.y = -0.065;
    shinPivot.add(calf);

    // Sneaker resting cleanly at local y = -0.19 (world y = 0.34 - 0.15 - 0.19 = 0.00!)
    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0, -0.19, 0.02);
    shinPivot.add(shoeGroup);

    // White rubber sole (bottom exact at local y = 0 -> world y = 0.00)
    const sole = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.064, 8, 14), sneakerSoleMat);
    sole.rotation.x = Math.PI / 2;
    sole.scale.set(0.92, 1, 0.42);
    sole.position.set(0, 0.0202, 0.006);
    shoeGroup.add(sole);

    // Pastel pink upper with subtle polka dots
    const upperHeel = new THREE.Mesh(new THREE.CylinderGeometry(0.039, 0.044, 0.055, 16), sneakerUpperMat);
    upperHeel.position.set(0, 0.052, -0.026);
    shoeGroup.add(upperHeel);

    const upperToe = new THREE.Mesh(new THREE.SphereGeometry(0.043, 16, 12), sneakerUpperMat);
    upperToe.scale.set(0.92, 0.72, 1.38);
    upperToe.position.set(0, 0.044, 0.018);
    shoeGroup.add(upperToe);

    // Tongue + 3 white shoelace bars
    const tongue = new THREE.Mesh(new THREE.CapsuleGeometry(0.021, 0.028, 6, 10), sneakerUpperMat);
    tongue.position.set(0, 0.066, 0.015);
    tongue.rotation.x = 0.68;
    tongue.scale.set(1.15, 1, 0.55);
    shoeGroup.add(tongue);

    for (let l = 0; l < 3; l++) {
      const lace = new THREE.Mesh(new THREE.CapsuleGeometry(0.0042, 0.026, 4, 8), sneakerLaceMat);
      lace.rotation.z = Math.PI / 2;
      lace.position.set(0, 0.057 + l * 0.01, 0.043 - l * 0.012);
      shoeGroup.add(lace);
    }

    // Cute back heel pull loop tab (visible in back view of turnaround!)
    const heelTab = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.016, 4, 8), sneakerUpperMat);
    heelTab.position.set(0, 0.072, -0.066);
    heelTab.rotation.x = -0.18;
    shoeGroup.add(heelTab);

    return { legPivot, shinPivot };
  }

  const leftLeg = buildLeg(1);
  const rightLeg = buildLeg(-1);

  enableShadows(proceduralGroup);

  // Prevent hair/bangs from casting muddy self-shadow acne onto her fair face
  faceGroup.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.receiveShadow = false;
    }
  });

  // --- MAGICAL STARLIGHT GLIDER (attached to carrier tracking torso, works for procedural & GLB) ---
  const gliderCarrier = new THREE.Group();
  gliderCarrier.name = 'GliderCarrier';
  root.add(gliderCarrier);

  const { gliderMesh, charms: gliderCharms } = createStarlightGlider();
  gliderMesh.position.set(0, 0.485, 0.145);
  gliderMesh.visible = false;
  gliderMesh.scale.setScalar(0.001);
  gliderCarrier.add(gliderMesh);

  // =========================================================================
  // ANIMATION & GLB CONTROLLER STATE
  // =========================================================================
  let currentState: AnimationState = 'idle';
  let speedRatio = 1.0;
  let walkRunPhase = 0;
  let swimPhase = 0;

  let gliderTargetVisible = false;
  let gliderScale = 0.0;
  let gliderScaleVel = 0.0;

  // Blink state
  let blinkTimer = 2.4;
  let blinkAmount = 0;

  // Secondary hair bounce & pop-gun recoil state
  let prevBodyY = BASE_HIP_Y;
  let hairBounce = 0;
  let popRecoil = 0;
  let popGunScale = 1.0;

  // Custom GLB runtime state
  let usingCustomGLB = false;
  let customMixer: THREE.AnimationMixer | null = null;
  let customActions: Record<string, THREE.AnimationAction> = {};
  let activeCustomAction: THREE.AnimationAction | null = null;
  let loadSequenceId = 0;

  // Reusable math objects
  const tempPos = new THREE.Vector3();
  const tempQuat = new THREE.Quaternion();

  function syncCustomAction(): void {
    if (!usingCustomGLB || !customMixer) {
      return;
    }

    const nextAction =
      customActions[currentState] ??
      (currentState === 'run' || currentState === 'swim' ? customActions.walk : undefined) ??
      (currentState === 'fall' || currentState === 'glide' ? customActions.jump : undefined) ??
      customActions.idle ??
      Object.values(customActions)[0] ??
      null;

    if (!nextAction) {
      return;
    }

    if (nextAction !== activeCustomAction) {
      if (activeCustomAction) {
        activeCustomAction.fadeOut(0.2);
      }
      nextAction.reset();
      nextAction.fadeIn(0.2);
      nextAction.play();
      activeCustomAction = nextAction;
    }

    if (currentState === 'walk' || currentState === 'run') {
      nextAction.timeScale = THREE.MathUtils.clamp(speedRatio, 0.4, 1.8);
    } else {
      nextAction.timeScale = 1.0;
    }
  }

  function clearCustomGLB(): void {
    if (customMixer) {
      customMixer.stopAllAction();
      customMixer = null;
    }
    customActions = {};
    activeCustomAction = null;
    while (customGLBWrapper.children.length > 0) {
      const child = customGLBWrapper.children[0];
      customGLBWrapper.remove(child);
    }
  }

  function updateProceduralRig(dt: number, elapsedTime: number): void {
    // Advance gait phase smoothly — quicker, bouncier little toddler steps!
    if (currentState === 'walk') {
      walkRunPhase += dt * 9.4 * THREE.MathUtils.clamp(speedRatio, 0.45, 1.5);
    } else if (currentState === 'run') {
      walkRunPhase += dt * 14.5 * THREE.MathUtils.clamp(speedRatio, 0.65, 1.7);
    } else if (currentState === 'swim') {
      swimPhase += dt * (4.2 + THREE.MathUtils.clamp(speedRatio, 0, 1.2) * 5.8);
    }

    // Periodic natural blinking
    blinkTimer -= dt;
    if (blinkTimer <= 0) {
      // Blink duration ~0.18s
      const blinkProgress = -blinkTimer / 0.18;
      if (blinkProgress >= 1) {
        blinkAmount = 0;
        blinkTimer = 2.8 + ((Math.sin(elapsedTime * 7.13) * 0.5 + 0.5) * 2.4);
      } else {
        blinkAmount = Math.sin(blinkProgress * Math.PI);
      }
    } else {
      blinkAmount = 0;
    }

    const lidAngle = THREE.MathUtils.lerp(-0.82, 0.88, blinkAmount);
    for (const lid of eyelids) {
      lid.rotation.x = lidAngle;
    }

    // Default target pose values (idle base)
    let targetBodyY = BASE_HIP_Y;
    let targetBodyRotZ = 0;
    let targetTorsoY = 0;
    let targetTorsoRotX = 0;
    let targetTorsoRotY = 0;
    let targetTorsoScaleXZ = 1;

    let targetHeadRotX = 0;
    let targetHeadRotY = 0;
    let targetHeadRotZ = 0;
    let browLift = 0;

    let targetLeftArmX = 0.04;
    let targetLeftArmZ = 0.28;
    let targetLeftForearmX = -0.18;
    let targetLeftForearmZ = 0;

    let targetRightArmX = 0.04;
    let targetRightArmZ = -0.28;
    let targetRightForearmX = -0.18;
    let targetRightForearmZ = 0;

    let targetLeftLegX = 0;
    let targetLeftLegZ = 0;
    let targetLeftShinX = 0;

    let targetRightLegX = 0;
    let targetRightLegZ = 0;
    let targetRightShinX = 0;

    let blendRate = 12;

    switch (currentState) {
      case 'idle': {
        const breath = Math.sin(elapsedTime * 2.2);
        targetTorsoY = breath * 0.005;
        targetTorsoScaleXZ = 1 + breath * 0.012;
        targetHeadRotZ = Math.sin(elapsedTime * 1.1) * 0.045;
        targetHeadRotY = Math.sin(elapsedTime * 0.72) * 0.065;
        targetHeadRotX = Math.sin(elapsedTime * 1.45) * 0.02;
        targetLeftArmZ = 0.28 + breath * 0.022;
        targetRightArmZ = -0.28 - breath * 0.022;
        targetLeftArmX = 0.03 + Math.sin(elapsedTime * 1.4) * 0.025;
        targetRightArmX = 0.03 - Math.sin(elapsedTime * 1.4) * 0.025;
        blendRate = 9;
        break;
      }

      case 'walk': {
        const s = Math.sin(walkRunPhase);
        const c = Math.cos(walkRunPhase);
        const amp = THREE.MathUtils.clamp(speedRatio, 0.45, 1.25);

        targetTorsoRotX = 0.07 * amp;
        // Cute toddler waddle-walk: arms slightly out for balance & bouncy side sway
        targetBodyY = BASE_HIP_Y + Math.abs(s) * 0.026 * amp;
        targetBodyRotZ = s * 0.09 * amp;
        targetTorsoRotY = -s * 0.1 * amp;

        targetHeadRotX = -0.02;
        targetHeadRotZ = -s * 0.05;

        // Forward thigh swing is negative rotX; knees bend positive rotX on passing swing
        targetLeftLegX = -s * 0.52 * amp;
        targetRightLegX = s * 0.52 * amp;
        targetLeftShinX = Math.max(0, c) * 0.55 * amp + 0.08;
        targetRightShinX = Math.max(0, -c) * 0.55 * amp + 0.08;

        // Opposite arm swing held slightly out like a 2.5-year-old
        targetLeftArmX = s * 0.48 * amp;
        targetRightArmX = -s * 0.48 * amp;
        targetLeftArmZ = 0.42;
        targetRightArmZ = -0.42;
        targetLeftForearmX = -0.34 - Math.max(0, -s) * 0.24 * amp;
        targetRightForearmX = -0.34 - Math.max(0, s) * 0.24 * amp;
        blendRate = 15;
        break;
      }

      case 'run': {
        const s = Math.sin(walkRunPhase);
        const c = Math.cos(walkRunPhase);
        const amp = THREE.MathUtils.clamp(speedRatio, 0.75, 1.35);

        // Joyful 2.5yo toddler run chasing birdies: bouncy waddle + arms out!
        targetBodyY = BASE_HIP_Y + Math.abs(s) * 0.042 * amp;
        targetBodyRotZ = s * 0.115;
        targetTorsoRotX = 0.18;
        targetTorsoRotY = -s * 0.16;

        targetHeadRotX = -0.1;
        targetHeadRotZ = -s * 0.06;

        targetLeftLegX = -s * 0.78 * amp;
        targetRightLegX = s * 0.78 * amp;
        targetLeftShinX = Math.max(0, c * 0.8 + 0.22) * 0.92;
        targetRightShinX = Math.max(0, -c * 0.8 + 0.22) * 0.92;

        targetLeftArmX = s * 0.72 * amp;
        targetRightArmX = -s * 0.72 * amp;
        targetLeftArmZ = 0.54;
        targetRightArmZ = -0.54;
        targetLeftForearmX = -0.88;
        targetRightForearmX = -0.88;
        blendRate = 18;
        break;
      }

      case 'jump': {
        targetBodyY = BASE_HIP_Y + 0.03;
        targetTorsoRotX = -0.05;
        targetHeadRotX = -0.1;
        browLift = 0.008;

        targetLeftArmX = -2.15;
        targetRightArmX = -2.15;
        targetLeftArmZ = 0.36;
        targetRightArmZ = -0.36;
        targetLeftForearmX = -0.35;
        targetRightForearmX = -0.35;

        targetLeftLegX = -0.58;
        targetRightLegX = -0.32;
        targetLeftShinX = 0.95;
        targetRightShinX = 0.65;
        blendRate = 16;
        break;
      }

      case 'fall': {
        const flutter = Math.sin(elapsedTime * 9.5);
        const kick = Math.sin(elapsedTime * 7.2);

        targetBodyY = BASE_HIP_Y;
        targetTorsoRotX = 0.08;
        targetHeadRotX = 0.08;
        browLift = 0.006;

        targetLeftArmX = -0.35;
        targetRightArmX = -0.35;
        targetLeftArmZ = 1.28 + flutter * 0.15;
        targetRightArmZ = -1.28 - flutter * 0.15;
        targetLeftForearmX = -0.32;
        targetRightForearmX = -0.32;

        targetLeftLegX = -0.24 + kick * 0.14;
        targetRightLegX = -0.24 - kick * 0.14;
        targetLeftLegZ = 0.08;
        targetRightLegZ = -0.08;
        targetLeftShinX = 0.45 - kick * 0.15;
        targetRightShinX = 0.45 + kick * 0.15;
        blendRate = 13;
        break;
      }

      case 'glide': {
        const floatSway = Math.sin(elapsedTime * 2.4);
        const legTrail = Math.sin(elapsedTime * 3.8);

        targetBodyY = BASE_HIP_Y + floatSway * 0.022;
        targetBodyRotZ = floatSway * 0.04;
        targetTorsoRotX = 0.14;
        targetHeadRotX = -0.08;
        targetHeadRotZ = -floatSway * 0.03;

        // Both arms raised forward & up cleanly to grip the starlight glider crossbar
        targetLeftArmX = -2.28;
        targetRightArmX = -2.28;
        targetLeftArmZ = -0.14;
        targetRightArmZ = 0.14;
        targetLeftForearmX = -0.24;
        targetRightForearmX = -0.24;

        // Legs gently trailing backward
        targetLeftLegX = 0.34 + legTrail * 0.08;
        targetRightLegX = 0.28 - legTrail * 0.08;
        targetLeftLegZ = 0.04;
        targetRightLegZ = -0.04;
        targetLeftShinX = 0.36;
        targetRightShinX = 0.42;
        blendRate = 11;
        break;
      }

      case 'wave': {
        const waveCycle = Math.sin(elapsedTime * 9.0);
        const happyBob = Math.abs(Math.sin(elapsedTime * 4.5));

        targetBodyY = BASE_HIP_Y + happyBob * 0.012;
        targetTorsoRotX = -0.03;
        targetTorsoRotY = -0.08;
        targetHeadRotZ = -0.14 + Math.sin(elapsedTime * 4.5) * 0.035;
        targetHeadRotY = 0.12;
        targetHeadRotX = -0.04;
        browLift = 0.009;

        // Cheerful right-hand wave!
        targetRightArmX = -0.35;
        targetRightArmZ = -2.28;
        targetRightForearmX = -0.32;
        targetRightForearmZ = -0.22 + waveCycle * 0.42;

        // Left arm relaxed cheerfully
        targetLeftArmX = 0.08;
        targetLeftArmZ = 0.34;
        targetLeftForearmX = -0.22;
        blendRate = 14;
        break;
      }

      case 'swim': {
        // Cute 2.5-year-old toddler doggy-paddle & alternating flutter kick!
        const amp = 0.55 + THREE.MathUtils.clamp(speedRatio, 0, 1.2) * 0.45;
        const pL = Math.sin(swimPhase);
        const pR = Math.sin(swimPhase + Math.PI);
        const cL = Math.cos(swimPhase);
        const cR = Math.cos(swimPhase + Math.PI);
        const kickL = Math.sin(swimPhase * 1.65);
        const kickR = -kickL;

        targetBodyY = BASE_HIP_Y + 0.04 + Math.sin(swimPhase * 2) * 0.015;
        targetBodyRotZ = pL * 0.07 * amp;
        targetTorsoRotX = 1.02;
        targetTorsoRotY = pL * 0.14 * amp;

        // Head lifted cheerfully above the water looking ahead
        targetHeadRotX = -0.82 + Math.sin(swimPhase * 2) * 0.035;
        targetHeadRotY = -pL * 0.08 * amp;
        targetHeadRotZ = -pL * 0.05 * amp;
        browLift = 0.005;

        // Happy doggy-paddle arms reaching & scooping out in front
        targetLeftArmX = -1.78 + pL * 0.42 * amp;
        targetRightArmX = -1.78 + pR * 0.42 * amp;
        targetLeftArmZ = 0.34 + Math.max(0, cL) * 0.16 * amp;
        targetRightArmZ = -0.34 - Math.max(0, cR) * 0.16 * amp;
        targetLeftForearmX = -0.58 - Math.max(0, -cL) * 0.45 * amp;
        targetRightForearmX = -0.58 - Math.max(0, -cR) * 0.45 * amp;

        // Alternating flutter kick legs trailing behind
        targetLeftLegX = 1.08 + kickL * 0.28 * amp;
        targetRightLegX = 1.08 + kickR * 0.28 * amp;
        targetLeftLegZ = 0.08;
        targetRightLegZ = -0.08;
        targetLeftShinX = 0.28 + Math.max(0, -kickL) * 0.36 * amp;
        targetRightShinX = 0.28 + Math.max(0, -kickR) * 0.36 * amp;
        blendRate = 11;
        break;
      }
    }

    if (popRecoil > 0) {
      popRecoil = Math.max(0, popRecoil - dt * 5.2);
      // Raise right arm forward to aim & kick back on cork POP!
      targetRightArmX = -1.48 - popRecoil * 0.35;
      targetRightArmZ = -0.14;
      targetRightForearmX = -0.12 - popRecoil * 0.25;
      corkTip.scale.setScalar(1 - popRecoil * 0.72);
    } else {
      corkTip.scale.setScalar(1);
    }

    // Smoothly tuck/hide the pop-gun while swimming so both hands doggy-paddle cleanly
    const targetPopGunScale = currentState === 'swim' && popRecoil <= 0 ? 0.001 : 1.0;
    popGunScale = damp(popGunScale, targetPopGunScale, 12, dt);
    popGunGroup.scale.setScalar(popGunScale);
    popGunGroup.visible = popGunScale > 0.02;

    // Smoothly damp all hierarchical joints
    bodyPivot.position.y = damp(bodyPivot.position.y, targetBodyY, blendRate, dt);
    bodyPivot.rotation.z = damp(bodyPivot.rotation.z, targetBodyRotZ, blendRate, dt);

    torso.position.y = damp(torso.position.y, targetTorsoY, blendRate, dt);
    torso.rotation.x = damp(torso.rotation.x, targetTorsoRotX, blendRate, dt);
    torso.rotation.y = damp(torso.rotation.y, targetTorsoRotY, blendRate, dt);
    const curXZ = damp(torso.scale.x / 1.07, targetTorsoScaleXZ, blendRate, dt);
    torso.scale.set(curXZ * 1.07, 0.86, curXZ * 1.1);

    headGroup.rotation.x = damp(headGroup.rotation.x, targetHeadRotX, blendRate, dt);
    headGroup.rotation.y = damp(headGroup.rotation.y, targetHeadRotY, blendRate, dt);
    headGroup.rotation.z = damp(headGroup.rotation.z, targetHeadRotZ, blendRate, dt);

    for (const brow of eyebrows) {
      brow.position.y = damp(brow.position.y, browLift, 14, dt);
    }

    leftArm.armPivot.rotation.x = damp(leftArm.armPivot.rotation.x, targetLeftArmX, blendRate, dt);
    leftArm.armPivot.rotation.z = damp(leftArm.armPivot.rotation.z, targetLeftArmZ, blendRate, dt);
    leftArm.forearmPivot.rotation.x = damp(leftArm.forearmPivot.rotation.x, targetLeftForearmX, blendRate, dt);
    leftArm.forearmPivot.rotation.z = damp(leftArm.forearmPivot.rotation.z, targetLeftForearmZ, blendRate, dt);

    rightArm.armPivot.rotation.x = damp(rightArm.armPivot.rotation.x, targetRightArmX, blendRate, dt);
    rightArm.armPivot.rotation.z = damp(rightArm.armPivot.rotation.z, targetRightArmZ, blendRate, dt);
    rightArm.forearmPivot.rotation.x = damp(rightArm.forearmPivot.rotation.x, targetRightForearmX, blendRate, dt);
    rightArm.forearmPivot.rotation.z = damp(rightArm.forearmPivot.rotation.z, targetRightForearmZ, blendRate, dt);

    leftLeg.legPivot.rotation.x = damp(leftLeg.legPivot.rotation.x, targetLeftLegX, blendRate, dt);
    leftLeg.legPivot.rotation.z = damp(leftLeg.legPivot.rotation.z, targetLeftLegZ, blendRate, dt);
    leftLeg.shinPivot.rotation.x = damp(leftLeg.shinPivot.rotation.x, targetLeftShinX, blendRate, dt);

    rightLeg.legPivot.rotation.x = damp(rightLeg.legPivot.rotation.x, targetRightLegX, blendRate, dt);
    rightLeg.legPivot.rotation.z = damp(rightLeg.legPivot.rotation.z, targetRightLegZ, blendRate, dt);
    rightLeg.shinPivot.rotation.x = damp(rightLeg.shinPivot.rotation.x, targetRightShinX, blendRate, dt);

    // Secondary hair & space bun bounce
    const bodyVelY = (bodyPivot.position.y - prevBodyY) / Math.max(dt, 1e-4);
    prevBodyY = bodyPivot.position.y;
    const bounceTarget = THREE.MathUtils.clamp(
      -bodyVelY * 0.16 +
        (currentState === 'fall' ? 0.14 : currentState === 'glide' ? 0.08 : 0),
      -0.16,
      0.18,
    );
    hairBounce = damp(hairBounce, bounceTarget, 10, dt);

    backHairGroup.rotation.x = hairBounce * 0.75 + Math.sin(elapsedTime * 3.1) * 0.02;
    bunGroups.forEach((bun, idx) => {
      const side = idx === 0 ? -1 : 1;
      bun.position.y = 0.174 + hairBounce * 0.045;
      bun.rotation.z = side * -0.32 - hairBounce * side * 0.25;
    });
  }

  function updateGlider(dt: number, elapsedTime: number): void {
    // Sync gliderCarrier to torso transform when procedural, or clean center when custom GLB
    if (!usingCustomGLB) {
      tempPos.copy(torso.position).applyQuaternion(bodyPivot.quaternion).add(bodyPivot.position);
      tempQuat.copy(bodyPivot.quaternion).multiply(torso.quaternion);
      gliderCarrier.position.copy(tempPos);
      gliderCarrier.quaternion.copy(tempQuat);
    } else {
      gliderCarrier.position.set(0, BASE_HIP_Y, 0);
      gliderCarrier.quaternion.identity();
    }

    // Spring pop-in / shrink-out animation
    const targetScale = gliderTargetVisible ? 1.0 : 0.0;
    if (gliderTargetVisible && !gliderMesh.visible) {
      gliderMesh.visible = true;
      gliderScale = 0.05;
      gliderScaleVel = 5.5;
    }

    const stiffness = gliderTargetVisible ? 160 : 120;
    const damping = gliderTargetVisible ? 13 : 18;
    const accel = (targetScale - gliderScale) * stiffness - gliderScaleVel * damping;
    gliderScaleVel += accel * dt;
    gliderScale = Math.max(0, gliderScale + gliderScaleVel * dt);

    if (!gliderTargetVisible && gliderScale <= 0.015 && Math.abs(gliderScaleVel) < 0.2) {
      gliderScale = 0;
      gliderScaleVel = 0;
      gliderMesh.visible = false;
    }

    if (gliderMesh.visible) {
      gliderMesh.scale.setScalar(Math.max(0.001, gliderScale));
      gliderMesh.rotation.z = Math.sin(elapsedTime * 2.2) * 0.035;
      gliderMesh.rotation.x = Math.cos(elapsedTime * 1.8) * 0.02;
      gliderCharms.forEach((charm, idx) => {
        charm.rotation.z = Math.sin(elapsedTime * 3.6 + idx * 1.4) * 0.16;
        charm.rotation.x = Math.cos(elapsedTime * 2.9 + idx) * 0.1;
      });
    }
  }

  return {
    root,
    gliderMesh,

    setAnimation(state: AnimationState, nextSpeedRatio = 1.0): void {
      const changed = currentState !== state;
      currentState = state;
      speedRatio = nextSpeedRatio;
      if (changed || usingCustomGLB) {
        syncCustomAction();
      }
    },

    setGliderVisible(visible: boolean): void {
      gliderTargetVisible = visible;
    },

    triggerPopRecoil(): void {
      popRecoil = 1.0;
    },

    update(dt: number, elapsedTime: number): void {
      const clampedDt = Math.min(Math.max(dt, 0), 0.05);
      if (usingCustomGLB) {
        if (customMixer) {
          customMixer.update(clampedDt);
        }
      } else {
        updateProceduralRig(clampedDt, elapsedTime);
      }
      updateGlider(clampedDt, elapsedTime);
    },

    async loadCustomGLB(source: string | File): Promise<void> {
      const requestId = ++loadSequenceId;
      const loaded = await loadNormalizedGLB(source);

      // Ignore stale load if reset or superseded while awaiting
      if (requestId !== loadSequenceId) {
        if (loaded.mixer) {
          loaded.mixer.stopAllAction();
        }
        return;
      }

      clearCustomGLB();
      customGLBWrapper.add(loaded.group);
      customMixer = loaded.mixer;
      customActions = loaded.actions;
      usingCustomGLB = true;

      proceduralGroup.visible = false;
      customGLBWrapper.visible = true;
      syncCustomAction();
    },

    resetToProcedural(): void {
      loadSequenceId++;
      clearCustomGLB();
      usingCustomGLB = false;
      customGLBWrapper.visible = false;
      proceduralGroup.visible = true;
    },

    isUsingCustomGLB(): boolean {
      return usingCustomGLB;
    },
  };
}
