import * as THREE from 'three';
import type { BiomeId, TerrainSystem } from '../types';

export interface WorldLandmark {
  name: string;
  position: THREE.Vector3;
  biome: BiomeId;
}

export interface BiomePopulationSystem {
  update(dt: number, time: number, timeOfDay: number): void;
  landmarks: WorldLandmark[];
}

interface PuffParticle {
  mesh: THREE.Mesh;
  phase: number;
}

interface FloatingRune {
  group: THREE.Group;
  baseY: number;
  phase: number;
  ringMesh: THREE.Mesh;
}

interface ExclusionZone {
  x: number;
  z: number;
  radius: number;
}

interface PuffSpec {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  shadeBottom?: THREE.Color;
  shadeTop?: THREE.Color;
}

function createSeededRandom(initialSeed: number): () => number {
  let seed = initialSeed >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function rampCenterX(z: number): number {
  return 2.4 * Math.sin((z + 52) * 0.085);
}

function isNearRampOrSpawn(x: number, z: number, extraMargin = 0): boolean {
  if (Math.hypot(x, z) < 9.5 + extraMargin) {
    return true;
  }
  if (z >= -54 && z <= -12) {
    const dx = Math.abs(x - rampCenterX(z));
    if (dx < 5.8 + extraMargin) {
      return true;
    }
  }
  return false;
}

function isInsideExclusions(
  x: number,
  z: number,
  exclusions: ExclusionZone[],
  extraRadius = 0
): boolean {
  for (let i = 0; i < exclusions.length; i++) {
    const ex = exclusions[i];
    const r = ex.radius + extraRadius;
    const dx = x - ex.x;
    const dz = z - ex.z;
    if (dx * dx + dz * dz < r * r) {
      return true;
    }
  }
  return false;
}

function applyWindSwayShader(
  material: THREE.MeshStandardMaterial,
  timeUniform: { value: number },
  strength: number,
  speed: number,
  minHeight = 0.05
): void {
  material.customProgramCacheKey = () =>
    `wind_${strength.toFixed(3)}_${speed.toFixed(2)}_${minHeight.toFixed(3)}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 instWorld = vec3(0.0);
        #ifdef USE_INSTANCING
          instWorld = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #endif
        float bendFactor = max(0.0, transformed.y - ${minHeight.toFixed(3)});
        float phase = instWorld.x * 0.25 + instWorld.z * 0.21 + uWindTime * ${speed.toFixed(2)};
        transformed.x += sin(phase) * ${strength.toFixed(3)} * bendFactor;
        transformed.z += cos(phase * 0.85) * ${(strength * 0.65).toFixed(3)} * bendFactor;`
      );
  };
}

/**
 * Merges multiple BufferGeometries into a single non-indexed BufferGeometry
 * with position, normal, uv, and optional per-part vertex color.
 */
function mergeBufferGeometries(
  parts: Array<{ geom: THREE.BufferGeometry; color?: THREE.Color }>
): THREE.BufferGeometry {
  const prepared: Array<{
    pos: Float32Array;
    norm: Float32Array;
    uv: Float32Array;
    col: Float32Array | null;
    vertCount: number;
  }> = [];

  let totalVerts = 0;
  let hasAnyColor = false;

  for (const part of parts) {
    const g = part.geom.index ? part.geom.toNonIndexed() : part.geom;
    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    const posAttr = g.getAttribute('position') as THREE.BufferAttribute;
    const normAttr = g.getAttribute('normal') as THREE.BufferAttribute;
    const uvAttr = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const colAttr = g.getAttribute('color') as THREE.BufferAttribute | undefined;

    const vCount = posAttr.count;
    totalVerts += vCount;
    if (colAttr || part.color) {
      hasAnyColor = true;
    }

    const pos = new Float32Array(vCount * 3);
    const norm = new Float32Array(vCount * 3);
    const uv = new Float32Array(vCount * 2);

    for (let i = 0; i < vCount; i++) {
      pos[i * 3] = posAttr.getX(i);
      pos[i * 3 + 1] = posAttr.getY(i);
      pos[i * 3 + 2] = posAttr.getZ(i);
      norm[i * 3] = normAttr.getX(i);
      norm[i * 3 + 1] = normAttr.getY(i);
      norm[i * 3 + 2] = normAttr.getZ(i);
      if (uvAttr) {
        uv[i * 2] = uvAttr.getX(i);
        uv[i * 2 + 1] = uvAttr.getY(i);
      }
    }

    let col: Float32Array | null = null;
    if (colAttr) {
      col = new Float32Array(vCount * 3);
      for (let i = 0; i < vCount; i++) {
        col[i * 3] = colAttr.getX(i);
        col[i * 3 + 1] = colAttr.getY(i);
        col[i * 3 + 2] = colAttr.getZ(i);
      }
    } else if (part.color) {
      col = new Float32Array(vCount * 3);
      for (let i = 0; i < vCount; i++) {
        col[i * 3] = part.color.r;
        col[i * 3 + 1] = part.color.g;
        col[i * 3 + 2] = part.color.b;
      }
    }

    prepared.push({ pos, norm, uv, col, vertCount: vCount });
    if (g !== part.geom) {
      g.dispose();
    }
  }

  const outPos = new Float32Array(totalVerts * 3);
  const outNorm = new Float32Array(totalVerts * 3);
  const outUv = new Float32Array(totalVerts * 2);
  const outCol = hasAnyColor ? new Float32Array(totalVerts * 3) : null;

  let offset = 0;
  for (const item of prepared) {
    outPos.set(item.pos, offset * 3);
    outNorm.set(item.norm, offset * 3);
    outUv.set(item.uv, offset * 2);
    if (outCol) {
      if (item.col) {
        outCol.set(item.col, offset * 3);
      } else {
        for (let i = 0; i < item.vertCount; i++) {
          const idx = (offset + i) * 3;
          outCol[idx] = 1;
          outCol[idx + 1] = 1;
          outCol[idx + 2] = 1;
        }
      }
    }
    offset += item.vertCount;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  if (outCol) {
    merged.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
  }
  return merged;
}

/**
 * Builds a single smooth organic multi-sphere canopy geometry with baked vertical gradient shading.
 */
function buildOrganicCanopyCluster(
  puffs: PuffSpec[],
  wSegs = 14,
  hSegs = 10
): THREE.BufferGeometry {
  const defaultBottom = new THREE.Color('#8ba393');
  const defaultTop = new THREE.Color('#ffffff');
  const tmpColor = new THREE.Color();
  const parts: Array<{ geom: THREE.BufferGeometry }> = [];

  for (const puff of puffs) {
    const sphere = new THREE.SphereGeometry(1, wSegs, hSegs);
    const posAttr = sphere.getAttribute('position') as THREE.BufferAttribute;
    const cols = new Float32Array(posAttr.count * 3);
    const bottomCol = puff.shadeBottom ?? defaultBottom;
    const topCol = puff.shadeTop ?? defaultTop;

    for (let i = 0; i < posAttr.count; i++) {
      const lx = posAttr.getX(i);
      const ly = posAttr.getY(i);
      const lz = posAttr.getZ(i);

      // Gentle organic lumpiness so spherical puffs feel soft & leafy rather than rigid balls
      const lump =
        1.0 +
        0.075 * Math.sin(lx * 3.4 + lz * 2.5) +
        0.055 * Math.cos(ly * 3.7 - lx * 2.3);

      posAttr.setXYZ(
        i,
        lx * puff.rx * lump + puff.x,
        ly * puff.ry * lump + puff.y,
        lz * puff.rz * lump + puff.z
      );

      const gradT = THREE.MathUtils.smoothstep(ly, -0.82, 0.72);
      tmpColor.copy(bottomCol).lerp(topCol, gradT);
      cols[i * 3] = tmpColor.r;
      cols[i * 3 + 1] = tmpColor.g;
      cols[i * 3 + 2] = tmpColor.b;
    }

    sphere.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    sphere.computeVertexNormals();
    parts.push({ geom: sphere });
  }

  const merged = mergeBufferGeometries(parts);
  for (const p of parts) {
    p.geom.dispose();
  }
  return merged;
}

/**
 * Generates a subtle 128x128 tileable procedural bark CanvasTexture for smooth organic tree trunks.
 */
function createProceduralBarkTexture(
  baseHex: string,
  streakHex: string,
  horizontalStriations = false
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new THREE.CanvasTexture(canvas);
  }

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  const rand = createSeededRandom(horizontalStriations ? 44129 : 88213);
  ctx.fillStyle = streakHex;

  if (horizontalStriations) {
    for (let i = 0; i < 65; i++) {
      const y = rand() * size;
      const x = rand() * size;
      const w = 10 + rand() * 34;
      const h = 1.2 + rand() * 2.4;
      ctx.globalAlpha = 0.16 + rand() * 0.28;
      ctx.fillRect(x, y, w, h);
      if (x + w > size) {
        ctx.fillRect(x - size, y, w, h);
      }
    }
  } else {
    for (let i = 0; i < 90; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const w = 1.5 + rand() * 3.5;
      const h = 14 + rand() * 38;
      ctx.globalAlpha = 0.12 + rand() * 0.22;
      ctx.fillRect(x, y, w, h);
      if (y + h > size) {
        ctx.fillRect(x, y - size, w, h);
      }
    }
  }

  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3);
  return tex;
}

/**
 * Helper to create a smooth rounded-rectangle 2D shape centered at (0, 0).
 */
function createRoundedRectShape(width: number, height: number, radius: number): THREE.Shape {
  const r = Math.min(radius, width * 0.45, height * 0.45);
  const hw = width * 0.5;
  const hh = height * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return shape;
}

function createGrassTuftGeometry(): THREE.BufferGeometry {
  // 3 smoothly curved 2-segment tapered grass blades merged into one lightweight geometry
  const positions: number[] = [];
  const normals: number[] = [];
  const bladeCount = 3;

  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI * 2 + 0.25;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const nx = -sin;
    const nz = cos;

    const w0 = 0.075;
    const w1 = 0.044;
    const h = 0.43 + (b % 2) * 0.09;
    const leanMid = 0.045;
    const leanTip = 0.14;

    const x0L = -cos * w0;
    const z0L = -sin * w0;
    const x0R = cos * w0;
    const z0R = sin * w0;

    const x1L = -cos * w1 + nx * leanMid;
    const z1L = -sin * w1 + nz * leanMid;
    const x1R = cos * w1 + nx * leanMid;
    const z1R = sin * w1 + nz * leanMid;

    const xt = nx * leanTip;
    const zt = nz * leanTip;

    // Lower quad (2 triangles)
    positions.push(
      x0L, 0, z0L,
      x0R, 0, z0R,
      x1R, h * 0.52, z1R,
      x0L, 0, z0L,
      x1R, h * 0.52, z1R,
      x1L, h * 0.52, z1L
    );
    // Upper tip triangle
    positions.push(
      x1L, h * 0.52, z1L,
      x1R, h * 0.52, z1R,
      xt, h, zt
    );

    const bladeNx = nx * 0.35;
    const bladeNy = 0.94;
    const bladeNz = nz * 0.35;
    for (let k = 0; k < 9; k++) {
      normals.push(bladeNx, bladeNy, bladeNz);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geom;
}

function buildMeadowCottage(
  scene: THREE.Scene,
  terrain: TerrainSystem,
  exclusions: ExclusionZone[]
): {
  windowMaterial: THREE.MeshStandardMaterial;
  smokePuffs: PuffParticle[];
  chimneyTop: THREE.Vector3;
  position: THREE.Vector3;
} {
  const cx = 12;
  const cz = -4;
  const cy = terrain.getHeightAt(cx, cz);
  exclusions.push({ x: cx, z: cz, radius: 5.5 });
  terrain.addCollider({ x: cx, z: cz, radius: 3.4, height: 5.5 });

  const cottage = new THREE.Group();
  cottage.position.set(cx, cy, cz);
  cottage.rotation.y = -Math.PI * 0.62; // face toward spawn clearing

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#9c958d', roughness: 0.88 });
  const plasterMat = new THREE.MeshStandardMaterial({ color: '#fff5e6', roughness: 0.82 });
  const timberMat = new THREE.MeshStandardMaterial({ color: '#7a5236', roughness: 0.82 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#e68c8a', roughness: 0.65 });
  const roofTrimMat = new THREE.MeshStandardMaterial({ color: '#b86870', roughness: 0.72 });
  const doorMat = new THREE.MeshStandardMaterial({ color: '#69b0a6', roughness: 0.68 });
  const brassMat = new THREE.MeshStandardMaterial({ color: '#f2c864', roughness: 0.3, metalness: 0.65 });
  const windowMaterial = new THREE.MeshStandardMaterial({
    color: '#ffe599',
    emissive: '#ffaa33',
    emissiveIntensity: 0.15,
    roughness: 0.25,
  });

  // Smooth softly beveled stone foundation plinth embedded into terrain slope
  const plinthShape = createRoundedRectShape(5.6, 4.6, 0.35);
  const plinthGeom = new THREE.ExtrudeGeometry(plinthShape, {
    depth: 1.15,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.14,
    bevelSegments: 3,
    curveSegments: 8,
  });
  plinthGeom.rotateX(-Math.PI / 2);
  plinthGeom.translate(0, -0.75, 0);
  const plinth = new THREE.Mesh(plinthGeom, stoneMat);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  cottage.add(plinth);

  // Softly beveled warm cream cottage walls
  const wallShape = createRoundedRectShape(4.96, 3.96, 0.26);
  const wallGeom = new THREE.ExtrudeGeometry(wallShape, {
    depth: 2.86,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.12,
    bevelSegments: 4,
    curveSegments: 8,
  });
  wallGeom.rotateX(-Math.PI / 2);
  wallGeom.translate(0, 0.48, 0);
  const body = new THREE.Mesh(wallGeom, plasterMat);
  body.castShadow = true;
  body.receiveShadow = true;
  cottage.add(body);

  // Smooth rounded corner timber posts
  const postGeom = new THREE.CylinderGeometry(0.13, 0.15, 3.04, 12);
  const corners: Array<[number, number]> = [
    [-2.52, -2.02],
    [2.52, -2.02],
    [-2.52, 2.02],
    [2.52, 2.02],
  ];
  for (const [px, pz] of corners) {
    const post = new THREE.Mesh(postGeom, timberMat);
    post.position.set(px, 1.96, pz);
    post.castShadow = true;
    cottage.add(post);
  }

  // Smooth bell-cast curved storybook roof
  const roofShape = new THREE.Shape();
  roofShape.moveTo(0, 5.15);
  roofShape.quadraticCurveTo(1.5, 4.18, 2.95, 3.22);
  roofShape.lineTo(2.85, 2.96);
  roofShape.quadraticCurveTo(1.35, 3.88, 0, 4.82);
  roofShape.quadraticCurveTo(-1.35, 3.88, -2.85, 2.96);
  roofShape.lineTo(-2.95, 3.22);
  roofShape.quadraticCurveTo(-1.5, 4.18, 0, 5.15);

  const roofLen = 5.9;
  const roofGeom = new THREE.ExtrudeGeometry(roofShape, {
    depth: roofLen,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.09,
    bevelSegments: 4,
    curveSegments: 14,
  });
  roofGeom.translate(0, 0, -roofLen * 0.5);
  roofGeom.rotateY(Math.PI / 2);
  const roofMesh = new THREE.Mesh(roofGeom, roofMat);
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;
  cottage.add(roofMesh);

  // Smooth cylindrical ridge beam capping the roof crest
  const ridgeBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 6.26, 14), roofTrimMat);
  ridgeBeam.rotation.z = Math.PI / 2;
  ridgeBeam.position.set(0, 5.14, 0);
  ridgeBeam.castShadow = true;
  cottage.add(ridgeBeam);

  // Smoothly beveled gable infill wall matching curved roof underside
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-2.12, 0);
  gableShape.lineTo(2.12, 0);
  gableShape.quadraticCurveTo(1.05, 0.72, 0, 1.54);
  gableShape.quadraticCurveTo(-1.05, 0.72, -2.12, 0);
  const gableLen = 5.08;
  const gableGeom = new THREE.ExtrudeGeometry(gableShape, {
    depth: gableLen,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 3,
    curveSegments: 10,
  });
  gableGeom.translate(0, 3.4, -gableLen * 0.5);
  gableGeom.rotateY(Math.PI / 2);
  const gableMesh = new THREE.Mesh(gableGeom, plasterMat);
  gableMesh.castShadow = true;
  cottage.add(gableMesh);

  // Cozy arched storybook front door + brass knob + rounded porch awning & step
  const doorShape = new THREE.Shape();
  doorShape.moveTo(-0.5, 0);
  doorShape.lineTo(0.5, 0);
  doorShape.lineTo(0.5, 1.4);
  doorShape.absarc(0, 1.4, 0.5, 0, Math.PI, false);
  doorShape.closePath();
  const doorGeom = new THREE.ExtrudeGeometry(doorShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 3,
    curveSegments: 14,
  });
  const door = new THREE.Mesh(doorGeom, doorMat);
  door.position.set(0, 0.5, 2.06);
  cottage.add(door);

  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), brassMat);
  knob.position.set(0.32, 1.32, 2.24);
  cottage.add(knob);

  const awningShape = new THREE.Shape();
  awningShape.moveTo(-0.88, 0);
  awningShape.quadraticCurveTo(0, 0.28, 0.88, 0);
  awningShape.lineTo(0.84, -0.09);
  awningShape.quadraticCurveTo(0, 0.17, -0.84, -0.09);
  awningShape.closePath();
  const awningGeom = new THREE.ExtrudeGeometry(awningShape, {
    depth: 0.9,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 3,
    curveSegments: 12,
  });
  const porchAwning = new THREE.Mesh(awningGeom, roofTrimMat);
  porchAwning.position.set(0, 2.6, 2.05);
  porchAwning.rotation.x = 0.22;
  porchAwning.castShadow = true;
  cottage.add(porchAwning);

  const stepShape = createRoundedRectShape(1.78, 0.88, 0.22);
  const stepGeom = new THREE.ExtrudeGeometry(stepShape, {
    depth: 0.3,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.06,
    bevelSegments: 3,
  });
  stepGeom.rotateX(-Math.PI / 2);
  const porchStep = new THREE.Mesh(stepGeom, stoneMat);
  porchStep.position.set(0, 0.26, 2.48);
  porchStep.receiveShadow = true;
  cottage.add(porchStep);

  // Warm glowing softly beveled windows on front, back, and sides
  const winShape = createRoundedRectShape(0.8, 0.8, 0.16);
  const winGeom = new THREE.ExtrudeGeometry(winShape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
    curveSegments: 8,
  });
  const frameShape = createRoundedRectShape(0.98, 0.98, 0.2);
  const frameGeom = new THREE.ExtrudeGeometry(frameShape, {
    depth: 0.09,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 2,
    curveSegments: 8,
  });

  const windowSpecs: Array<{ x: number; y: number; z: number; ry: number }> = [
    { x: -1.45, y: 2.0, z: 2.07, ry: 0 },
    { x: 1.45, y: 2.0, z: 2.07, ry: 0 },
    { x: -2.57, y: 2.05, z: 0, ry: -Math.PI / 2 },
    { x: 2.57, y: 2.05, z: 0, ry: Math.PI / 2 },
    { x: 0, y: 2.1, z: -2.07, ry: Math.PI },
  ];
  for (const ws of windowSpecs) {
    const frame = new THREE.Mesh(frameGeom, timberMat);
    frame.position.set(ws.x, ws.y, ws.z);
    frame.rotation.y = ws.ry;
    cottage.add(frame);

    const glass = new THREE.Mesh(winGeom, windowMaterial);
    glass.position.set(ws.x, ws.y, ws.z);
    glass.rotation.y = ws.ry;
    cottage.add(glass);
  }

  // Smooth tapered stone chimney with rounded chimney crown
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.48, 2.4, 16), stoneMat);
  chimney.position.set(-1.6, 4.6, -0.95);
  chimney.castShadow = true;
  cottage.add(chimney);

  const chimneyRim = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.41, 0.24, 16), stoneMat);
  chimneyRim.position.set(-1.6, 5.76, -0.95);
  chimneyRim.castShadow = true;
  cottage.add(chimneyRim);

  scene.add(cottage);

  // Compute chimney top in world space for gentle soft smoke puffs
  const chimneyTop = new THREE.Vector3(-1.6, 5.85, -0.95);
  cottage.updateMatrixWorld(true);
  chimneyTop.applyMatrix4(cottage.matrixWorld);

  const smokeMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.96,
    transparent: true,
    opacity: 0.44,
    flatShading: false,
  });
  const smokeGeom = new THREE.SphereGeometry(0.26, 14, 10);
  const smokePuffs: PuffParticle[] = [];
  for (let i = 0; i < 4; i++) {
    const puff = new THREE.Mesh(smokeGeom, smokeMat);
    puff.position.copy(chimneyTop);
    scene.add(puff);
    smokePuffs.push({ mesh: puff, phase: i * 0.25 });
  }

  return {
    windowMaterial,
    smokePuffs,
    chimneyTop,
    position: new THREE.Vector3(cx, cy, cz),
  };
}

function buildMeadowWindmill(
  scene: THREE.Scene,
  terrain: TerrainSystem,
  exclusions: ExclusionZone[]
): { rotor: THREE.Group; position: THREE.Vector3 } {
  const wx = -11;
  const wz = -11;
  const wy = terrain.getHeightAt(wx, wz);
  exclusions.push({ x: wx, z: wz, radius: 4.5 });
  terrain.addCollider({ x: wx, z: wz, radius: 2.35, height: 7.5 });

  const mill = new THREE.Group();
  mill.position.set(wx, wy, wz);
  mill.rotation.y = Math.PI * 0.2;

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#9c968d', roughness: 0.88 });
  const wallMat = new THREE.MeshStandardMaterial({ color: '#fff7e8', roughness: 0.82 });
  const capMat = new THREE.MeshStandardMaterial({ color: '#78b5db', roughness: 0.58 });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#85583a', roughness: 0.84 });
  const sailMat = new THREE.MeshStandardMaterial({ color: '#fff9eb', roughness: 0.78, side: THREE.DoubleSide });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.45, 1.5, 24), stoneMat);
  base.position.y = 0.25;
  base.castShadow = true;
  base.receiveShadow = true;
  mill.add(base);

  const baseTrim = new THREE.Mesh(new THREE.TorusGeometry(2.12, 0.1, 10, 24), stoneMat);
  baseTrim.rotation.x = Math.PI / 2;
  baseTrim.position.y = 1.0;
  mill.add(baseTrim);

  const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.05, 5.0, 24), wallMat);
  tower.position.y = 3.4;
  tower.castShadow = true;
  tower.receiveShadow = true;
  mill.add(tower);

  const eavesTrim = new THREE.Mesh(new THREE.TorusGeometry(1.56, 0.09, 10, 24), woodMat);
  eavesTrim.rotation.x = Math.PI / 2;
  eavesTrim.position.y = 5.88;
  mill.add(eavesTrim);

  // Smooth curved bell-shaped conical cupola roof
  const roofProfile: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const r = Math.max(0.01, 1.94 * Math.pow(1 - t, 0.78));
    const y = t * 2.25;
    roofProfile.push(new THREE.Vector2(r, y));
  }
  const roofGeom = new THREE.LatheGeometry(roofProfile, 24);
  const roof = new THREE.Mesh(roofGeom, capMat);
  roof.position.y = 5.85;
  roof.castShadow = true;
  mill.add(roof);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), woodMat);
  finial.position.y = 8.15;
  mill.add(finial);

  const rotor = new THREE.Group();
  rotor.position.set(0, 5.2, 1.65);
  const hub = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10), woodMat);
  hub.scale.set(1, 1, 1.35);
  rotor.add(hub);

  // Smooth curved cambered sail geometry
  const sailGeom = new THREE.PlaneGeometry(0.86, 2.35, 4, 8);
  const sailPos = sailGeom.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < sailPos.count; i++) {
    const sx = sailPos.getX(i);
    const sy = sailPos.getY(i);
    const camber = (1 - Math.pow(sx / 0.43, 2)) * 0.08 + Math.cos((sy / 1.175) * 1.1) * 0.04;
    sailPos.setZ(i, camber);
  }
  sailGeom.computeVertexNormals();

  const sparGeom = new THREE.CylinderGeometry(0.055, 0.085, 3.25, 10);
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI) / 2;

    const spar = new THREE.Mesh(sparGeom, woodMat);
    spar.position.y = 1.62;
    spar.castShadow = true;
    arm.add(spar);

    const sail = new THREE.Mesh(sailGeom, sailMat);
    sail.position.set(0.46, 1.95, 0.04);
    sail.rotation.y = 0.14;
    sail.castShadow = true;
    arm.add(sail);

    rotor.add(arm);
  }

  mill.add(rotor);
  scene.add(mill);

  return { rotor, position: new THREE.Vector3(wx, wy, wz) };
}

function buildPicnicAndTrail(
  scene: THREE.Scene,
  terrain: TerrainSystem,
  exclusions: ExclusionZone[],
  lanternMaterial: THREE.MeshStandardMaterial
): WorldLandmark {
  // Checkered picnic blanket in sunny meadow
  const px = 7.5;
  const pz = 11.5;
  const py = terrain.getHeightAt(px, pz);
  exclusions.push({ x: px, z: pz, radius: 3.0 });

  const picnic = new THREE.Group();
  picnic.position.set(px, py + 0.04, pz);
  const normal = terrain.getNormalAt(px, pz);
  const up = new THREE.Vector3(0, 1, 0);
  picnic.quaternion.setFromUnitVectors(up, normal);

  const clothA = new THREE.MeshStandardMaterial({ color: '#f2726f', roughness: 0.88 });
  const clothB = new THREE.MeshStandardMaterial({ color: '#fff5e4', roughness: 0.88 });
  const tileShape = createRoundedRectShape(0.52, 0.52, 0.06);
  const tileGeom = new THREE.ExtrudeGeometry(tileShape, {
    depth: 0.03,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  tileGeom.rotateX(-Math.PI / 2);
  for (let gx = 0; gx < 4; gx++) {
    for (let gz = 0; gz < 4; gz++) {
      const mat = (gx + gz) % 2 === 0 ? clothA : clothB;
      const tile = new THREE.Mesh(tileGeom, mat);
      tile.position.set((gx - 1.5) * 0.55, 0, (gz - 1.5) * 0.55);
      tile.receiveShadow = true;
      picnic.add(tile);
    }
  }

  // Smooth rounded wicker basket + cozy berry bowl
  const basketMat = new THREE.MeshStandardMaterial({ color: '#c48f5a', roughness: 0.82 });
  const basketShape = createRoundedRectShape(0.58, 0.42, 0.1);
  const basketGeom = new THREE.ExtrudeGeometry(basketShape, {
    depth: 0.36,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 3,
    curveSegments: 8,
  });
  basketGeom.rotateX(-Math.PI / 2);
  const basket = new THREE.Mesh(basketGeom, basketMat);
  basket.position.set(-0.45, 0.05, -0.35);
  basket.rotation.y = 0.3;
  basket.castShadow = true;
  picnic.add(basket);

  const handle = new THREE.Mesh(
    new THREE.TorusGeometry(0.2, 0.032, 10, 20, Math.PI),
    basketMat
  );
  handle.position.set(-0.45, 0.43, -0.35);
  handle.rotation.y = 0.3;
  picnic.add(handle);

  const bowlProfile = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.11, 0.01),
    new THREE.Vector2(0.18, 0.06),
    new THREE.Vector2(0.21, 0.13),
    new THREE.Vector2(0.19, 0.135),
    new THREE.Vector2(0.15, 0.06),
    new THREE.Vector2(0.01, 0.03),
  ];
  const bowl = new THREE.Mesh(
    new THREE.LatheGeometry(bowlProfile, 20),
    new THREE.MeshStandardMaterial({ color: '#9be0d6', roughness: 0.25 })
  );
  bowl.position.set(0.35, 0.03, 0.25);
  picnic.add(bowl);

  const berryMat = new THREE.MeshStandardMaterial({ color: '#e64c66', roughness: 0.35 });
  const berryGeom = new THREE.SphereGeometry(0.045, 10, 8);
  const berryOffsets: Array<[number, number, number]> = [
    [0.31, 0.11, 0.23],
    [0.39, 0.11, 0.26],
    [0.34, 0.13, 0.29],
    [0.36, 0.14, 0.21],
  ];
  for (const [bx, by, bz] of berryOffsets) {
    const berry = new THREE.Mesh(berryGeom, berryMat);
    berry.position.set(bx, by, bz);
    picnic.add(berry);
  }

  scene.add(picnic);

  // Smooth sculpted stepping stone trail winding from spawn toward pier & cottage/hilltop
  const stoneGeom = new THREE.SphereGeometry(0.64, 16, 10);
  const stonePos = stoneGeom.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < stonePos.count; i++) {
    const sx = stonePos.getX(i);
    const sy = stonePos.getY(i);
    const sz = stonePos.getZ(i);
    const contour = 1 + 0.08 * Math.sin(sx * 3.5 + sz * 2.7);
    stonePos.setXYZ(i, sx * contour, sy * 0.18, sz * contour);
  }
  stoneGeom.computeVertexNormals();

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#d4cab8', roughness: 0.88, flatShading: false });
  const stonePoints: Array<[number, number]> = [];

  // South trail toward pier (z = 5 .. 48)
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    const sz = 5 + t * 44;
    const sx = Math.sin(t * Math.PI * 2.2) * 1.6;
    stonePoints.push([sx, sz]);
  }
  // Branch toward cottage
  for (let i = 1; i <= 4; i++) {
    const t = i / 4;
    stonePoints.push([2.2 + t * 6.5, 1.0 - t * 3.5]);
  }
  // Branch north to ramp entrance
  for (let i = 0; i < 5; i++) {
    const sz = -5 - i * 2.4;
    stonePoints.push([Math.sin(i * 0.6) * 0.9, sz]);
  }

  const stoneInst = new THREE.InstancedMesh(stoneGeom, stoneMat, stonePoints.length);
  stoneInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const sNormal = new THREE.Vector3();
  const qAlign = new THREE.Quaternion();

  for (let i = 0; i < stonePoints.length; i++) {
    const [sx, sz] = stonePoints[i];
    const sy = terrain.getHeightAt(sx, sz);
    terrain.getNormalAt(sx, sz, sNormal);
    dummy.position.set(sx, sy + 0.02, sz);
    qAlign.setFromUnitVectors(up, sNormal);
    dummy.quaternion.copy(qAlign);
    dummy.rotateY(i * 0.7);
    const scaleXZ = 0.85 + (i % 3) * 0.15;
    dummy.scale.set(scaleXZ, 1, scaleXZ * 0.85);
    dummy.updateMatrix();
    stoneInst.setMatrixAt(i, dummy.matrix);
    exclusions.push({ x: sx, z: sz, radius: 1.5 });
  }
  stoneInst.instanceMatrix.needsUpdate = true;
  scene.add(stoneInst);

  // Smooth meadow wooden lantern posts with curved gooseneck arms & globe bulbs
  const postMat = new THREE.MeshStandardMaterial({ color: '#6e4c36', roughness: 0.84 });
  const lanternCoords: Array<[number, number]> = [
    [3.6, 8.2],
    [-3.4, 21.0],
    [3.8, 35.0],
    [7.2, -1.2],
    [-4.2, -13.5],
  ];

  const poleGeom = new THREE.CylinderGeometry(0.075, 0.11, 2.25, 14);
  const armCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 2.08, 0),
    new THREE.Vector3(0.24, 2.38, 0),
    new THREE.Vector3(0.42, 2.16, 0)
  );
  const armGeom = new THREE.TubeGeometry(armCurve, 12, 0.038, 8, false);
  const bulbGeom = new THREE.SphereGeometry(0.17, 14, 10);
  const capGeom = new THREE.ConeGeometry(0.22, 0.16, 16);

  for (const [lx, lz] of lanternCoords) {
    const ly = terrain.getHeightAt(lx, lz);
    exclusions.push({ x: lx, z: lz, radius: 1.3 });
    terrain.addCollider({ x: lx, z: lz, radius: 0.35, height: 2.5 });

    const lp = new THREE.Group();
    lp.position.set(lx, ly, lz);

    const pole = new THREE.Mesh(poleGeom, postMat);
    pole.position.y = 1.05;
    pole.castShadow = true;
    lp.add(pole);

    const arm = new THREE.Mesh(armGeom, postMat);
    arm.castShadow = true;
    lp.add(arm);

    const bulb = new THREE.Mesh(bulbGeom, lanternMaterial);
    bulb.position.set(0.42, 1.94, 0);
    lp.add(bulb);

    const cap = new THREE.Mesh(capGeom, postMat);
    cap.position.set(0.42, 2.12, 0);
    lp.add(cap);

    scene.add(lp);
  }

  return {
    name: 'Picnic Clearing',
    position: new THREE.Vector3(px, py, pz),
    biome: 'meadow',
  };
}

function buildForestLandmarks(
  scene: THREE.Scene,
  terrain: TerrainSystem,
  exclusions: ExclusionZone[],
  lanternMaterial: THREE.MeshStandardMaterial,
  mushroomGlowMat: THREE.MeshStandardMaterial
): WorldLandmark[] {
  const woodMat = new THREE.MeshStandardMaterial({ color: '#785035', roughness: 0.84 });
  const ropeMat = new THREE.MeshStandardMaterial({ color: '#cbb186', roughness: 0.88 });

  // 1. Wooden Log Arch Bridge across mossy stream dip at (-36, 6)
  const bx = -36;
  const bz = 6;
  const leftEndY = terrain.getHeightAt(bx - 5.2, bz);
  const rightEndY = terrain.getHeightAt(bx + 5.2, bz);
  const bridgeBaseY = Math.max(leftEndY, rightEndY) - 0.15;
  exclusions.push({ x: bx, z: bz, radius: 7.5 });

  const bridge = new THREE.Group();
  bridge.position.set(bx, bridgeBaseY, bz);

  // Smooth rounded log-half deck planks
  const plankGeom = new THREE.CylinderGeometry(0.34, 0.34, 3.05, 12);
  plankGeom.rotateX(Math.PI / 2);
  plankGeom.scale(1, 0.38, 1);

  const plankCount = 15;
  for (let i = 0; i < plankCount; i++) {
    const u = i / (plankCount - 1) - 0.5; // -0.5..0.5
    const xPos = u * 10.2;
    const archY = Math.cos(u * Math.PI) * 1.15;
    const slopeAngle = -Math.sin(u * Math.PI) * 0.28;

    const plank = new THREE.Mesh(plankGeom, woodMat);
    plank.position.set(xPos, archY, 0);
    plank.rotation.z = slopeAngle;
    plank.castShadow = true;
    plank.receiveShadow = true;
    bridge.add(plank);
  }

  // Smooth curved arch stringers beneath deck
  for (const sz of [-1.25, 1.25]) {
    const beamPoints: THREE.Vector3[] = [];
    for (let k = 0; k <= 8; k++) {
      const u = k / 8 - 0.5;
      beamPoints.push(new THREE.Vector3(u * 10.6, Math.cos(u * Math.PI) * 1.15 - 0.16, sz));
    }
    const archBeamGeom = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(beamPoints), 20, 0.13, 10, false);
    const archBeam = new THREE.Mesh(archBeamGeom, woodMat);
    archBeam.castShadow = true;
    bridge.add(archBeam);
  }

  // Side railing posts & smooth curved rope rails
  const postOffsets: Array<[number, number]> = [
    [-4.8, -1.35],
    [-4.8, 1.35],
    [0, -1.35],
    [0, 1.35],
    [4.8, -1.35],
    [4.8, 1.35],
  ];
  const postGeom = new THREE.CylinderGeometry(0.11, 0.13, 1.45, 14);
  const lampGlobeGeom = new THREE.SphereGeometry(0.16, 14, 10);

  for (const [ox, oz] of postOffsets) {
    const u = ox / 10.2;
    const archY = Math.cos(u * Math.PI) * 1.15;
    const post = new THREE.Mesh(postGeom, woodMat);
    post.position.set(ox, archY + 0.55, oz);
    post.castShadow = true;
    bridge.add(post);

    if (Math.abs(ox) > 4) {
      const lamp = new THREE.Mesh(lampGlobeGeom, lanternMaterial);
      lamp.position.set(ox, archY + 1.34, oz);
      bridge.add(lamp);
      terrain.addCollider({ x: bx + ox, z: bz + oz, radius: 0.35, height: 1.8 });
    }
  }

  for (const rz of [-1.35, 1.35]) {
    const railCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4.8, Math.cos((-4.8 / 10.2) * Math.PI) * 1.15 + 1.15, rz),
      new THREE.Vector3(-2.4, 1.72, rz),
      new THREE.Vector3(0, 2.3, rz),
      new THREE.Vector3(2.4, 1.72, rz),
      new THREE.Vector3(4.8, Math.cos((4.8 / 10.2) * Math.PI) * 1.15 + 1.15, rz),
    ]);
    const rail = new THREE.Mesh(new THREE.TubeGeometry(railCurve, 24, 0.045, 8, false), ropeMat);
    bridge.add(rail);
  }

  scene.add(bridge);

  // 2. Giant Smooth Spotted Fairy Mushrooms
  const stemMat = new THREE.MeshStandardMaterial({ color: '#f7eed7', roughness: 0.78 });
  const coralCapMat = new THREE.MeshStandardMaterial({ color: '#eb6c6a', roughness: 0.58 });
  const lavenderCapMat = new THREE.MeshStandardMaterial({ color: '#a87ce0', roughness: 0.58 });
  const spotMat = new THREE.MeshStandardMaterial({ color: '#fff8e8', roughness: 0.65 });

  // Graceful curved flared mushroom stem
  const stemProfile = [
    new THREE.Vector2(0.42, 0.0),
    new THREE.Vector2(0.45, 0.25),
    new THREE.Vector2(0.32, 0.75),
    new THREE.Vector2(0.26, 1.25),
    new THREE.Vector2(0.34, 1.5),
  ];
  const stemGeom = new THREE.LatheGeometry(stemProfile, 20);
  const capGeom = new THREE.SphereGeometry(1.06, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const gillsGeom = new THREE.CircleGeometry(0.98, 22);
  const spotGeom = new THREE.SphereGeometry(0.14, 12, 8);

  const mushroomClusters: Array<{ x: number; z: number; scale: number; coral: boolean }> = [
    { x: -45, z: -10, scale: 1.35, coral: true },
    { x: -42.5, z: -12.2, scale: 0.95, coral: false },
    { x: -47.2, z: -8.2, scale: 1.05, coral: true },
    { x: -44.2, z: -7.5, scale: 0.75, coral: false },
    { x: -29, z: 17, scale: 1.25, coral: true },
    { x: -31, z: 19, scale: 0.85, coral: false },
    { x: -33, z: -16, scale: 1.15, coral: true },
  ];

  for (const mc of mushroomClusters) {
    const my = terrain.getHeightAt(mc.x, mc.z);
    exclusions.push({ x: mc.x, z: mc.z, radius: 2.2 * mc.scale });
    if (mc.scale > 0.9) {
      terrain.addCollider({ x: mc.x, z: mc.z, radius: 0.55 * mc.scale, height: 2.4 * mc.scale });
    }

    const mush = new THREE.Group();
    mush.position.set(mc.x, my, mc.z);
    mush.scale.setScalar(mc.scale);

    const stem = new THREE.Mesh(stemGeom, stemMat);
    stem.castShadow = true;
    mush.add(stem);

    const capMat = mc.coral ? coralCapMat : lavenderCapMat;
    const cap = new THREE.Mesh(capGeom, capMat);
    cap.position.y = 1.35;
    cap.scale.set(1, 0.76, 1);
    cap.castShadow = true;
    mush.add(cap);

    // Glowing under-gills at night
    const gills = new THREE.Mesh(gillsGeom, mushroomGlowMat);
    gills.rotation.x = Math.PI / 2;
    gills.position.y = 1.36;
    mush.add(gills);

    // Smooth dome cap spots
    for (let s = 0; s < 5; s++) {
      const ang = (s / 5) * Math.PI * 2 + mc.x;
      const rSpot = s === 0 ? 0.1 : 0.58;
      const ySpot = s === 0 ? 2.1 : 1.72;
      const spot = new THREE.Mesh(spotGeom, spotMat);
      spot.position.set(Math.cos(ang) * rSpot, ySpot, Math.sin(ang) * rSpot);
      spot.scale.set(1.2, 0.55, 1.2);
      mush.add(spot);
    }

    scene.add(mush);
  }

  // 3. Smooth Sculpted Mossy Forest Boulders
  const rand = createSeededRandom(55102);
  const boulderGeom = new THREE.SphereGeometry(1, 20, 14);
  const bPos = boulderGeom.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const x = bPos.getX(i);
    const y = bPos.getY(i);
    const z = bPos.getZ(i);
    const lobe =
      1.0 +
      0.13 * Math.sin(x * 2.4 + z * 1.9) +
      0.09 * Math.cos(y * 2.8 - x * 2.2) +
      0.06 * Math.sin(z * 3.3 + y * 2.1);
    const flatBase = y < -0.25 ? 0.72 : 1.0;
    bPos.setXYZ(i, x * lobe, y * lobe * flatBase, z * lobe);
  }
  boulderGeom.computeVertexNormals();

  // Subtle mossy top shading via vertex colors
  const bNorm = boulderGeom.getAttribute('normal') as THREE.BufferAttribute;
  const bCols = new Float32Array(bPos.count * 3);
  const rockCol = new THREE.Color('#7a857c');
  const rockDarkCol = new THREE.Color('#5c665f');
  const mossCol = new THREE.Color('#5a9c5c');
  const tmpBoulderCol = new THREE.Color();

  for (let i = 0; i < bPos.count; i++) {
    const ny = bNorm.getY(i);
    const mossMask = THREE.MathUtils.smoothstep(ny, 0.25, 0.72);
    const bottomShade = THREE.MathUtils.smoothstep(ny, -0.6, 0.25);
    tmpBoulderCol.copy(rockDarkCol).lerp(rockCol, bottomShade).lerp(mossCol, mossMask * 0.72);
    bCols[i * 3] = tmpBoulderCol.r;
    bCols[i * 3 + 1] = tmpBoulderCol.g;
    bCols[i * 3 + 2] = tmpBoulderCol.b;
  }
  boulderGeom.setAttribute('color', new THREE.BufferAttribute(bCols, 3));

  const boulderMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.02,
    flatShading: false,
  });

  for (let i = 0; i < 16; i++) {
    const rx = -22 - rand() * 44;
    const rz = -26 + rand() * 58;
    if (terrain.getBiomeAt(rx, rz) !== 'forest') continue;
    if (isInsideExclusions(rx, rz, exclusions, 2.5)) continue;

    const ry = terrain.getHeightAt(rx, rz);
    const scale = 0.85 + rand() * 0.95;
    const boulder = new THREE.Mesh(boulderGeom, boulderMat);
    boulder.position.set(rx, ry + scale * 0.35, rz);
    boulder.scale.set(scale * 1.15, scale * 0.78, scale);
    boulder.rotation.set(rand() * 0.28, rand() * Math.PI * 2, rand() * 0.28);
    boulder.castShadow = true;
    boulder.receiveShadow = true;
    scene.add(boulder);

    exclusions.push({ x: rx, z: rz, radius: scale * 1.5 });
    terrain.addCollider({ x: rx, z: rz, radius: scale * 0.95, height: scale * 1.4 });
  }

  return [
    {
      name: 'Log Arch Bridge',
      position: new THREE.Vector3(bx, bridgeBaseY + 1.1, bz),
      biome: 'forest',
    },
    {
      name: 'Fairy Mushroom Ring',
      position: new THREE.Vector3(-45, terrain.getHeightAt(-45, -10), -10),
      biome: 'forest',
    },
  ];
}

function buildBeachLandmarks(
  scene: THREE.Scene,
  terrain: TerrainSystem,
  exclusions: ExclusionZone[],
  lanternMaterial: THREE.MeshStandardMaterial
): {
  landmarks: WorldLandmark[];
  lighthouseBeamPivot: THREE.Group;
  beaconCoreMaterial: THREE.MeshStandardMaterial;
  beamMaterial: THREE.MeshBasicMaterial;
} {
  const rand = createSeededRandom(91407);

  // Locate exact sandy shoreline at x = 0 on the south cove
  let zShore = 58;
  for (let z = 36; z <= 82; z += 0.5) {
    if (terrain.getHeightAt(0, z) <= 0.45) {
      zShore = z;
      break;
    }
  }

  // 1. Wooden Pier / Dock extending out into turquoise water
  const pierStartZ = zShore - 4.0;
  const pierLength = 23.0;
  const pierY = terrain.waterLevel + 0.85;
  const deckMat = new THREE.MeshStandardMaterial({ color: '#b58458', roughness: 0.82 });
  const pilingMat = new THREE.MeshStandardMaterial({ color: '#785234', roughness: 0.86 });

  const pier = new THREE.Group();
  pier.position.set(0, pierY, pierStartZ + pierLength * 0.5);
  exclusions.push({ x: 0, z: pierStartZ + 2, radius: 5.5 });

  // Softly beveled deck planks
  const plankCount = 24;
  const plankShape = createRoundedRectShape(3.12, 0.56, 0.08);
  const plankGeom = new THREE.ExtrudeGeometry(plankShape, {
    depth: 0.1,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  plankGeom.rotateX(-Math.PI / 2);

  for (let i = 0; i < plankCount; i++) {
    const pz = -pierLength * 0.5 + (i + 0.5) * (pierLength / plankCount);
    const plank = new THREE.Mesh(plankGeom, deckMat);
    plank.position.set(0, -0.05, pz);
    plank.castShadow = true;
    plank.receiveShadow = true;
    pier.add(plank);
  }

  // Stringers underneath
  for (const sx of [-1.25, 1.25]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.25, pierLength), pilingMat);
    beam.position.set(sx, -0.18, 0);
    pier.add(beam);
  }

  // Smooth 14-segment pilings with rounded dome caps
  const pilingGeom = new THREE.CylinderGeometry(0.16, 0.18, 3.6, 14);
  const capDomeGeom = new THREE.SphereGeometry(0.165, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
  for (let row = 0; row <= 4; row++) {
    const pz = -pierLength * 0.46 + (row / 4) * (pierLength * 0.92);
    for (const px of [-1.52, 1.52]) {
      const piling = new THREE.Mesh(pilingGeom, pilingMat);
      piling.position.set(px, -1.1, pz);
      piling.castShadow = true;
      pier.add(piling);

      const cap = new THREE.Mesh(capDomeGeom, pilingMat);
      cap.position.set(px, 0.7, pz);
      pier.add(cap);
    }
  }

  // Smooth tip lantern post on pier end
  const tipPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.0, 14), pilingMat);
  tipPost.position.set(1.42, 0.95, pierLength * 0.46);
  pier.add(tipPost);
  const tipLantern = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), lanternMaterial);
  tipLantern.position.set(1.42, 2.02, pierLength * 0.46);
  pier.add(tipLantern);
  terrain.addCollider({ x: 1.42, z: pierStartZ + pierLength * 0.96, radius: 0.35, height: 2.2 });

  scene.add(pier);

  // 2. Smooth Red-and-White Striped Lighthouse on SW sandy headland (-26, 53)
  const lhx = -26;
  const lhz = 53;
  const lhy = terrain.getHeightAt(lhx, lhz);
  exclusions.push({ x: lhx, z: lhz, radius: 5.5 });
  terrain.addCollider({ x: lhx, z: lhz, radius: 2.6, height: 12.0 });

  const lighthouse = new THREE.Group();
  lighthouse.position.set(lhx, lhy, lhz);

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#9c938a', roughness: 0.88 });
  const redMat = new THREE.MeshStandardMaterial({ color: '#e85a4f', roughness: 0.56 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#fff8ec', roughness: 0.62 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: '#39414d', roughness: 0.42, metalness: 0.35 });

  const lhPlinth = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.95, 1.6, 24), stoneMat);
  lhPlinth.position.y = 0.2;
  lhPlinth.castShadow = true;
  lhPlinth.receiveShadow = true;
  lighthouse.add(lhPlinth);

  const plinthRing = new THREE.Mesh(new THREE.TorusGeometry(2.54, 0.12, 10, 24), stoneMat);
  plinthRing.rotation.x = Math.PI / 2;
  plinthRing.position.y = 1.0;
  lighthouse.add(plinthRing);

  // 5 smooth 24-segment alternating red & white tower segments
  const segCount = 5;
  const segHeight = 1.55;
  for (let i = 0; i < segCount; i++) {
    const rBot = 2.05 - i * 0.16;
    const rTop = 2.05 - (i + 1) * 0.16;
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBot, segHeight, 24),
      i % 2 === 0 ? whiteMat : redMat
    );
    seg.position.y = 1.7 + i * segHeight;
    seg.castShadow = true;
    seg.receiveShadow = true;
    lighthouse.add(seg);
  }

  // Smooth gallery balcony + railing ring
  const balconyY = 1.0 + segCount * segHeight;
  const balcony = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.45, 0.3, 24), darkMetalMat);
  balcony.position.y = balconyY;
  balcony.castShadow = true;
  lighthouse.add(balcony);

  const balconyRail = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.05, 8, 24), darkMetalMat);
  balconyRail.rotation.x = Math.PI / 2;
  balconyRail.position.y = balconyY + 0.55;
  lighthouse.add(balconyRail);

  // Glowing lantern room
  const beaconCoreMaterial = new THREE.MeshStandardMaterial({
    color: '#fff4c2',
    emissive: '#ffcf5c',
    emissiveIntensity: 0.9,
    roughness: 0.18,
  });
  const lanternRoom = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 0.95, 1.35, 20),
    beaconCoreMaterial
  );
  lanternRoom.position.y = balconyY + 0.82;
  lighthouse.add(lanternRoom);

  // Smooth rounded lighthouse cupola dome + finial
  const lhDome = new THREE.Mesh(
    new THREE.SphereGeometry(1.22, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55),
    redMat
  );
  lhDome.position.y = balconyY + 1.48;
  lhDome.scale.set(1, 1.08, 1);
  lhDome.castShadow = true;
  lighthouse.add(lhDome);

  const lhSpire = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), darkMetalMat);
  lhSpire.position.y = balconyY + 2.86;
  lighthouse.add(lhSpire);

  // Rotating warm translucent beacon beam cones
  const lighthouseBeamPivot = new THREE.Group();
  lighthouseBeamPivot.position.y = balconyY + 0.85;
  const beamMaterial = new THREE.MeshBasicMaterial({
    color: '#ffe38a',
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beamGeom = new THREE.ConeGeometry(3.8, 22, 24, 1, true);
  beamGeom.translate(0, -11, 0);
  beamGeom.rotateX(Math.PI / 2);

  const beamA = new THREE.Mesh(beamGeom, beamMaterial);
  const beamB = new THREE.Mesh(beamGeom, beamMaterial);
  beamB.rotation.y = Math.PI;
  lighthouseBeamPivot.add(beamA, beamB);
  lighthouse.add(lighthouseBeamPivot);

  scene.add(lighthouse);

  // 3. Smooth Pastel Beach Umbrellas & Rounded Towels in Golden Cove
  const umbrellaSpots: Array<[number, number, string, string]> = [
    [11.5, zShore - 7.5, '#ff7b72', '#fff7e6'],
    [17.5, zShore - 5.5, '#59c9c0', '#fff7e6'],
    [-11.0, zShore - 6.5, '#ffb75e', '#fff7e6'],
    [22.5, zShore - 9.5, '#b18ce6', '#fff7e6'],
  ];
  const poleMat = new THREE.MeshStandardMaterial({ color: '#e8d7bd', roughness: 0.78 });
  const umbPoleGeom = new THREE.CylinderGeometry(0.06, 0.07, 2.35, 12);
  const towelShape = createRoundedRectShape(1.16, 1.96, 0.16);
  const towelGeom = new THREE.ExtrudeGeometry(towelShape, {
    depth: 0.035,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  towelGeom.rotateX(-Math.PI / 2);
  const pillowGeom = new THREE.CylinderGeometry(0.11, 0.11, 1.0, 14);
  pillowGeom.rotateZ(Math.PI / 2);

  for (const [ux, uz, colA, colB] of umbrellaSpots) {
    const uy = terrain.getHeightAt(ux, uz);
    if (uy < 0.3) continue;
    exclusions.push({ x: ux, z: uz, radius: 2.5 });
    terrain.addCollider({ x: ux, z: uz, radius: 0.3, height: 2.6 });

    const umb = new THREE.Group();
    umb.position.set(ux, uy, uz);

    const pole = new THREE.Mesh(umbPoleGeom, poleMat);
    pole.position.y = 1.1;
    pole.castShadow = true;
    umb.add(pole);

    // Smooth 24-segment curved dome canopy with 6 crisp alternating color gores
    const canopyGeom = new THREE.SphereGeometry(1.48, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.36);
    const nonIdxCanopy = canopyGeom.toNonIndexed();
    canopyGeom.dispose();
    const cPos = nonIdxCanopy.getAttribute('position') as THREE.BufferAttribute;
    const cCols = new Float32Array(cPos.count * 3);
    const colorA = new THREE.Color(colA);
    const colorB = new THREE.Color(colB);

    for (let i = 0; i < cPos.count; i += 3) {
      const mx = (cPos.getX(i) + cPos.getX(i + 1) + cPos.getX(i + 2)) / 3;
      const mz = (cPos.getZ(i) + cPos.getZ(i + 1) + cPos.getZ(i + 2)) / 3;
      const ang = (Math.atan2(mz, mx) + Math.PI * 2) % (Math.PI * 2);
      const sector = Math.floor((ang / (Math.PI * 2)) * 6) % 2;
      const c = sector === 0 ? colorA : colorB;
      for (let v = 0; v < 3; v++) {
        cCols[(i + v) * 3] = c.r;
        cCols[(i + v) * 3 + 1] = c.g;
        cCols[(i + v) * 3 + 2] = c.b;
      }
    }
    nonIdxCanopy.setAttribute('color', new THREE.BufferAttribute(cCols, 3));

    const canopy = new THREE.Mesh(
      nonIdxCanopy,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.72,
        side: THREE.DoubleSide,
        flatShading: false,
      })
    );
    canopy.position.y = 1.38;
    canopy.rotation.z = 0.14;
    canopy.castShadow = true;
    umb.add(canopy);

    // Rounded beach towel + rolled headrest pillow
    const towelGroup = new THREE.Group();
    towelGroup.position.set(0.75, 0.03, 0.4);
    towelGroup.rotation.y = rand() * 0.4;

    const towelMat = new THREE.MeshStandardMaterial({ color: colA, roughness: 0.88 });
    const towel = new THREE.Mesh(towelGeom, towelMat);
    towel.receiveShadow = true;
    towelGroup.add(towel);

    const pillow = new THREE.Mesh(pillowGeom, new THREE.MeshStandardMaterial({ color: colB, roughness: 0.85 }));
    pillow.position.set(0, 0.09, -0.78);
    pillow.castShadow = true;
    towelGroup.add(pillow);

    umb.add(towelGroup);
    scene.add(umb);
  }

  // 4. Instanced Smooth Sculpted Coastal Pebbles & Seashells
  const pebbleGeom = new THREE.SphereGeometry(0.22, 14, 10);
  const pPos = pebbleGeom.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pPos.count; i++) {
    const x = pPos.getX(i);
    const y = pPos.getY(i);
    const z = pPos.getZ(i);
    const shape = 1 + 0.08 * Math.sin(x * 16 + z * 12);
    pPos.setXYZ(i, x * shape, y * 0.65, z * shape);
  }
  pebbleGeom.computeVertexNormals();

  const pebbleMat = new THREE.MeshStandardMaterial({ roughness: 0.62, flatShading: false });
  const pebbleInst = new THREE.InstancedMesh(pebbleGeom, pebbleMat, 180);
  pebbleInst.receiveShadow = true;

  // Smooth scalloped seashell fan geometry
  const shellGeom = new THREE.SphereGeometry(0.18, 16, 10, 0, Math.PI * 1.15, 0, Math.PI * 0.65);
  const shPos = shellGeom.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < shPos.count; i++) {
    const x = shPos.getX(i);
    const y = shPos.getY(i);
    const z = shPos.getZ(i);
    const ang = Math.atan2(z, x);
    const rib = 1 + 0.08 * Math.sin(ang * 14);
    shPos.setXYZ(i, x * rib, y * 0.42 * rib, z * rib);
  }
  shellGeom.computeVertexNormals();
  shellGeom.rotateX(Math.PI * 0.18);

  const shellMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.04, flatShading: false });
  const shellInst = new THREE.InstancedMesh(shellGeom, shellMat, 70);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const pebblePalette = ['#b5aca1', '#9a9c9e', '#d6c6ad', '#877f78'];
  const shellPalette = ['#ffe4d6', '#ffd1dc', '#fff6dc', '#f5cba7'];

  let pIdx = 0;
  let sIdx = 0;
  for (let attempt = 0; attempt < 900 && (pIdx < 180 || sIdx < 70); attempt++) {
    const ang = rand() * Math.PI * 2;
    const rad = 52 + rand() * 44;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const y = terrain.getHeightAt(x, z);
    if (y < 0.08 || y > 1.95) continue;

    if (pIdx < 180 && (attempt % 3 !== 0 || sIdx >= 70)) {
      dummy.position.set(x, y + 0.04, z);
      dummy.rotation.set(rand() * 0.3, rand() * Math.PI * 2, rand() * 0.3);
      const sc = 0.65 + rand() * 1.1;
      dummy.scale.set(sc * 1.2, sc * 0.62, sc);
      dummy.updateMatrix();
      pebbleInst.setMatrixAt(pIdx, dummy.matrix);
      color.set(pebblePalette[pIdx % pebblePalette.length]);
      pebbleInst.setColorAt(pIdx, color);
      pIdx++;
    } else if (sIdx < 70 && y < 1.35) {
      dummy.position.set(x, y + 0.05, z);
      dummy.rotation.set(0.15, rand() * Math.PI * 2, 0.1);
      const sc = 0.8 + rand() * 0.6;
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      shellInst.setMatrixAt(sIdx, dummy.matrix);
      color.set(shellPalette[sIdx % shellPalette.length]);
      shellInst.setColorAt(sIdx, color);
      sIdx++;
    }
  }
  pebbleInst.count = pIdx;
  pebbleInst.instanceMatrix.needsUpdate = true;
  if (pebbleInst.instanceColor) pebbleInst.instanceColor.needsUpdate = true;
  scene.add(pebbleInst);

  shellInst.count = sIdx;
  shellInst.instanceMatrix.needsUpdate = true;
  if (shellInst.instanceColor) shellInst.instanceColor.needsUpdate = true;
  scene.add(shellInst);

  return {
    landmarks: [
      {
        name: 'Golden Cove Pier',
        position: new THREE.Vector3(0, pierY + 0.3, pierStartZ + pierLength - 2),
        biome: 'beach',
      },
      {
        name: 'Starlight Lighthouse',
        position: new THREE.Vector3(lhx, lhy, lhz),
        biome: 'beach',
      },
    ],
    lighthouseBeamPivot,
    beaconCoreMaterial,
    beamMaterial,
  };
}

function buildCrystalGroveLandmarks(
  scene: THREE.Scene,
  terrain: TerrainSystem,
  exclusions: ExclusionZone[]
): {
  landmarks: WorldLandmark[];
  crystalMaterials: THREE.MeshStandardMaterial[];
  floatingRunes: FloatingRune[];
} {
  const rand = createSeededRandom(31892);

  // Glossy translucent gem-like crystal materials (MeshPhysicalMaterial extends MeshStandardMaterial)
  const tealCrystalMat = new THREE.MeshPhysicalMaterial({
    color: '#52f2e2',
    emissive: '#1cc7be',
    emissiveIntensity: 0.45,
    roughness: 0.15,
    metalness: 0.1,
    clearcoat: 0.92,
    clearcoatRoughness: 0.06,
    ior: 1.55,
    transparent: true,
    opacity: 0.88,
    flatShading: false,
  });

  const amethystCrystalMat = new THREE.MeshPhysicalMaterial({
    color: '#c087ff',
    emissive: '#8d4ce6',
    emissiveIntensity: 0.45,
    roughness: 0.15,
    metalness: 0.1,
    clearcoat: 0.92,
    clearcoatRoughness: 0.06,
    ior: 1.55,
    transparent: true,
    opacity: 0.88,
    flatShading: false,
  });

  const crystalMaterials: THREE.MeshStandardMaterial[] = [tealCrystalMat, amethystCrystalMat];

  // Smooth sculpted gem-spire profile (16 radial segments, zero blocky flat facets)
  const crystalProfile = [
    new THREE.Vector2(0.42, 0.0),
    new THREE.Vector2(0.56, 0.45),
    new THREE.Vector2(0.52, 2.05),
    new THREE.Vector2(0.32, 2.65),
    new THREE.Vector2(0.08, 3.1),
    new THREE.Vector2(0.0, 3.22),
  ];
  const crystalGeom = new THREE.LatheGeometry(crystalProfile, 16);

  const clusterSpots: Array<{ x: number; z: number; scale: number }> = [
    { x: 38, z: 4, scale: 1.55 }, // Focal Crystal Sanctum
    { x: 29, z: -12, scale: 1.05 },
    { x: 46, z: -7, scale: 1.2 },
    { x: 49, z: 11, scale: 1.1 },
    { x: 34, z: 20, scale: 1.15 },
    { x: 26, z: 10, scale: 0.9 },
    { x: 42, z: -17, scale: 1.0 },
    { x: 55, z: 2, scale: 1.25 },
  ];

  for (const spot of clusterSpots) {
    const sy = terrain.getHeightAt(spot.x, spot.z);
    if (sy < 2.2) continue;

    exclusions.push({ x: spot.x, z: spot.z, radius: 2.8 * spot.scale });
    terrain.addCollider({ x: spot.x, z: spot.z, radius: 1.25 * spot.scale, height: 4.5 * spot.scale });

    const cluster = new THREE.Group();
    cluster.position.set(spot.x, sy - 0.15, spot.z);

    const shardCount = 5;
    for (let i = 0; i < shardCount; i++) {
      const mat = i % 2 === 0 ? tealCrystalMat : amethystCrystalMat;
      const shard = new THREE.Mesh(crystalGeom, mat);
      const ang = (i / shardCount) * Math.PI * 2 + rand() * 0.4;
      const dist = i === 0 ? 0 : 0.42 * spot.scale;
      const hScale = (i === 0 ? 1.2 : 0.55 + rand() * 0.45) * spot.scale;
      const wScale = (i === 0 ? 1.15 : 0.65 + rand() * 0.35) * spot.scale;

      shard.position.set(Math.cos(ang) * dist, 0, Math.sin(ang) * dist);
      shard.scale.set(wScale, hScale, wScale);
      if (i > 0) {
        shard.rotation.z = (rand() - 0.5) * 0.55;
        shard.rotation.x = (rand() - 0.5) * 0.55;
      }
      shard.rotation.y = rand() * Math.PI;
      shard.castShadow = true;
      cluster.add(shard);
    }

    scene.add(cluster);
  }

  // Smooth Ancient Mossy Stone Arches
  const archStoneMat = new THREE.MeshStandardMaterial({
    color: '#7d858c',
    roughness: 0.88,
    flatShading: false,
  });
  const mossCapMat = new THREE.MeshStandardMaterial({
    color: '#579c6d',
    roughness: 0.88,
    flatShading: false,
  });

  const archSpecs: Array<{ x: number; z: number; rotY: number }> = [
    { x: 30, z: -3, rotY: 0.4 },
    { x: 43, z: 14, rotY: -0.65 },
  ];

  const archPillarGeom = new THREE.CylinderGeometry(0.45, 0.54, 3.6, 16);
  const archPlinthGeom = new THREE.CylinderGeometry(0.58, 0.66, 0.45, 16);
  const archCapGeom = new THREE.CylinderGeometry(0.6, 0.48, 0.35, 16);

  // Curved Romanesque stone arch lintel
  const lintelShape = new THREE.Shape();
  lintelShape.moveTo(-2.72, 3.4);
  lintelShape.quadraticCurveTo(-2.65, 4.75, 0, 4.92);
  lintelShape.quadraticCurveTo(2.65, 4.75, 2.72, 3.4);
  lintelShape.lineTo(1.55, 3.4);
  lintelShape.quadraticCurveTo(1.3, 4.18, 0, 4.26);
  lintelShape.quadraticCurveTo(-1.3, 4.18, -1.55, 3.4);
  lintelShape.closePath();

  const lintelGeom = new THREE.ExtrudeGeometry(lintelShape, {
    depth: 0.96,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.08,
    bevelSegments: 3,
    curveSegments: 14,
  });
  lintelGeom.translate(0, 0, -0.48);

  const mossCushionGeom = new THREE.SphereGeometry(0.7, 14, 10);

  for (const arch of archSpecs) {
    const ay = terrain.getHeightAt(arch.x, arch.z);
    exclusions.push({ x: arch.x, z: arch.z, radius: 4.0 });

    const archGroup = new THREE.Group();
    archGroup.position.set(arch.x, ay, arch.z);
    archGroup.rotation.y = arch.rotY;

    const pillarOffset = 2.05;
    for (const side of [-1, 1]) {
      const px = side * pillarOffset;

      const plinth = new THREE.Mesh(archPlinthGeom, archStoneMat);
      plinth.position.set(px, 0.1, 0);
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      archGroup.add(plinth);

      const pillar = new THREE.Mesh(archPillarGeom, archStoneMat);
      pillar.position.set(px, 1.9, 0);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      archGroup.add(pillar);

      const capital = new THREE.Mesh(archCapGeom, archStoneMat);
      capital.position.set(px, 3.55, 0);
      capital.castShadow = true;
      archGroup.add(capital);

      const cos = Math.cos(arch.rotY);
      const sin = Math.sin(arch.rotY);
      const worldPx = arch.x + px * cos;
      const worldPz = arch.z - px * sin;
      terrain.addCollider({ x: worldPx, z: worldPz, radius: 0.72, height: 4.4 });
    }

    const lintel = new THREE.Mesh(lintelGeom, archStoneMat);
    lintel.castShadow = true;
    lintel.receiveShadow = true;
    archGroup.add(lintel);

    // Smooth velvety mossy cushions draped over the arch crown
    const mossSpots: Array<[number, number, number, number]> = [
      [-1.3, 4.55, 1.3, 0.25],
      [0, 4.92, 1.65, 0.3],
      [1.25, 4.55, 1.25, 0.24],
    ];
    for (const [mx, my, sx, sy] of mossSpots) {
      const moss = new THREE.Mesh(mossCushionGeom, mossCapMat);
      moss.position.set(mx, my, 0);
      moss.scale.set(sx, sy, 0.8);
      moss.receiveShadow = true;
      archGroup.add(moss);
    }

    scene.add(archGroup);
  }

  // Smooth Floating Glowing Rune Stones
  const runeStoneMat = new THREE.MeshStandardMaterial({
    color: '#696682',
    roughness: 0.65,
    flatShading: false,
  });
  const runeProfile = [
    new THREE.Vector2(0.0, -0.82),
    new THREE.Vector2(0.24, -0.45),
    new THREE.Vector2(0.42, 0.0),
    new THREE.Vector2(0.32, 0.48),
    new THREE.Vector2(0.11, 0.78),
    new THREE.Vector2(0.0, 0.88),
  ];
  const runeMonoGeom = new THREE.LatheGeometry(runeProfile, 18);
  const runeRingGeom = new THREE.TorusGeometry(0.75, 0.052, 12, 32);

  const runeSpots: Array<[number, number]> = [
    [35.5, 1.5],
    [41.2, 6.2],
    [37.8, 8.8],
    [45.5, -3.5],
    [32.0, 12.5],
  ];

  const floatingRunes: FloatingRune[] = [];
  for (let i = 0; i < runeSpots.length; i++) {
    const [rx, rz] = runeSpots[i];
    const ry = terrain.getHeightAt(rx, rz);
    const baseY = ry + 1.9 + (i % 2) * 0.4;
    exclusions.push({ x: rx, z: rz, radius: 1.6 });

    const group = new THREE.Group();
    group.position.set(rx, baseY, rz);

    const mono = new THREE.Mesh(runeMonoGeom, runeStoneMat);
    mono.castShadow = true;
    group.add(mono);

    const ringMat = i % 2 === 0 ? tealCrystalMat : amethystCrystalMat;
    const ringMesh = new THREE.Mesh(runeRingGeom, ringMat);
    ringMesh.rotation.x = Math.PI * 0.38;
    group.add(ringMesh);

    scene.add(group);
    floatingRunes.push({
      group,
      baseY,
      phase: i * 1.35,
      ringMesh,
    });
  }

  return {
    landmarks: [
      {
        name: 'Crystal Sanctum',
        position: new THREE.Vector3(38, terrain.getHeightAt(38, 4), 4),
        biome: 'crystal_grove',
      },
      {
        name: 'Ancient Stone Arch',
        position: new THREE.Vector3(30, terrain.getHeightAt(30, -3), -3),
        biome: 'crystal_grove',
      },
    ],
    crystalMaterials,
    floatingRunes,
  };
}

function buildHilltopObservatory(
  scene: THREE.Scene,
  terrain: TerrainSystem,
  exclusions: ExclusionZone[],
  lanternMaterial: THREE.MeshStandardMaterial
): WorldLandmark {
  const gx = 0;
  const gz = -56;
  const gy = terrain.getHeightAt(gx, gz);
  exclusions.push({ x: gx, z: gz, radius: 7.5 });

  const gazebo = new THREE.Group();
  gazebo.position.set(gx, gy, gz);

  const deckMat = new THREE.MeshStandardMaterial({ color: '#a8794d', roughness: 0.82 });
  const timberMat = new THREE.MeshStandardMaterial({ color: '#6b472f', roughness: 0.82 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#455794', roughness: 0.56 });
  const goldMat = new THREE.MeshStandardMaterial({
    color: '#ffd166',
    emissive: '#ffb703',
    emissiveIntensity: 0.3,
    roughness: 0.25,
    metalness: 0.65,
  });

  // Smooth circular lookout deck with subtle rim molding & rounded southern launch step
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.4, 0.55, 28), deckMat);
  deck.position.y = 0.22;
  deck.castShadow = true;
  deck.receiveShadow = true;
  gazebo.add(deck);

  const deckRim = new THREE.Mesh(new THREE.TorusGeometry(4.22, 0.1, 10, 28), timberMat);
  deckRim.rotation.x = Math.PI / 2;
  deckRim.position.y = 0.47;
  gazebo.add(deckRim);

  const stepShape = createRoundedRectShape(2.9, 1.25, 0.3);
  const stepGeom = new THREE.ExtrudeGeometry(stepShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 3,
  });
  stepGeom.rotateX(-Math.PI / 2);
  const stepSouth = new THREE.Mesh(stepGeom, deckMat);
  stepSouth.position.set(0, -0.02, 4.35);
  stepSouth.receiveShadow = true;
  gazebo.add(stepSouth);

  // 6 smooth turned perimeter pillars leaving wide southern (+Z) launch gap for gliding
  const pillarAngles = [
    Math.PI * 0.22,
    Math.PI * 0.52,
    Math.PI * 0.84,
    -Math.PI * 0.84,
    -Math.PI * 0.52,
    -Math.PI * 0.22,
  ];
  const pillarRadius = 3.55;
  const pillarGeom = new THREE.CylinderGeometry(0.16, 0.19, 3.8, 14);
  const pillarCapGeom = new THREE.CylinderGeometry(0.24, 0.18, 0.22, 14);
  const lanternOrbGeom = new THREE.SphereGeometry(0.21, 14, 10);

  for (const ang of pillarAngles) {
    const px = Math.sin(ang) * pillarRadius;
    const pz = Math.cos(ang) * pillarRadius;
    const pillar = new THREE.Mesh(pillarGeom, timberMat);
    pillar.position.set(px, 2.25, pz);
    pillar.castShadow = true;
    gazebo.add(pillar);

    const cap = new THREE.Mesh(pillarCapGeom, timberMat);
    cap.position.set(px, 4.05, pz);
    gazebo.add(cap);

    terrain.addCollider({ x: gx + px, z: gz + pz, radius: 0.38, height: 4.0 });

    // Hanging smooth glowing orb lanterns on front two pillars
    if (Math.abs(ang) < Math.PI * 0.3) {
      const lantern = new THREE.Mesh(lanternOrbGeom, lanternMaterial);
      lantern.position.set(px * 0.92, 3.55, pz * 0.92);
      gazebo.add(lantern);
    }
  }

  // Smooth curved circular railings along northern/side arcs (keep south launch open!)
  for (let i = 0; i < pillarAngles.length - 1; i++) {
    const a0 = pillarAngles[i];
    let a1 = pillarAngles[i + 1];
    if (a1 < a0) a1 += Math.PI * 2;
    const arcPts: THREE.Vector3[] = [];
    for (let s = 0; s <= 6; s++) {
      const a = THREE.MathUtils.lerp(a0, a1, s / 6);
      arcPts.push(new THREE.Vector3(Math.sin(a) * pillarRadius, 1.35, Math.cos(a) * pillarRadius));
    }
    const railCurve = new THREE.CatmullRomCurve3(arcPts);
    const rail = new THREE.Mesh(new THREE.TubeGeometry(railCurve, 14, 0.065, 8, false), timberMat);
    rail.castShadow = true;
    gazebo.add(rail);
  }

  // Smooth curved ogee observatory cupola roof + brass armillary finial
  const roofProfile: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const r = Math.max(0.01, 4.55 * Math.cos(t * Math.PI * 0.5) * (1 - 0.14 * Math.sin(t * Math.PI)));
    const y = Math.pow(t, 0.85) * 2.65;
    roofProfile.push(new THREE.Vector2(r, y));
  }
  const roof = new THREE.Mesh(new THREE.LatheGeometry(roofProfile, 28), roofMat);
  roof.position.y = 4.08;
  roof.castShadow = true;
  gazebo.add(roof);

  const roofEavesRing = new THREE.Mesh(new THREE.TorusGeometry(4.48, 0.11, 10, 28), timberMat);
  roofEavesRing.rotation.x = Math.PI / 2;
  roofEavesRing.position.y = 4.08;
  gazebo.add(roofEavesRing);

  const finialRing = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.06, 12, 28), goldMat);
  finialRing.position.y = 7.12;
  gazebo.add(finialRing);

  const finialStar = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), goldMat);
  finialStar.position.y = 7.12;
  gazebo.add(finialStar);

  // Smooth brass telescope aimed over the island
  const teleStand = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 1.25, 14), timberMat);
  teleStand.position.set(1.2, 1.1, 1.6);
  gazebo.add(teleStand);

  const teleTube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 1.4, 16), goldMat);
  teleTube.position.set(1.2, 1.75, 1.75);
  teleTube.rotation.x = Math.PI * 0.42;
  gazebo.add(teleTube);

  const teleLens = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.03, 10, 18), goldMat);
  teleLens.position.set(1.2, 1.93, 2.42);
  teleLens.rotation.x = -Math.PI * 0.08;
  gazebo.add(teleLens);

  scene.add(gazebo);

  return {
    name: 'Starlight Observatory',
    position: new THREE.Vector3(gx, gy + 0.5, gz),
    biome: 'hilltop',
  };
}

function populateFoliageAndTrees(
  scene: THREE.Scene,
  terrain: TerrainSystem,
  exclusions: ExclusionZone[],
  windTimeUniform: { value: number }
): void {
  const rand = createSeededRandom(77319);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  const barkTexDark = createProceduralBarkTexture('#6b4932', '#472e1e', false);
  const barkTexBirch = createProceduralBarkTexture('#ede7dc', '#6b655c', true);
  const barkTexPalm = createProceduralBarkTexture('#9c7856', '#705236', true);

  // 1. Pine Trees — smooth tapered trunks & layered overlapping high-segment evergreen puffs
  const pinePositions: Array<{ x: number; y: number; z: number; scale: number }> = [];
  for (let i = 0; i < 420 && pinePositions.length < 56; i++) {
    const x = -80 + rand() * 88;
    const z = -62 + rand() * 102;
    const biome = terrain.getBiomeAt(x, z);
    if (biome !== 'forest' && !(biome === 'hilltop' && Math.abs(x) > 16)) continue;
    const y = terrain.getHeightAt(x, z);
    if (y < 2.6 || isNearRampOrSpawn(x, z, 1.5)) continue;
    if (isInsideExclusions(x, z, exclusions, 2.2)) continue;

    const scale = 0.85 + rand() * 0.65;
    pinePositions.push({ x, y, z, scale });
    exclusions.push({ x, z, radius: 2.3 * scale });
    terrain.addCollider({ x, z, radius: 0.55 * scale, height: 4.5 * scale });
  }

  const pineTrunkGeom = new THREE.CylinderGeometry(0.16, 0.36, 2.35, 14);
  pineTrunkGeom.translate(0, 1.05, 0);
  const pineTrunkMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: barkTexDark,
    roughness: 0.92,
    flatShading: false,
  });

  const pineLowerPuffs: PuffSpec[] = [
    { x: 0, y: 2.55, z: 0, rx: 1.52, ry: 1.15, rz: 1.52 },
    { x: 0.78, y: 2.38, z: 0.52, rx: 1.18, ry: 0.92, rz: 1.16 },
    { x: -0.82, y: 2.42, z: 0.44, rx: 1.15, ry: 0.9, rz: 1.15 },
    { x: 0.14, y: 2.4, z: -0.88, rx: 1.2, ry: 0.94, rz: 1.18 },
    { x: -0.62, y: 3.3, z: -0.32, rx: 1.14, ry: 0.98, rz: 1.14 },
    { x: 0.65, y: 3.25, z: -0.2, rx: 1.12, ry: 0.95, rz: 1.12 },
    { x: -0.05, y: 3.35, z: 0.64, rx: 1.16, ry: 0.98, rz: 1.16 },
  ];
  const pineLowerGeom = buildOrganicCanopyCluster(pineLowerPuffs, 14, 10);

  const pineUpperPuffs: PuffSpec[] = [
    { x: 0, y: 4.02, z: 0, rx: 1.2, ry: 1.04, rz: 1.2 },
    { x: 0.48, y: 3.92, z: 0.34, rx: 0.9, ry: 0.84, rz: 0.9 },
    { x: -0.48, y: 3.95, z: -0.28, rx: 0.9, ry: 0.84, rz: 0.9 },
    { x: 0, y: 4.82, z: 0, rx: 0.92, ry: 0.98, rz: 0.92 },
    { x: 0.08, y: 5.5, z: -0.06, rx: 0.58, ry: 0.74, rz: 0.58 },
  ];
  const pineUpperGeom = buildOrganicCanopyCluster(pineUpperPuffs, 14, 10);

  const pineCrownMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.8,
    flatShading: false,
  });
  applyWindSwayShader(pineCrownMat, windTimeUniform, 0.035, 1.35, 1.8);

  const pineTrunks = new THREE.InstancedMesh(pineTrunkGeom, pineTrunkMat, pinePositions.length);
  const pineLower = new THREE.InstancedMesh(pineLowerGeom, pineCrownMat, pinePositions.length);
  const pineUpper = new THREE.InstancedMesh(pineUpperGeom, pineCrownMat, pinePositions.length);
  pineTrunks.castShadow = true;
  pineLower.castShadow = true;
  pineUpper.castShadow = true;
  pineLower.receiveShadow = true;
  pineUpper.receiveShadow = true;

  const pineShades = ['#2f7a46', '#3a8c4e', '#2c6d45', '#449654'];
  for (let i = 0; i < pinePositions.length; i++) {
    const p = pinePositions[i];
    dummy.position.set(p.x, p.y - 0.15, p.z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    pineTrunks.setMatrixAt(i, dummy.matrix);
    pineLower.setMatrixAt(i, dummy.matrix);
    pineUpper.setMatrixAt(i, dummy.matrix);
    color.set(pineShades[i % pineShades.length]);
    pineLower.setColorAt(i, color);
    pineUpper.setColorAt(i, color.clone().offsetHSL(0.01, 0.02, 0.06));
  }
  pineTrunks.instanceMatrix.needsUpdate = true;
  pineLower.instanceMatrix.needsUpdate = true;
  pineUpper.instanceMatrix.needsUpdate = true;
  if (pineLower.instanceColor) pineLower.instanceColor.needsUpdate = true;
  if (pineUpper.instanceColor) pineUpper.instanceColor.needsUpdate = true;
  scene.add(pineTrunks, pineLower, pineUpper);

  // 2. Birch & Meadow Leafy Trees — smooth forked trunks & layered cloud-like canopies
  const birchPositions: Array<{ x: number; y: number; z: number; scale: number }> = [];
  for (let i = 0; i < 420 && birchPositions.length < 36; i++) {
    const x = -72 + rand() * 116;
    const z = -34 + rand() * 74;
    const biome = terrain.getBiomeAt(x, z);
    if (biome !== 'forest' && biome !== 'meadow') continue;
    const y = terrain.getHeightAt(x, z);
    if (y < 2.5 || isNearRampOrSpawn(x, z, 2.2)) continue;
    if (isInsideExclusions(x, z, exclusions, 2.6)) continue;

    const scale = 0.85 + rand() * 0.5;
    birchPositions.push({ x, y, z, scale });
    exclusions.push({ x, z, radius: 2.4 * scale });
    terrain.addCollider({ x, z, radius: 0.48 * scale, height: 4.0 * scale });
  }

  const mainTrunkPart = new THREE.CylinderGeometry(0.16, 0.28, 2.75, 14);
  mainTrunkPart.translate(0, 1.32, 0);
  const branchL = new THREE.CylinderGeometry(0.08, 0.13, 1.25, 10);
  branchL.rotateZ(0.48);
  branchL.translate(-0.32, 2.45, 0.1);
  const branchR = new THREE.CylinderGeometry(0.08, 0.13, 1.15, 10);
  branchR.rotateZ(-0.42);
  branchR.translate(0.28, 2.38, -0.08);
  const birchTrunkGeom = mergeBufferGeometries([
    { geom: mainTrunkPart },
    { geom: branchL },
    { geom: branchR },
  ]);
  mainTrunkPart.dispose();
  branchL.dispose();
  branchR.dispose();

  const birchTrunkMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: barkTexBirch,
    roughness: 0.88,
    flatShading: false,
  });

  const birchLeafGeom = buildOrganicCanopyCluster(
    [
      { x: 0, y: 3.72, z: 0, rx: 1.48, ry: 1.18, rz: 1.42 },
      { x: -0.95, y: 3.38, z: 0.42, rx: 1.05, ry: 0.9, rz: 1.05 },
      { x: 0.98, y: 3.45, z: -0.32, rx: 1.08, ry: 0.92, rz: 1.02 },
      { x: 0.15, y: 3.42, z: 0.92, rx: 1.02, ry: 0.88, rz: 1.02 },
      { x: -0.22, y: 3.45, z: -0.92, rx: 1.04, ry: 0.88, rz: 1.04 },
      { x: 0.12, y: 4.48, z: 0.08, rx: 1.02, ry: 0.85, rz: 1.0 },
    ],
    14,
    10
  );

  const birchLeafMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.78,
    flatShading: false,
  });
  applyWindSwayShader(birchLeafMat, windTimeUniform, 0.045, 1.5, 2.0);

  const birchTrunks = new THREE.InstancedMesh(birchTrunkGeom, birchTrunkMat, birchPositions.length);
  const birchLeaves = new THREE.InstancedMesh(birchLeafGeom, birchLeafMat, birchPositions.length);
  birchTrunks.castShadow = true;
  birchLeaves.castShadow = true;
  birchLeaves.receiveShadow = true;

  const birchShades = ['#73cc5a', '#89d667', '#60bd5e', '#a3de6a'];
  for (let i = 0; i < birchPositions.length; i++) {
    const p = birchPositions[i];
    dummy.position.set(p.x, p.y - 0.12, p.z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(p.scale, p.scale * (0.95 + rand() * 0.2), p.scale);
    dummy.updateMatrix();
    birchTrunks.setMatrixAt(i, dummy.matrix);
    birchLeaves.setMatrixAt(i, dummy.matrix);
    color.set(birchShades[i % birchShades.length]);
    birchLeaves.setColorAt(i, color);
  }
  birchTrunks.instanceMatrix.needsUpdate = true;
  birchLeaves.instanceMatrix.needsUpdate = true;
  if (birchLeaves.instanceColor) birchLeaves.instanceColor.needsUpdate = true;
  scene.add(birchTrunks, birchLeaves);

  // 3. Beach Palm Trees — smoothly curved trunks, coconuts & arching sculpted fronds
  const palmPositions: Array<{ x: number; y: number; z: number; scale: number; yaw: number }> = [];
  for (let i = 0; i < 420 && palmPositions.length < 18; i++) {
    const ang = rand() * Math.PI * 2;
    const rad = 52 + rand() * 40;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (terrain.getBiomeAt(x, z) !== 'beach') continue;
    const y = terrain.getHeightAt(x, z);
    if (y < 0.65 || y > 2.05) continue;
    if (isInsideExclusions(x, z, exclusions, 3.2)) continue;

    const scale = 0.9 + rand() * 0.45;
    palmPositions.push({ x, y, z, scale, yaw: rand() * Math.PI * 2 });
    exclusions.push({ x: x, z: z, radius: 2.8 });
    terrain.addCollider({ x, z, radius: 0.45 * scale, height: 4.5 * scale });
  }

  const palmTrunkMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: barkTexPalm,
    roughness: 0.9,
    flatShading: false,
  });
  const palmFrondMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.72,
    side: THREE.DoubleSide,
    flatShading: false,
  });
  applyWindSwayShader(palmFrondMat, windTimeUniform, 0.06, 1.8, 0.2);

  // Smooth tapered curved palm trunk
  const palmTrunkGeom = new THREE.CylinderGeometry(0.15, 0.28, 4.2, 14, 10);
  palmTrunkGeom.translate(0, 2.0, 0);
  const ptPos = palmTrunkGeom.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < ptPos.count; i++) {
    const y = ptPos.getY(i);
    const t = Math.max(0, y / 4.2);
    const bend = t * t * 0.48;
    ptPos.setX(i, ptPos.getX(i) + bend);
  }
  palmTrunkGeom.computeVertexNormals();

  const palmTrunks = new THREE.InstancedMesh(palmTrunkGeom, palmTrunkMat, palmPositions.length);
  palmTrunks.castShadow = true;

  // Smooth arching feathered palm frond blade with sunlit gradient
  const frondGeom = new THREE.PlaneGeometry(0.86, 2.55, 4, 10);
  frondGeom.rotateX(Math.PI / 2);
  frondGeom.translate(0, 0, 1.25);
  const fPos = frondGeom.getAttribute('position') as THREE.BufferAttribute;
  const fCols = new Float32Array(fPos.count * 3);
  const frondBaseCol = new THREE.Color('#3c9e52');
  const frondTipCol = new THREE.Color('#80d966');
  const tmpFCol = new THREE.Color();

  for (let i = 0; i < fPos.count; i++) {
    const x = fPos.getX(i);
    const z = fPos.getZ(i);
    const t = THREE.MathUtils.clamp(z / 2.55, 0, 1);
    const taper = Math.sin(Math.pow(t, 0.65) * Math.PI);
    const archY = Math.sin(t * Math.PI * 0.78) * 0.45 - t * t * 0.72;
    const vFold = -Math.abs(x) * 0.22;
    fPos.setXYZ(i, x * (0.25 + 0.85 * taper), archY + vFold, z);

    tmpFCol.copy(frondBaseCol).lerp(frondTipCol, t);
    fCols[i * 3] = tmpFCol.r;
    fCols[i * 3 + 1] = tmpFCol.g;
    fCols[i * 3 + 2] = tmpFCol.b;
  }
  frondGeom.setAttribute('color', new THREE.BufferAttribute(fCols, 3));
  frondGeom.computeVertexNormals();

  const frondsPerPalm = 6;
  const frondInst = new THREE.InstancedMesh(frondGeom, palmFrondMat, palmPositions.length * frondsPerPalm);
  frondInst.castShadow = true;

  const coconutGeom = new THREE.SphereGeometry(0.16, 10, 8);
  const coconutMat = new THREE.MeshStandardMaterial({ color: '#6b472b', roughness: 0.75 });
  const coconutInst = new THREE.InstancedMesh(coconutGeom, coconutMat, palmPositions.length * 3);

  let fIdx = 0;
  let cIdx = 0;
  for (let i = 0; i < palmPositions.length; i++) {
    const p = palmPositions[i];
    const leanX = Math.cos(p.yaw) * 0.1;
    const leanZ = Math.sin(p.yaw) * 0.1;
    dummy.position.set(p.x, p.y - 0.15, p.z);
    dummy.rotation.set(leanX, p.yaw, leanZ);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    palmTrunks.setMatrixAt(i, dummy.matrix);

    const topPos = new THREE.Vector3(0.48, 4.08, 0).applyMatrix4(dummy.matrix);
    for (let f = 0; f < frondsPerPalm; f++) {
      const fYaw = p.yaw + (f / frondsPerPalm) * Math.PI * 2;
      dummy.position.copy(topPos);
      dummy.rotation.set(-0.08 + (f % 2) * 0.14, fYaw, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      frondInst.setMatrixAt(fIdx++, dummy.matrix);
    }

    for (let c = 0; c < 3; c++) {
      const cAng = p.yaw + (c / 3) * Math.PI * 2;
      dummy.position.set(
        topPos.x + Math.cos(cAng) * 0.22 * p.scale,
        topPos.y - 0.18 * p.scale,
        topPos.z + Math.sin(cAng) * 0.22 * p.scale
      );
      dummy.rotation.set(0, cAng, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      coconutInst.setMatrixAt(cIdx++, dummy.matrix);
    }
  }
  palmTrunks.instanceMatrix.needsUpdate = true;
  frondInst.instanceMatrix.needsUpdate = true;
  coconutInst.instanceMatrix.needsUpdate = true;
  scene.add(palmTrunks, frondInst, coconutInst);

  // 4. Instanced Smooth Swaying Grass Tufts across Meadow, Forest, Crystal Grove, Hilltop
  const grassCount = 950;
  const grassGeom = createGrassTuftGeometry();
  const grassMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.88,
    side: THREE.DoubleSide,
    flatShading: false,
  });
  applyWindSwayShader(grassMat, windTimeUniform, 0.14, 2.2, 0.05);

  const grassInst = new THREE.InstancedMesh(grassGeom, grassMat, grassCount);
  grassInst.receiveShadow = true;

  let gIdx = 0;
  const gMeadow = new THREE.Color('#77d660');
  const gForest = new THREE.Color('#479c52');
  const gCrystal = new THREE.Color('#7b8cc4');
  const gHill = new THREE.Color('#7dc983');

  for (let attempt = 0; attempt < 2600 && gIdx < grassCount; attempt++) {
    const ang = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * 78;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const biome = terrain.getBiomeAt(x, z);
    if (biome === 'water' || biome === 'beach') continue;
    const y = terrain.getHeightAt(x, z);
    if (y < 2.25) continue;

    dummy.position.set(x, y - 0.03, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    const sc = 0.75 + rand() * 0.7;
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    grassInst.setMatrixAt(gIdx, dummy.matrix);

    if (biome === 'forest') color.copy(gForest);
    else if (biome === 'crystal_grove') color.copy(gCrystal);
    else if (biome === 'hilltop') color.copy(gHill);
    else color.copy(gMeadow);
    color.offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.06);
    grassInst.setColorAt(gIdx, color);
    gIdx++;
  }
  grassInst.count = gIdx;
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  scene.add(grassInst);

  // 5. Instanced Smooth 5-Petal Wildflowers
  const flowerCount = 400;
  const stemPart = new THREE.CylinderGeometry(0.022, 0.03, 0.34, 8);
  stemPart.translate(0, 0.16, 0);
  const leafPartA = new THREE.SphereGeometry(0.055, 8, 6);
  leafPartA.scale(1.3, 0.25, 0.7);
  leafPartA.rotateZ(0.35);
  leafPartA.translate(0.05, 0.13, 0);
  const leafPartB = new THREE.SphereGeometry(0.05, 8, 6);
  leafPartB.scale(1.2, 0.25, 0.7);
  leafPartB.rotateZ(-0.35);
  leafPartB.translate(-0.045, 0.17, 0.02);
  const flowerStemGeom = mergeBufferGeometries([
    { geom: stemPart },
    { geom: leafPartA },
    { geom: leafPartB },
  ]);
  stemPart.dispose();
  leafPartA.dispose();
  leafPartB.dispose();

  const flowerStemMat = new THREE.MeshStandardMaterial({
    color: '#58b352',
    roughness: 0.86,
    flatShading: false,
  });
  applyWindSwayShader(flowerStemMat, windTimeUniform, 0.14, 2.3, 0.04);

  // Smooth 5-petal blossom head + golden center dome
  const petalParts: Array<{ geom: THREE.BufferGeometry }> = [];
  for (let p = 0; p < 5; p++) {
    const a = (p / 5) * Math.PI * 2;
    const petal = new THREE.SphereGeometry(0.062, 8, 6);
    petal.scale(1.15, 0.32, 0.85);
    petal.rotateY(a);
    petal.translate(Math.cos(a) * 0.068, 0.34, Math.sin(a) * 0.068);
    petalParts.push({ geom: petal });
  }
  const flowerHeadGeom = mergeBufferGeometries(petalParts);
  for (const pp of petalParts) {
    pp.geom.dispose();
  }

  const flowerHeadMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.65,
    flatShading: false,
  });
  applyWindSwayShader(flowerHeadMat, windTimeUniform, 0.14, 2.3, 0.04);

  const flowerCenterGeom = new THREE.SphereGeometry(0.044, 8, 6);
  flowerCenterGeom.scale(1, 0.65, 1);
  flowerCenterGeom.translate(0, 0.352, 0);
  const flowerCenterMat = new THREE.MeshStandardMaterial({
    color: '#ffd954',
    roughness: 0.6,
    flatShading: false,
  });
  applyWindSwayShader(flowerCenterMat, windTimeUniform, 0.14, 2.3, 0.04);

  const flowerStems = new THREE.InstancedMesh(flowerStemGeom, flowerStemMat, flowerCount);
  const flowerHeads = new THREE.InstancedMesh(flowerHeadGeom, flowerHeadMat, flowerCount);
  const flowerCenters = new THREE.InstancedMesh(flowerCenterGeom, flowerCenterMat, flowerCount);
  const flowerPalette = ['#ff8fb1', '#ffe169', '#8be3ff', '#cda8ff', '#fff7e8'];

  let flIdx = 0;
  for (let attempt = 0; attempt < 1500 && flIdx < flowerCount; attempt++) {
    const ang = rand() * Math.PI * 2;
    const rad = 4 + Math.sqrt(rand()) * 70;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const biome = terrain.getBiomeAt(x, z);
    if (biome !== 'meadow' && biome !== 'hilltop' && biome !== 'crystal_grove') continue;
    const y = terrain.getHeightAt(x, z);
    if (y < 2.4) continue;

    dummy.position.set(x, y - 0.02, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    const sc = 0.8 + rand() * 0.65;
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    flowerStems.setMatrixAt(flIdx, dummy.matrix);
    flowerHeads.setMatrixAt(flIdx, dummy.matrix);
    flowerCenters.setMatrixAt(flIdx, dummy.matrix);

    const fCol =
      biome === 'crystal_grove'
        ? flowerPalette[3]
        : flowerPalette[flIdx % flowerPalette.length];
    color.set(fCol);
    flowerHeads.setColorAt(flIdx, color);
    flIdx++;
  }
  flowerStems.count = flIdx;
  flowerHeads.count = flIdx;
  flowerCenters.count = flIdx;
  flowerStems.instanceMatrix.needsUpdate = true;
  flowerHeads.instanceMatrix.needsUpdate = true;
  flowerCenters.instanceMatrix.needsUpdate = true;
  if (flowerHeads.instanceColor) flowerHeads.instanceColor.needsUpdate = true;
  scene.add(flowerStems, flowerHeads, flowerCenters);
}

export function populateWorld(
  scene: THREE.Scene,
  terrain: TerrainSystem
): BiomePopulationSystem {
  const exclusions: ExclusionZone[] = [];
  const windTimeUniform = { value: 0 };

  // Shared warm lantern material that illuminates cozily at dusk/night
  const lanternMaterial = new THREE.MeshStandardMaterial({
    color: '#ffe9a3',
    emissive: '#ffaa38',
    emissiveIntensity: 0.25,
    roughness: 0.28,
  });

  const mushroomGlowMat = new THREE.MeshStandardMaterial({
    color: '#ffe8d6',
    emissive: '#ff94c2',
    emissiveIntensity: 0.12,
    roughness: 0.48,
  });

  // Build hero landmarks per biome
  const cottageData = buildMeadowCottage(scene, terrain, exclusions);
  const windmillData = buildMeadowWindmill(scene, terrain, exclusions);
  const picnicLandmark = buildPicnicAndTrail(scene, terrain, exclusions, lanternMaterial);
  const forestLandmarks = buildForestLandmarks(
    scene,
    terrain,
    exclusions,
    lanternMaterial,
    mushroomGlowMat
  );
  const beachData = buildBeachLandmarks(scene, terrain, exclusions, lanternMaterial);
  const crystalData = buildCrystalGroveLandmarks(scene, terrain, exclusions);
  const hilltopLandmark = buildHilltopObservatory(scene, terrain, exclusions, lanternMaterial);

  // Populate instanced foliage, trees, grass & flowers around landmarks
  populateFoliageAndTrees(scene, terrain, exclusions, windTimeUniform);

  const landmarks: WorldLandmark[] = [
    { name: 'Cozy Cottage', position: cottageData.position, biome: 'meadow' },
    { name: 'Meadow Windmill', position: windmillData.position, biome: 'meadow' },
    picnicLandmark,
    ...forestLandmarks,
    ...beachData.landmarks,
    ...crystalData.landmarks,
    hilltopLandmark,
  ];

  return {
    landmarks,

    update(dt: number, time: number, timeOfDay: number): void {
      windTimeUniform.value = time;

      // Spin meadow windmill sails
      windmillData.rotor.rotation.z -= dt * 0.72;

      // Sweep lighthouse beacon beam
      beachData.lighthouseBeamPivot.rotation.y += dt * 0.68;

      // Gentle rising chimney smoke puffs
      for (const puff of cottageData.smokePuffs) {
        const cycle = (time * 0.26 + puff.phase) % 1;
        puff.mesh.position.set(
          cottageData.chimneyTop.x + Math.sin(cycle * 4.5 + puff.phase * 6) * 0.25,
          cottageData.chimneyTop.y + cycle * 3.4,
          cottageData.chimneyTop.z + cycle * 0.45
        );
        const s = 0.5 + cycle * 1.45;
        puff.mesh.scale.setScalar(s);
      }

      // Hovering glowing rune stones
      for (const rune of crystalData.floatingRunes) {
        rune.group.position.y = rune.baseY + Math.sin(time * 1.6 + rune.phase) * 0.28;
        rune.group.rotation.y += dt * 0.45;
        rune.ringMesh.rotation.z -= dt * 0.8;
      }

      // Smooth dusk/night glow ramp (0 at midday, 1 at twilight/midnight)
      const sunElev = Math.sin((timeOfDay - 0.25) * Math.PI * 2);
      const nightGlow = THREE.MathUtils.smoothstep(-sunElev, -0.2, 0.35);

      cottageData.windowMaterial.emissiveIntensity = 0.12 + nightGlow * 1.65;
      lanternMaterial.emissiveIntensity = 0.2 + nightGlow * 1.9;
      mushroomGlowMat.emissiveIntensity = 0.1 + nightGlow * 1.15;

      beachData.beaconCoreMaterial.emissiveIntensity = 0.55 + nightGlow * 1.9;
      beachData.beamMaterial.opacity = 0.04 + nightGlow * 0.22;

      const crystalPulse = 0.85 + 0.15 * Math.sin(time * 2.1);
      for (let i = 0; i < crystalData.crystalMaterials.length; i++) {
        crystalData.crystalMaterials[i].emissiveIntensity =
          (0.32 + nightGlow * 1.25) * crystalPulse;
      }
    },
  };
}
