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

function createGrassTuftGeometry(): THREE.BufferGeometry {
  // 3 crossed tapered blades merged manually into one lightweight geometry
  const positions: number[] = [];
  const normals: number[] = [];
  const bladeCount = 3;

  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI * 2 + 0.25;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const w = 0.085;
    const h = 0.42 + (b % 2) * 0.1;
    const lean = 0.12;

    const x0 = -cos * w;
    const z0 = -sin * w;
    const x1 = cos * w;
    const z1 = sin * w;
    const xt = -sin * lean;
    const zt = cos * lean;

    positions.push(x0, 0, z0, x1, 0, z1, xt, h, zt);
    positions.push(x1, 0, z1, x0, 0, z0, xt, h, zt);

    for (let k = 0; k < 6; k++) {
      normals.push(0, 1, 0);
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

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#9c958d', roughness: 0.9 });
  const plasterMat = new THREE.MeshStandardMaterial({ color: '#fff5e6', roughness: 0.85 });
  const timberMat = new THREE.MeshStandardMaterial({ color: '#7a5236', roughness: 0.85 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#e68c8a', roughness: 0.72 });
  const roofTrimMat = new THREE.MeshStandardMaterial({ color: '#b86870', roughness: 0.78 });
  const doorMat = new THREE.MeshStandardMaterial({ color: '#69b0a6', roughness: 0.75 });
  const windowMaterial = new THREE.MeshStandardMaterial({
    color: '#ffe599',
    emissive: '#ffaa33',
    emissiveIntensity: 0.15,
    roughness: 0.3,
  });

  // Stone foundation plinth embedded into terrain slope
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(5.8, 1.3, 4.8), stoneMat);
  plinth.position.y = -0.15;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  cottage.add(plinth);

  // Cream cottage walls
  const body = new THREE.Mesh(new THREE.BoxGeometry(5.2, 3.0, 4.2), plasterMat);
  body.position.y = 1.95;
  body.castShadow = true;
  body.receiveShadow = true;
  cottage.add(body);

  // Corner timber posts
  const postGeom = new THREE.BoxGeometry(0.24, 3.05, 0.24);
  const corners: Array<[number, number]> = [
    [-2.55, -2.05],
    [2.55, -2.05],
    [-2.55, 2.05],
    [2.55, 2.05],
  ];
  for (const [px, pz] of corners) {
    const post = new THREE.Mesh(postGeom, timberMat);
    post.position.set(px, 1.95, pz);
    post.castShadow = true;
    cottage.add(post);
  }

  // Pitched storybook roof (two angled eaves + gable infill)
  const roofLeft = new THREE.Mesh(new THREE.BoxGeometry(6.1, 0.26, 3.4), roofMat);
  roofLeft.position.set(0, 4.15, -1.22);
  roofLeft.rotation.x = Math.PI * 0.22;
  roofLeft.castShadow = true;
  cottage.add(roofLeft);

  const roofRight = new THREE.Mesh(new THREE.BoxGeometry(6.1, 0.26, 3.4), roofMat);
  roofRight.position.set(0, 4.15, 1.22);
  roofRight.rotation.x = -Math.PI * 0.22;
  roofRight.castShadow = true;
  cottage.add(roofRight);

  const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(6.25, 0.28, 0.34), roofTrimMat);
  ridgeBeam.position.set(0, 4.82, 0);
  ridgeBeam.castShadow = true;
  cottage.add(ridgeBeam);

  // Gable triangle prisms on left/right ends
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-2.1, 0);
  gableShape.lineTo(2.1, 0);
  gableShape.lineTo(0, 1.45);
  gableShape.closePath();
  const gableGeom = new THREE.ExtrudeGeometry(gableShape, { depth: 5.16, bevelEnabled: false });
  gableGeom.center();
  gableGeom.rotateY(Math.PI / 2);
  const gableMesh = new THREE.Mesh(gableGeom, plasterMat);
  gableMesh.position.set(0, 4.12, 0);
  gableMesh.castShadow = true;
  cottage.add(gableMesh);

  // Cozy front door + porch step
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.9, 0.16), doorMat);
  door.position.set(0, 1.4, 2.13);
  cottage.add(door);

  const porchAwning = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.15, 0.95), roofTrimMat);
  porchAwning.position.set(0, 2.55, 2.48);
  porchAwning.rotation.x = 0.22;
  porchAwning.castShadow = true;
  cottage.add(porchAwning);

  const porchStep = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.35, 0.9), stoneMat);
  porchStep.position.set(0, 0.45, 2.45);
  porchStep.receiveShadow = true;
  cottage.add(porchStep);

  // Warm glowing windows on front, back, and sides
  const winGeom = new THREE.BoxGeometry(0.85, 0.85, 0.14);
  const frameGeom = new THREE.BoxGeometry(1.02, 1.02, 0.1);
  const windowSpecs: Array<{ x: number; y: number; z: number; ry: number }> = [
    { x: -1.45, y: 2.0, z: 2.12, ry: 0 },
    { x: 1.45, y: 2.0, z: 2.12, ry: 0 },
    { x: -2.62, y: 2.05, z: 0, ry: Math.PI / 2 },
    { x: 2.62, y: 2.05, z: 0, ry: Math.PI / 2 },
    { x: 0, y: 2.1, z: -2.12, ry: 0 },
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

  // Stone chimney
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.75, 2.4, 0.75), stoneMat);
  chimney.position.set(-1.6, 4.6, -0.95);
  chimney.castShadow = true;
  cottage.add(chimney);

  scene.add(cottage);

  // Compute chimney top in world space for gentle stylized smoke puffs
  const chimneyTop = new THREE.Vector3(-1.6, 5.85, -0.95);
  cottage.updateMatrixWorld(true);
  chimneyTop.applyMatrix4(cottage.matrixWorld);

  const smokeMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 1,
    transparent: true,
    opacity: 0.45,
  });
  const smokeGeom = new THREE.IcosahedronGeometry(0.26, 1);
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

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#9c968d', roughness: 0.9 });
  const wallMat = new THREE.MeshStandardMaterial({ color: '#fff7e8', roughness: 0.85 });
  const capMat = new THREE.MeshStandardMaterial({ color: '#78b5db', roughness: 0.7 });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#85583a', roughness: 0.85 });
  const sailMat = new THREE.MeshStandardMaterial({ color: '#fff9eb', roughness: 0.8, side: THREE.DoubleSide });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.45, 1.5, 10), stoneMat);
  base.position.y = 0.25;
  base.castShadow = true;
  base.receiveShadow = true;
  mill.add(base);

  const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.05, 5.0, 10), wallMat);
  tower.position.y = 3.4;
  tower.castShadow = true;
  tower.receiveShadow = true;
  mill.add(tower);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.9, 2.1, 10), capMat);
  roof.position.y = 6.9;
  roof.castShadow = true;
  mill.add(roof);

  const rotor = new THREE.Group();
  rotor.position.set(0, 5.2, 1.65);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.55, 8), woodMat);
  hub.rotation.x = Math.PI / 2;
  rotor.add(hub);

  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI) / 2;

    const spar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.2, 0.14), woodMat);
    spar.position.y = 1.6;
    spar.castShadow = true;
    arm.add(spar);

    const sail = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 2.35), sailMat);
    sail.position.set(0.46, 1.95, 0.04);
    sail.rotation.y = 0.15;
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

  const clothA = new THREE.MeshStandardMaterial({ color: '#f2726f', roughness: 0.9 });
  const clothB = new THREE.MeshStandardMaterial({ color: '#fff5e4', roughness: 0.9 });
  const tileGeom = new THREE.BoxGeometry(0.55, 0.04, 0.55);
  for (let gx = 0; gx < 4; gx++) {
    for (let gz = 0; gz < 4; gz++) {
      const mat = (gx + gz) % 2 === 0 ? clothA : clothB;
      const tile = new THREE.Mesh(tileGeom, mat);
      tile.position.set((gx - 1.5) * 0.55, 0, (gz - 1.5) * 0.55);
      tile.receiveShadow = true;
      picnic.add(tile);
    }
  }

  // Wicker basket + cozy berry bowl
  const basketMat = new THREE.MeshStandardMaterial({ color: '#c48f5a', roughness: 0.85 });
  const basket = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.42, 0.48), basketMat);
  basket.position.set(-0.45, 0.23, -0.35);
  basket.rotation.y = 0.3;
  basket.castShadow = true;
  picnic.add(basket);

  const handle = new THREE.Mesh(
    new THREE.TorusGeometry(0.2, 0.035, 6, 12, Math.PI),
    basketMat
  );
  handle.position.set(-0.45, 0.43, -0.35);
  handle.rotation.y = 0.3;
  picnic.add(handle);

  const bowl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.12, 0.12, 10),
    new THREE.MeshStandardMaterial({ color: '#9be0d6', roughness: 0.4 })
  );
  bowl.position.set(0.35, 0.08, 0.25);
  picnic.add(bowl);

  scene.add(picnic);

  // Stepping stone trail winding from spawn toward pier & cottage/hilltop
  const stoneGeom = new THREE.CylinderGeometry(0.58, 0.68, 0.14, 7);
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#d4cab8', roughness: 0.92 });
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

  // Meadow wooden lantern posts
  const postMat = new THREE.MeshStandardMaterial({ color: '#6e4c36', roughness: 0.88 });
  const lanternCoords: Array<[number, number]> = [
    [3.6, 8.2],
    [-3.4, 21.0],
    [3.8, 35.0],
    [7.2, -1.2],
    [-4.2, -13.5],
  ];

  for (const [lx, lz] of lanternCoords) {
    const ly = terrain.getHeightAt(lx, lz);
    exclusions.push({ x: lx, z: lz, radius: 1.3 });
    terrain.addCollider({ x: lx, z: lz, radius: 0.35, height: 2.5 });

    const lp = new THREE.Group();
    lp.position.set(lx, ly, lz);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 2.3, 6), postMat);
    pole.position.y = 1.05;
    pole.castShadow = true;
    lp.add(pole);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.08, 0.08), postMat);
    arm.position.set(0.22, 2.15, 0);
    lp.add(arm);

    const bulb = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), lanternMaterial);
    bulb.position.set(0.42, 1.92, 0);
    lp.add(bulb);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.16, 6), postMat);
    cap.position.set(0.42, 2.09, 0);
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
  const woodMat = new THREE.MeshStandardMaterial({ color: '#785035', roughness: 0.88 });
  const ropeMat = new THREE.MeshStandardMaterial({ color: '#cbb186', roughness: 0.9 });

  // 1. Wooden Log Arch Bridge across mossy stream dip at (-36, 6)
  const bx = -36;
  const bz = 6;
  const leftEndY = terrain.getHeightAt(bx - 5.2, bz);
  const rightEndY = terrain.getHeightAt(bx + 5.2, bz);
  const bridgeBaseY = Math.max(leftEndY, rightEndY) - 0.15;
  exclusions.push({ x: bx, z: bz, radius: 7.5 });

  const bridge = new THREE.Group();
  bridge.position.set(bx, bridgeBaseY, bz);

  const plankGeom = new THREE.BoxGeometry(0.72, 0.18, 3.0);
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

  // Side railing posts & curved rope rails
  const postOffsets: Array<[number, number]> = [
    [-4.8, -1.35],
    [-4.8, 1.35],
    [0, -1.35],
    [0, 1.35],
    [4.8, -1.35],
    [4.8, 1.35],
  ];
  for (const [ox, oz] of postOffsets) {
    const u = ox / 10.2;
    const archY = Math.cos(u * Math.PI) * 1.15;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.45, 7), woodMat);
    post.position.set(ox, archY + 0.55, oz);
    post.castShadow = true;
    bridge.add(post);

    if (Math.abs(ox) > 4) {
      const lamp = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), lanternMaterial);
      lamp.position.set(ox, archY + 1.34, oz);
      bridge.add(lamp);
      terrain.addCollider({ x: bx + ox, z: bz + oz, radius: 0.35, height: 1.8 });
    }
  }

  for (const rz of [-1.35, 1.35]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.08, 0.08), ropeMat);
    rail.position.set(0, 1.42, rz);
    bridge.add(rail);
  }

  scene.add(bridge);

  // 2. Giant Spotted Fairy Mushrooms
  const stemMat = new THREE.MeshStandardMaterial({ color: '#f7eed7', roughness: 0.8 });
  const coralCapMat = new THREE.MeshStandardMaterial({ color: '#eb6c6a', roughness: 0.65 });
  const lavenderCapMat = new THREE.MeshStandardMaterial({ color: '#a87ce0', roughness: 0.65 });
  const spotMat = new THREE.MeshStandardMaterial({ color: '#fff8e8', roughness: 0.7 });

  const mushroomClusters: Array<{ x: number; z: number; scale: number; coral: boolean }> = [
    { x: -45, z: -10, scale: 1.35, coral: true },
    { x: -42.5, z: -12.2, scale: 0.95, coral: false },
    { x: -47.2, z: -8.2, scale: 1.05, coral: true },
    { x: -44.2, z: -7.5, scale: 0.75, coral: false },
    { x: -29, z: 17, scale: 1.25, coral: true },
    { x: -31, z: 19, scale: 0.85, coral: false },
    { x: -33, z: -16, scale: 1.15, coral: true },
  ];

  const spotGeom = new THREE.SphereGeometry(0.14, 6, 5);
  for (const mc of mushroomClusters) {
    const my = terrain.getHeightAt(mc.x, mc.z);
    exclusions.push({ x: mc.x, z: mc.z, radius: 2.2 * mc.scale });
    if (mc.scale > 0.9) {
      terrain.addCollider({ x: mc.x, z: mc.z, radius: 0.55 * mc.scale, height: 2.4 * mc.scale });
    }

    const mush = new THREE.Group();
    mush.position.set(mc.x, my, mc.z);
    mush.scale.setScalar(mc.scale);

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 1.55, 8), stemMat);
    stem.position.y = 0.7;
    stem.castShadow = true;
    mush.add(stem);

    const capMat = mc.coral ? coralCapMat : lavenderCapMat;
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(1.05, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      capMat
    );
    cap.position.y = 1.35;
    cap.scale.set(1, 0.75, 1);
    cap.castShadow = true;
    mush.add(cap);

    // Glowing under-gills at night
    const gills = new THREE.Mesh(new THREE.CircleGeometry(0.96, 12), mushroomGlowMat);
    gills.rotation.x = Math.PI / 2;
    gills.position.y = 1.36;
    mush.add(gills);

    // Cute cream cap spots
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

  // 3. Mossy Forest Boulders
  const rand = createSeededRandom(55102);
  const boulderGeom = new THREE.DodecahedronGeometry(1, 1);
  const boulderMat = new THREE.MeshStandardMaterial({
    color: '#738275',
    roughness: 0.92,
    flatShading: true,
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
    boulder.rotation.set(rand() * 0.5, rand() * Math.PI * 2, rand() * 0.5);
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
  const deckMat = new THREE.MeshStandardMaterial({ color: '#b58458', roughness: 0.85 });
  const pilingMat = new THREE.MeshStandardMaterial({ color: '#785234', roughness: 0.9 });

  const pier = new THREE.Group();
  pier.position.set(0, pierY, pierStartZ + pierLength * 0.5);
  exclusions.push({ x: 0, z: pierStartZ + 2, radius: 5.5 });

  // Deck planks
  const plankCount = 24;
  const plankGeom = new THREE.BoxGeometry(3.2, 0.14, 0.64);
  for (let i = 0; i < plankCount; i++) {
    const pz = -pierLength * 0.5 + (i + 0.5) * (pierLength / plankCount);
    const plank = new THREE.Mesh(plankGeom, deckMat);
    plank.position.set(0, 0, pz);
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

  // Pilings sinking into seabed + mooring bollards
  const pilingGeom = new THREE.CylinderGeometry(0.16, 0.18, 3.6, 7);
  for (let row = 0; row <= 4; row++) {
    const pz = -pierLength * 0.46 + (row / 4) * (pierLength * 0.92);
    for (const px of [-1.52, 1.52]) {
      const piling = new THREE.Mesh(pilingGeom, pilingMat);
      piling.position.set(px, -1.1, pz);
      piling.castShadow = true;
      pier.add(piling);
    }
  }

  // Tip lantern post on pier end
  const tipPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.0, 6), pilingMat);
  tipPost.position.set(1.42, 0.95, pierLength * 0.46);
  pier.add(tipPost);
  const tipLantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), lanternMaterial);
  tipLantern.position.set(1.42, 2.02, pierLength * 0.46);
  pier.add(tipLantern);
  terrain.addCollider({ x: 1.42, z: pierStartZ + pierLength * 0.96, radius: 0.35, height: 2.2 });

  scene.add(pier);

  // 2. Red-and-White Striped Lighthouse on SW sandy headland (-26, 53)
  const lhx = -26;
  const lhz = 53;
  const lhy = terrain.getHeightAt(lhx, lhz);
  exclusions.push({ x: lhx, z: lhz, radius: 5.5 });
  terrain.addCollider({ x: lhx, z: lhz, radius: 2.6, height: 12.0 });

  const lighthouse = new THREE.Group();
  lighthouse.position.set(lhx, lhy, lhz);

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#9c938a', roughness: 0.9 });
  const redMat = new THREE.MeshStandardMaterial({ color: '#e85a4f', roughness: 0.65 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#fff8ec', roughness: 0.7 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: '#39414d', roughness: 0.5, metalness: 0.3 });

  const lhPlinth = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.95, 1.6, 10), stoneMat);
  lhPlinth.position.y = 0.2;
  lhPlinth.castShadow = true;
  lhPlinth.receiveShadow = true;
  lighthouse.add(lhPlinth);

  // 5 alternating red & white tower segments
  const segCount = 5;
  const segHeight = 1.55;
  for (let i = 0; i < segCount; i++) {
    const rBot = 2.05 - i * 0.16;
    const rTop = 2.05 - (i + 1) * 0.16;
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBot, segHeight, 12),
      i % 2 === 0 ? whiteMat : redMat
    );
    seg.position.y = 1.7 + i * segHeight;
    seg.castShadow = true;
    seg.receiveShadow = true;
    lighthouse.add(seg);
  }

  // Gallery balcony
  const balconyY = 1.0 + segCount * segHeight;
  const balcony = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.45, 0.3, 12), darkMetalMat);
  balcony.position.y = balconyY;
  balcony.castShadow = true;
  lighthouse.add(balcony);

  // Glowing lantern room
  const beaconCoreMaterial = new THREE.MeshStandardMaterial({
    color: '#fff4c2',
    emissive: '#ffcf5c',
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });
  const lanternRoom = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 0.95, 1.35, 10),
    beaconCoreMaterial
  );
  lanternRoom.position.y = balconyY + 0.82;
  lighthouse.add(lanternRoom);

  const lhDome = new THREE.Mesh(new THREE.ConeGeometry(1.28, 1.35, 12), redMat);
  lhDome.position.y = balconyY + 2.15;
  lhDome.castShadow = true;
  lighthouse.add(lhDome);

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
  const beamGeom = new THREE.ConeGeometry(3.8, 22, 14, 1, true);
  beamGeom.translate(0, -11, 0);
  beamGeom.rotateX(Math.PI / 2);

  const beamA = new THREE.Mesh(beamGeom, beamMaterial);
  const beamB = new THREE.Mesh(beamGeom, beamMaterial);
  beamB.rotation.y = Math.PI;
  lighthouseBeamPivot.add(beamA, beamB);
  lighthouse.add(lighthouseBeamPivot);

  scene.add(lighthouse);

  // 3. Cozy Pastel Beach Umbrellas & Towels in Golden Cove
  const umbrellaSpots: Array<[number, number, string, string]> = [
    [11.5, zShore - 7.5, '#ff7b72', '#fff7e6'],
    [17.5, zShore - 5.5, '#59c9c0', '#fff7e6'],
    [-11.0, zShore - 6.5, '#ffb75e', '#fff7e6'],
    [22.5, zShore - 9.5, '#b18ce6', '#fff7e6'],
  ];
  const poleMat = new THREE.MeshStandardMaterial({ color: '#e8d7bd', roughness: 0.8 });

  for (const [ux, uz, colA, colB] of umbrellaSpots) {
    const uy = terrain.getHeightAt(ux, uz);
    if (uy < 0.3) continue;
    exclusions.push({ x: ux, z: uz, radius: 2.5 });
    terrain.addCollider({ x: ux, z: uz, radius: 0.3, height: 2.6 });

    const umb = new THREE.Group();
    umb.position.set(ux, uy, uz);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.35, 6), poleMat);
    pole.position.y = 1.1;
    pole.castShadow = true;
    umb.add(pole);

    const canopyGroup = new THREE.Group();
    canopyGroup.position.y = 2.15;
    canopyGroup.rotation.z = 0.14;
    const matA = new THREE.MeshStandardMaterial({ color: colA, roughness: 0.75 });
    const matB = new THREE.MeshStandardMaterial({ color: colB, roughness: 0.75 });
    for (let s = 0; s < 6; s++) {
      const wedge = new THREE.Mesh(
        new THREE.ConeGeometry(1.45, 0.55, 3, 1, false, (s * Math.PI) / 3, Math.PI / 3),
        s % 2 === 0 ? matA : matB
      );
      wedge.castShadow = true;
      canopyGroup.add(wedge);
    }
    umb.add(canopyGroup);

    // Beach towel
    const towel = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 0.04, 2.0),
      new THREE.MeshStandardMaterial({ color: colA, roughness: 0.9 })
    );
    towel.position.set(0.75, 0.04, 0.4);
    towel.rotation.y = rand() * 0.4;
    towel.receiveShadow = true;
    umb.add(towel);

    scene.add(umb);
  }

  // 4. Instanced Coastal Pebbles & Seashells
  const pebbleGeom = new THREE.DodecahedronGeometry(0.22, 0);
  const pebbleMat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
  const pebbleInst = new THREE.InstancedMesh(pebbleGeom, pebbleMat, 180);
  pebbleInst.receiveShadow = true;

  const shellGeom = new THREE.ConeGeometry(0.16, 0.24, 6);
  shellGeom.rotateX(Math.PI * 0.42);
  const shellMat = new THREE.MeshStandardMaterial({ roughness: 0.65 });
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
      dummy.rotation.set(rand(), rand() * Math.PI * 2, rand());
      const sc = 0.65 + rand() * 1.1;
      dummy.scale.set(sc * 1.2, sc * 0.55, sc);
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

  const tealCrystalMat = new THREE.MeshStandardMaterial({
    color: '#52f2e2',
    emissive: '#1cc7be',
    emissiveIntensity: 0.45,
    roughness: 0.15,
    metalness: 0.1,
    transparent: true,
    opacity: 0.88,
  });

  const amethystCrystalMat = new THREE.MeshStandardMaterial({
    color: '#c087ff',
    emissive: '#8d4ce6',
    emissiveIntensity: 0.45,
    roughness: 0.18,
    metalness: 0.1,
    transparent: true,
    opacity: 0.88,
  });

  const crystalMaterials = [tealCrystalMat, amethystCrystalMat];
  const crystalGeom = new THREE.CylinderGeometry(0.05, 0.55, 3.2, 6);
  crystalGeom.translate(0, 1.5, 0);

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

  // Ancient Mossy Stone Arches
  const archStoneMat = new THREE.MeshStandardMaterial({
    color: '#7d858c',
    roughness: 0.92,
    flatShading: true,
  });
  const mossCapMat = new THREE.MeshStandardMaterial({
    color: '#579c6d',
    roughness: 0.9,
  });

  const archSpecs: Array<{ x: number; z: number; rotY: number }> = [
    { x: 30, z: -3, rotY: 0.4 },
    { x: 43, z: 14, rotY: -0.65 },
  ];

  for (const arch of archSpecs) {
    const ay = terrain.getHeightAt(arch.x, arch.z);
    exclusions.push({ x: arch.x, z: arch.z, radius: 4.0 });

    const archGroup = new THREE.Group();
    archGroup.position.set(arch.x, ay, arch.z);
    archGroup.rotation.y = arch.rotY;

    const pillarOffset = 2.05;
    for (const side of [-1, 1]) {
      const px = side * pillarOffset;
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.95, 4.2, 0.95), archStoneMat);
      pillar.position.set(px, 1.85, 0);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      archGroup.add(pillar);

      const cos = Math.cos(arch.rotY);
      const sin = Math.sin(arch.rotY);
      const worldPx = arch.x + px * cos;
      const worldPz = arch.z - px * sin;
      terrain.addCollider({ x: worldPx, z: worldPz, radius: 0.72, height: 4.4 });
    }

    const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.85, 1.2), archStoneMat);
    lintel.position.set(0, 4.25, 0);
    lintel.castShadow = true;
    archGroup.add(lintel);

    const mossTop = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.24, 1.05), mossCapMat);
    mossTop.position.set(0, 4.72, 0);
    archGroup.add(mossTop);

    scene.add(archGroup);
  }

  // Floating glowing Rune Stones
  const runeStoneMat = new THREE.MeshStandardMaterial({
    color: '#696682',
    roughness: 0.78,
    flatShading: true,
  });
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

    const mono = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), runeStoneMat);
    mono.scale.set(0.75, 1.55, 0.75);
    mono.castShadow = true;
    group.add(mono);

    const ringMat = i % 2 === 0 ? tealCrystalMat : amethystCrystalMat;
    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.055, 6, 16), ringMat);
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

  const deckMat = new THREE.MeshStandardMaterial({ color: '#a8794d', roughness: 0.85 });
  const timberMat = new THREE.MeshStandardMaterial({ color: '#6b472f', roughness: 0.86 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#455794', roughness: 0.68 });
  const goldMat = new THREE.MeshStandardMaterial({
    color: '#ffd166',
    emissive: '#ffb703',
    emissiveIntensity: 0.3,
    roughness: 0.3,
    metalness: 0.55,
  });

  // Raised octagonal lookout deck (with step down to southern launch side!)
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.4, 0.55, 8), deckMat);
  deck.position.y = 0.22;
  deck.castShadow = true;
  deck.receiveShadow = true;
  gazebo.add(deck);

  const stepSouth = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.28, 1.3), deckMat);
  stepSouth.position.set(0, 0.1, 4.35);
  stepSouth.receiveShadow = true;
  gazebo.add(stepSouth);

  // 6 perimeter pillars leaving wide southern (+Z) launch gap for gliding
  const pillarAngles = [
    Math.PI * 0.22,
    Math.PI * 0.52,
    Math.PI * 0.84,
    -Math.PI * 0.84,
    -Math.PI * 0.52,
    -Math.PI * 0.22,
  ];
  const pillarRadius = 3.55;
  for (const ang of pillarAngles) {
    const px = Math.sin(ang) * pillarRadius;
    const pz = Math.cos(ang) * pillarRadius;
    // Wait: ang=0 is +Z (south), so wide opening around ang=0 (-0.22*PI..+0.22*PI)!
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 3.8, 7), timberMat);
    pillar.position.set(px, 2.25, pz);
    pillar.castShadow = true;
    gazebo.add(pillar);

    terrain.addCollider({ x: gx + px, z: gz + pz, radius: 0.38, height: 4.0 });

    // Hanging star lantern on front two pillars
    if (Math.abs(ang) < Math.PI * 0.3) {
      const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), lanternMaterial);
      lantern.position.set(px * 0.92, 3.55, pz * 0.92);
      gazebo.add(lantern);
    }
  }

  // Railings along northern/side arcs (keep south launch open!)
  for (let i = 0; i < pillarAngles.length - 1; i++) {
    const a0 = pillarAngles[i];
    const a1 = pillarAngles[i + 1];
    const x0 = Math.sin(a0) * pillarRadius;
    const z0 = Math.cos(a0) * pillarRadius;
    const x1 = Math.sin(a1) * pillarRadius;
    const z1 = Math.cos(a1) * pillarRadius;
    const midX = (x0 + x1) * 0.5;
    const midZ = (z0 + z1) * 0.5;
    const segLen = Math.hypot(x1 - x0, z1 - z0);
    const yaw = Math.atan2(x1 - x0, z1 - z0);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, segLen), timberMat);
    rail.position.set(midX, 1.35, midZ);
    rail.rotation.y = yaw;
    gazebo.add(rail);
  }

  // Starry observatory cupola roof + brass finial
  const roof = new THREE.Mesh(new THREE.ConeGeometry(4.5, 2.5, 8), roofMat);
  roof.position.y = 5.3;
  roof.castShadow = true;
  gazebo.add(roof);

  const finialRing = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.06, 6, 14), goldMat);
  finialRing.position.y = 6.95;
  gazebo.add(finialRing);

  const finialStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), goldMat);
  finialStar.position.y = 6.95;
  gazebo.add(finialStar);

  // Brass telescope aimed over the island
  const teleStand = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 1.25, 6), timberMat);
  teleStand.position.set(1.2, 1.1, 1.6);
  gazebo.add(teleStand);

  const teleTube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 1.4, 8), goldMat);
  teleTube.position.set(1.2, 1.75, 1.75);
  teleTube.rotation.x = Math.PI * 0.42;
  gazebo.add(teleTube);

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

  // 1. Pine Trees (Whispering Forest + scattered northern foothills)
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

  const pineTrunkGeom = new THREE.CylinderGeometry(0.2, 0.34, 2.2, 6);
  pineTrunkGeom.translate(0, 1.0, 0);
  const pineTrunkMat = new THREE.MeshStandardMaterial({ color: '#6b4932', roughness: 0.9 });

  const pineCrownGeom = new THREE.ConeGeometry(1.55, 3.6, 7);
  pineCrownGeom.translate(0, 3.6, 0);
  const pineCrownMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.85,
    flatShading: true,
  });
  applyWindSwayShader(pineCrownMat, windTimeUniform, 0.035, 1.35, 1.8);

  const pineCrownUpperGeom = new THREE.ConeGeometry(1.1, 2.7, 7);
  pineCrownUpperGeom.translate(0, 5.2, 0);

  const pineTrunks = new THREE.InstancedMesh(pineTrunkGeom, pineTrunkMat, pinePositions.length);
  const pineLower = new THREE.InstancedMesh(pineCrownGeom, pineCrownMat, pinePositions.length);
  const pineUpper = new THREE.InstancedMesh(pineCrownUpperGeom, pineCrownMat, pinePositions.length);
  pineTrunks.castShadow = true;
  pineLower.castShadow = true;
  pineUpper.castShadow = true;
  pineLower.receiveShadow = true;

  const pineShades = ['#2f7343', '#39854a', '#2a6642', '#428f4f'];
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
    pineUpper.setColorAt(i, color.clone().offsetHSL(0, 0, 0.04));
  }
  pineTrunks.instanceMatrix.needsUpdate = true;
  pineLower.instanceMatrix.needsUpdate = true;
  pineUpper.instanceMatrix.needsUpdate = true;
  if (pineLower.instanceColor) pineLower.instanceColor.needsUpdate = true;
  if (pineUpper.instanceColor) pineUpper.instanceColor.needsUpdate = true;
  scene.add(pineTrunks, pineLower, pineUpper);

  // 2. Birch & Meadow Leafy Trees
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

  const birchTrunkGeom = new THREE.CylinderGeometry(0.18, 0.27, 2.8, 7);
  birchTrunkGeom.translate(0, 1.3, 0);
  const birchTrunkMat = new THREE.MeshStandardMaterial({ color: '#ece6db', roughness: 0.85 });

  const birchLeafGeom = new THREE.IcosahedronGeometry(1.55, 1);
  birchLeafGeom.translate(0, 3.65, 0);
  const birchLeafMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.85,
    flatShading: true,
  });
  applyWindSwayShader(birchLeafMat, windTimeUniform, 0.045, 1.5, 2.0);

  const birchTrunks = new THREE.InstancedMesh(birchTrunkGeom, birchTrunkMat, birchPositions.length);
  const birchLeaves = new THREE.InstancedMesh(birchLeafGeom, birchLeafMat, birchPositions.length);
  birchTrunks.castShadow = true;
  birchLeaves.castShadow = true;
  birchLeaves.receiveShadow = true;

  const birchShades = ['#73c95b', '#87d466', '#5fb85c', '#a2db69'];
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

  // 3. Beach Palm Trees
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

  const palmTrunkMat = new THREE.MeshStandardMaterial({ color: '#9c7856', roughness: 0.9 });
  const palmFrondMat = new THREE.MeshStandardMaterial({
    color: '#5ec76a',
    roughness: 0.78,
    side: THREE.DoubleSide,
  });
  applyWindSwayShader(palmFrondMat, windTimeUniform, 0.06, 1.8, 0.2);

  const palmTrunkGeom = new THREE.CylinderGeometry(0.16, 0.28, 4.2, 6);
  palmTrunkGeom.translate(0, 2.0, 0);
  const palmTrunks = new THREE.InstancedMesh(palmTrunkGeom, palmTrunkMat, palmPositions.length);
  palmTrunks.castShadow = true;

  const frondGeom = new THREE.ConeGeometry(0.5, 2.4, 4);
  frondGeom.rotateX(Math.PI * 0.42);
  frondGeom.translate(0, 0, 1.0);
  const frondInst = new THREE.InstancedMesh(frondGeom, palmFrondMat, palmPositions.length * 5);
  frondInst.castShadow = true;

  let fIdx = 0;
  for (let i = 0; i < palmPositions.length; i++) {
    const p = palmPositions[i];
    const leanX = Math.cos(p.yaw) * 0.14;
    const leanZ = Math.sin(p.yaw) * 0.14;
    dummy.position.set(p.x, p.y - 0.15, p.z);
    dummy.rotation.set(leanX, p.yaw, leanZ);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    palmTrunks.setMatrixAt(i, dummy.matrix);

    const topPos = new THREE.Vector3(0, 4.05, 0).applyMatrix4(dummy.matrix);
    for (let f = 0; f < 5; f++) {
      const fYaw = p.yaw + (f / 5) * Math.PI * 2;
      dummy.position.copy(topPos);
      dummy.rotation.set(0.22, fYaw, 0);
      dummy.scale.set(p.scale * 0.9, p.scale * 0.4, p.scale);
      dummy.updateMatrix();
      frondInst.setMatrixAt(fIdx++, dummy.matrix);
    }
  }
  palmTrunks.instanceMatrix.needsUpdate = true;
  frondInst.instanceMatrix.needsUpdate = true;
  scene.add(palmTrunks, frondInst);

  // 4. Instanced Swaying Grass Tufts across Meadow, Forest, Crystal Grove, Hilltop
  const grassCount = 950;
  const grassGeom = createGrassTuftGeometry();
  const grassMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.9,
    side: THREE.DoubleSide,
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

  // 5. Instanced Wildflowers
  const flowerCount = 420;
  const flowerStemGeom = new THREE.CylinderGeometry(0.025, 0.03, 0.34, 4);
  flowerStemGeom.translate(0, 0.16, 0);
  const flowerStemMat = new THREE.MeshStandardMaterial({ color: '#58b352', roughness: 0.9 });
  applyWindSwayShader(flowerStemMat, windTimeUniform, 0.14, 2.3, 0.04);

  const flowerHeadGeom = new THREE.DodecahedronGeometry(0.11, 0);
  flowerHeadGeom.translate(0, 0.34, 0);
  const flowerHeadMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.75,
    flatShading: true,
  });
  applyWindSwayShader(flowerHeadMat, windTimeUniform, 0.14, 2.3, 0.04);

  const flowerStems = new THREE.InstancedMesh(flowerStemGeom, flowerStemMat, flowerCount);
  const flowerHeads = new THREE.InstancedMesh(flowerHeadGeom, flowerHeadMat, flowerCount);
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
  flowerStems.instanceMatrix.needsUpdate = true;
  flowerHeads.instanceMatrix.needsUpdate = true;
  if (flowerHeads.instanceColor) flowerHeads.instanceColor.needsUpdate = true;
  scene.add(flowerStems, flowerHeads);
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
    roughness: 0.3,
  });

  const mushroomGlowMat = new THREE.MeshStandardMaterial({
    color: '#ffe8d6',
    emissive: '#ff94c2',
    emissiveIntensity: 0.12,
    roughness: 0.5,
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
