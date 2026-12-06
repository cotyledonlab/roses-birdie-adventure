import * as THREE from 'three';
import type {
  BiomeId,
  CollectibleProgress,
  RoseVoiceSystem,
  SoundSystem,
  TerrainSystem,
} from '../types';

export interface LandmarkInfo {
  name: string;
  position: THREE.Vector3;
  biome: BiomeId;
}

export interface WildlifeAndCollectiblesHandle {
  update(
    dt: number,
    elapsedTime: number,
    timeOfDay: number,
    playerPos: THREE.Vector3,
    isWaving: boolean
  ): {
    progress: CollectibleProgress;
    newToast: string | null;
    justScored: boolean;
  };
  fireShot(origin: THREE.Vector3, direction: THREE.Vector3): void;
}

interface BirdSpeciesSpec {
  id: string;
  name: string;
  biome: BiomeId;
  bodyColor: number;
  breastColor: number;
  wingColor: number;
  wingTipColor: number;
  beakColor: number;
  beakTipColor?: number;
  legColor: number;
  crestColor?: number;
  hasCrest: boolean;
  hasFaceMask?: boolean;
  facePatchColor?: number;
  isHummingbird?: boolean;
  isSandpiper?: boolean;
  upturnedTail?: boolean;
  iridescentEmissive?: number;
  sparkleColor: number;
  scale: number;
}

type BirdState =
  | 'idle'
  | 'fluttering'
  | 'awaiting_catch'
  | 'celebrating'
  | 'befriended'
  | 'swoop_greet';

interface BirdEntity {
  species: BirdSpeciesSpec;
  group: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  leftWingPivot: THREE.Group;
  rightWingPivot: THREE.Group;
  tailPivot: THREE.Group;
  feetGroup: THREE.Group;
  leftEye: THREE.Mesh;
  rightEye: THREE.Mesh;
  haloGroup: THREE.Group;
  haloSphereMat: THREE.MeshBasicMaterial;
  haloRingMat: THREE.MeshBasicMaterial;
  haloRing: THREE.Mesh;
  homePos: THREE.Vector3;
  pos: THREE.Vector3;
  hopStartPos: THREE.Vector3;
  hopTargetPos: THREE.Vector3;
  flightStart: THREE.Vector3;
  flightEnd: THREE.Vector3;
  celebrateOrigin: THREE.Vector3;
  facingYaw: number;
  state: BirdState;
  hasFluttered: boolean;
  spotted: boolean;
  hopTimer: number;
  hopProgress: number;
  isHopping: boolean;
  peckTimer: number;
  headTiltTarget: number;
  headTiltTimer: number;
  blinkTimer: number;
  blinkProgress: number;
  chirpCooldown: number;
  waveCooldown: number;
  flightProgress: number;
  flightDuration: number;
  flightArcHeight: number;
  featherTrailTimer: number;
  celebrateProgress: number;
  celebrateStartAngle: number;
  celebrateTrailTimer: number;
  phase: number;
}

interface BunnyEntity {
  group: THREE.Group;
  leftEar: THREE.Mesh;
  rightEar: THREE.Mesh;
  homePos: THREE.Vector3;
  pos: THREE.Vector3;
  targetPos: THREE.Vector3;
  facingYaw: number;
  hopTimer: number;
  hopProgress: number;
  isHopping: boolean;
  excitedHopsRemaining: number;
  waveCooldown: number;
  boingTimer: number;
  boingOriginY: number;
}

interface DeerEntity {
  group: THREE.Group;
  neckPivot: THREE.Group;
  legs: THREE.Mesh[];
  homePos: THREE.Vector3;
  pos: THREE.Vector3;
  targetPos: THREE.Vector3;
  facingYaw: number;
  pauseTimer: number;
  walkPhase: number;
  waveCooldown: number;
  nodTimer: number;
  boingTimer: number;
  boingOriginY: number;
}

interface ButterflyEntity {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  center: THREE.Vector3;
  radiusX: number;
  radiusZ: number;
  speed: number;
  phase: number;
  hoverHeight: number;
}

interface SeagullEntity {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  center: THREE.Vector3;
  radius: number;
  altitude: number;
  speed: number;
  angle: number;
  flapPhase: number;
}

interface FeatherCollectible {
  group: THREE.Group;
  halo: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  basePos: THREE.Vector3;
  phase: number;
  colorHex: number;
  collected: boolean;
}

interface FloatingParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  velocity: THREE.Vector3;
  age: number;
  lifetime: number;
  kind: 'sparkle' | 'heart' | 'feather' | 'splash_ring';
  swayPhase: number;
}

const TOTAL_BIRDIES = 20;
const TOTAL_FEATHERS = 15;
const DISCOVERABLE_BIOMES: BiomeId[] = [
  'meadow',
  'forest',
  'beach',
  'crystal_grove',
  'hilltop',
];

const BIOME_TOASTS: Record<BiomeId, string> = {
  meadow: '🌼 Rose discovered Sunlit Meadow — look for Robins & Canaries!',
  forest: '🌿 Rose discovered Whispering Forest — listen for Bluebirds!',
  beach: '🏖️ Rose discovered Golden Cove Beach — spot Sandpipers & Puffins!',
  crystal_grove: '💎 Rose discovered Crystal Grove — find shimmering Hummingbirds!',
  hilltop: '⛰️ Rose discovered Starlight Hilltop — seek Starlight Finches & Cardinals!',
  water: '🌊 Splashing in Starlight Sea!',
};

const BIRD_SPECIES: Record<BiomeId, [BirdSpeciesSpec, BirdSpeciesSpec]> = {
  meadow: [
    {
      id: 'robin',
      name: 'Red-Breasted Robin',
      biome: 'meadow',
      bodyColor: 0x8b5638,
      breastColor: 0xf46036,
      wingColor: 0x73442b,
      wingTipColor: 0x543120,
      beakColor: 0xffb32c,
      legColor: 0xd98a4e,
      hasCrest: false,
      sparkleColor: 0xffa65c,
      scale: 1.08,
    },
    {
      id: 'canary',
      name: 'Sunny Canary',
      biome: 'meadow',
      bodyColor: 0xffe247,
      breastColor: 0xfff7a8,
      wingColor: 0xf5c41f,
      wingTipColor: 0xfff3ad,
      beakColor: 0xff9124,
      legColor: 0xeb9b54,
      crestColor: 0xffe96b,
      hasCrest: true,
      sparkleColor: 0xffe866,
      scale: 1.02,
    },
  ],
  forest: [
    {
      id: 'bluebird',
      name: 'Pastel Bluebird',
      biome: 'forest',
      bodyColor: 0x78b9f7,
      breastColor: 0xffa578,
      wingColor: 0x5c9ee3,
      wingTipColor: 0xe6f4ff,
      beakColor: 0xffb733,
      legColor: 0xb88663,
      hasCrest: false,
      sparkleColor: 0x9be7ff,
      scale: 1.05,
    },
    {
      id: 'wood_wren',
      name: 'Emerald Wood-Wren',
      biome: 'forest',
      bodyColor: 0x3ea66c,
      breastColor: 0xf7e7a6,
      wingColor: 0x2c8252,
      wingTipColor: 0x1e5c39,
      beakColor: 0xf2a738,
      legColor: 0xc29263,
      crestColor: 0x70d694,
      hasCrest: true,
      upturnedTail: true,
      sparkleColor: 0x7ff0a8,
      scale: 1.0,
    },
  ],
  beach: [
    {
      id: 'sandpiper',
      name: 'Cute Sandpiper',
      biome: 'beach',
      bodyColor: 0xd9b382,
      breastColor: 0xfff6e5,
      wingColor: 0xb88e5e,
      wingTipColor: 0x806040,
      beakColor: 0xe6843c,
      legColor: 0xe89c56,
      hasCrest: false,
      isSandpiper: true,
      sparkleColor: 0xffe099,
      scale: 1.04,
    },
    {
      id: 'mini_puffin',
      name: 'Striped Mini-Puffin',
      biome: 'beach',
      bodyColor: 0x2e333d,
      breastColor: 0xfcfaf5,
      wingColor: 0x232730,
      wingTipColor: 0x454d5c,
      beakColor: 0xff683b,
      beakTipColor: 0xffd13b,
      legColor: 0xff8c2b,
      hasCrest: false,
      facePatchColor: 0xfcfaf5,
      sparkleColor: 0xffa66b,
      scale: 1.1,
    },
  ],
  crystal_grove: [
    {
      id: 'lavender_hummingbird',
      name: 'Lavender Hummingbird',
      biome: 'crystal_grove',
      bodyColor: 0xb788ff,
      breastColor: 0xfcebff,
      wingColor: 0x9f6ef5,
      wingTipColor: 0xe5d1ff,
      beakColor: 0xffc65c,
      legColor: 0x806b99,
      hasCrest: false,
      isHummingbird: true,
      iridescentEmissive: 0x6f3fe8,
      sparkleColor: 0xd7a8ff,
      scale: 0.96,
    },
    {
      id: 'teal_hummingbird',
      name: 'Teal Hummingbird',
      biome: 'crystal_grove',
      bodyColor: 0x3ce0d6,
      breastColor: 0xe3fff9,
      wingColor: 0x24bdb3,
      wingTipColor: 0xaefcf6,
      beakColor: 0xffca66,
      legColor: 0x5c8582,
      hasCrest: false,
      isHummingbird: true,
      iridescentEmissive: 0x189c94,
      sparkleColor: 0x7cf7eb,
      scale: 0.96,
    },
  ],
  hilltop: [
    {
      id: 'starlight_finch',
      name: 'Golden Starlight Finch',
      biome: 'hilltop',
      bodyColor: 0xffc940,
      breastColor: 0xfff5bd,
      wingColor: 0xe8a825,
      wingTipColor: 0xfff2a6,
      beakColor: 0xff8c29,
      legColor: 0xd9924c,
      crestColor: 0xffe875,
      hasCrest: true,
      iridescentEmissive: 0xb37400,
      sparkleColor: 0xffe866,
      scale: 1.05,
    },
    {
      id: 'rose_cardinal',
      name: 'Rose Cardinal',
      biome: 'hilltop',
      bodyColor: 0xe84669,
      breastColor: 0xff85a1,
      wingColor: 0xc93252,
      wingTipColor: 0x9e213c,
      beakColor: 0xff9b29,
      legColor: 0x9e5e5e,
      crestColor: 0xeb385e,
      hasCrest: true,
      hasFaceMask: true,
      facePatchColor: 0x282026,
      sparkleColor: 0xff8fb1,
      scale: 1.1,
    },
  ],
  water: [
    {
      id: 'sandpiper_fallback',
      name: 'Cute Sandpiper',
      biome: 'beach',
      bodyColor: 0xd9b382,
      breastColor: 0xfff6e5,
      wingColor: 0xb88e5e,
      wingTipColor: 0x806040,
      beakColor: 0xe6843c,
      legColor: 0xe89c56,
      hasCrest: false,
      isSandpiper: true,
      sparkleColor: 0xffe099,
      scale: 1.04,
    },
    {
      id: 'robin_fallback',
      name: 'Red-Breasted Robin',
      biome: 'meadow',
      bodyColor: 0x8b5638,
      breastColor: 0xf46036,
      wingColor: 0x73442b,
      wingTipColor: 0x543120,
      beakColor: 0xffb32c,
      legColor: 0xd98a4e,
      hasCrest: false,
      sparkleColor: 0xffa65c,
      scale: 1.08,
    },
  ],
};

const FEATHER_PALETTE = [
  0xffe066, // warm gold
  0xff8fb1, // rose pink
  0x7ce8ff, // sky bluebird
  0xc79eff, // crystal lavender
  0x8ef5b4, // emerald mint
];

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function createHeartGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.14);
  shape.bezierCurveTo(0.22, 0.02, 0.22, 0.24, 0, 0.14);
  shape.bezierCurveTo(-0.22, 0.24, -0.22, 0.02, 0, -0.14);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 1,
  });
  geom.center();
  return geom;
}

function createFeatherVaneGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.22);
  shape.quadraticCurveTo(0.14, -0.05, 0.13, 0.18);
  shape.quadraticCurveTo(0.10, 0.30, 0.03, 0.36);
  // Cute small feather notch on upper right edge
  shape.lineTo(0.06, 0.27);
  shape.lineTo(0.015, 0.37);
  shape.quadraticCurveTo(0, 0.40, -0.02, 0.37);
  shape.quadraticCurveTo(-0.13, 0.22, -0.12, 0.02);
  shape.quadraticCurveTo(-0.10, -0.14, 0, -0.22);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 1,
  });
  geom.center();

  // Gently curve the feather along Z so it looks sculpted from every camera angle
  const posAttr = geom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const bend = y * y * 0.26;
    posAttr.setZ(i, z + bend);
  }
  posAttr.needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

function createFeatherQuillGeometry(): THREE.TubeGeometry {
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, -0.34, 0.03),
    new THREE.Vector3(0.015, 0.02, 0.0),
    new THREE.Vector3(-0.01, 0.34, 0.04)
  );
  return new THREE.TubeGeometry(curve, 10, 0.016, 6, false);
}

interface BirdSharedGeometries {
  body: THREE.SphereGeometry;
  breast: THREE.SphereGeometry;
  head: THREE.SphereGeometry;
  cheek: THREE.SphereGeometry;
  mask: THREE.SphereGeometry;
  crest: THREE.ConeGeometry;
  eye: THREE.SphereGeometry;
  glint: THREE.SphereGeometry;
  beakStd: THREE.ConeGeometry;
  beakLong: THREE.ConeGeometry;
  beakSlender: THREE.ConeGeometry;
  beakTip: THREE.ConeGeometry;
  wingMain: THREE.SphereGeometry;
  wingTip: THREE.SphereGeometry;
  tailFeather: THREE.BoxGeometry;
  legShort: THREE.CylinderGeometry;
  legTall: THREE.CylinderGeometry;
  toePad: THREE.BoxGeometry;
  haloSphere: THREE.SphereGeometry;
  haloRing: THREE.TorusGeometry;
  haloDot: THREE.OctahedronGeometry;
}

function createBirdSharedGeometries(): BirdSharedGeometries {
  return {
    body: new THREE.SphereGeometry(0.22, 12, 10),
    breast: new THREE.SphereGeometry(0.175, 10, 8),
    head: new THREE.SphereGeometry(0.165, 12, 10),
    cheek: new THREE.SphereGeometry(0.085, 8, 8),
    mask: new THREE.SphereGeometry(0.12, 10, 8),
    crest: new THREE.ConeGeometry(0.055, 0.16, 6),
    eye: new THREE.SphereGeometry(0.032, 8, 8),
    glint: new THREE.SphereGeometry(0.011, 6, 6),
    beakStd: new THREE.ConeGeometry(0.044, 0.13, 7),
    beakLong: new THREE.ConeGeometry(0.038, 0.18, 7),
    beakSlender: new THREE.ConeGeometry(0.024, 0.25, 7),
    beakTip: new THREE.ConeGeometry(0.032, 0.075, 7),
    wingMain: new THREE.SphereGeometry(0.135, 10, 8),
    wingTip: new THREE.SphereGeometry(0.088, 8, 6),
    tailFeather: new THREE.BoxGeometry(0.095, 0.024, 0.22),
    legShort: new THREE.CylinderGeometry(0.017, 0.015, 0.11, 6),
    legTall: new THREE.CylinderGeometry(0.017, 0.015, 0.17, 6),
    toePad: new THREE.BoxGeometry(0.068, 0.018, 0.088),
    haloSphere: new THREE.SphereGeometry(0.56, 12, 10),
    haloRing: new THREE.TorusGeometry(0.42, 0.015, 6, 20),
    haloDot: new THREE.OctahedronGeometry(0.052, 0),
  };
}

function buildBirdieMesh(
  spec: BirdSpeciesSpec,
  geos: BirdSharedGeometries
): {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  leftWingPivot: THREE.Group;
  rightWingPivot: THREE.Group;
  tailPivot: THREE.Group;
  feetGroup: THREE.Group;
  leftEye: THREE.Mesh;
  rightEye: THREE.Mesh;
  haloGroup: THREE.Group;
  haloSphereMat: THREE.MeshBasicMaterial;
  haloRingMat: THREE.MeshBasicMaterial;
  haloRing: THREE.Mesh;
} {
  const group = new THREE.Group();
  group.scale.setScalar(spec.scale);

  const isIridescent = spec.iridescentEmissive !== undefined;
  const bodyMat = new THREE.MeshStandardMaterial({
    color: spec.bodyColor,
    roughness: isIridescent ? 0.26 : 0.68,
    metalness: isIridescent ? 0.38 : 0.04,
    emissive: spec.iridescentEmissive ?? 0x000000,
    emissiveIntensity: isIridescent ? 0.24 : 0,
  });
  const breastMat = new THREE.MeshStandardMaterial({
    color: spec.breastColor,
    roughness: 0.72,
  });
  const wingMat = new THREE.MeshStandardMaterial({
    color: spec.wingColor,
    roughness: isIridescent ? 0.24 : 0.65,
    metalness: isIridescent ? 0.38 : 0.04,
    emissive: spec.iridescentEmissive ?? 0x000000,
    emissiveIntensity: isIridescent ? 0.2 : 0,
  });
  const wingTipMat = new THREE.MeshStandardMaterial({
    color: spec.wingTipColor,
    roughness: 0.62,
  });
  const beakMat = new THREE.MeshStandardMaterial({
    color: spec.beakColor,
    roughness: 0.4,
  });
  const legMat = new THREE.MeshStandardMaterial({
    color: spec.legColor,
    roughness: 0.65,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x1a1514,
    roughness: 0.12,
    metalness: 0.12,
  });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  // Little feet & legs anchored at y = 0
  const feetGroup = new THREE.Group();
  const legHeight = spec.isSandpiper ? 0.17 : 0.11;
  const legGeo = spec.isSandpiper ? geos.legTall : geos.legShort;
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(side * 0.085, legHeight * 0.5, 0.01);
    leg.castShadow = true;
    feetGroup.add(leg);

    const foot = new THREE.Mesh(geos.toePad, legMat);
    foot.position.set(side * 0.085, 0.01, 0.04);
    feetGroup.add(foot);
  }
  group.add(feetGroup);

  // Body pivot sits neatly above feet
  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, legHeight + 0.17, 0);
  group.add(bodyPivot);

  // Plump round body
  const body = new THREE.Mesh(geos.body, bodyMat);
  body.scale.set(0.95, 0.92, 1.2);
  body.castShadow = true;
  bodyPivot.add(body);

  // Soft protruding breast patch
  const breast = new THREE.Mesh(geos.breast, breastMat);
  breast.scale.set(0.94, 0.95, 0.85);
  breast.position.set(0, -0.025, 0.1);
  bodyPivot.add(breast);

  // Cute round head pivot
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.2, 0.16);
  bodyPivot.add(headPivot);

  const head = new THREE.Mesh(geos.head, bodyMat);
  head.scale.set(0.98, 0.96, 1.04);
  head.castShadow = true;
  headPivot.add(head);

  if (spec.facePatchColor !== undefined) {
    const patchMat = new THREE.MeshStandardMaterial({
      color: spec.facePatchColor,
      roughness: 0.72,
    });
    if (spec.hasFaceMask) {
      const mask = new THREE.Mesh(geos.mask, patchMat);
      mask.scale.set(0.88, 0.58, 0.68);
      mask.position.set(0, -0.01, 0.075);
      headPivot.add(mask);
    } else {
      for (const side of [-1, 1]) {
        const cheek = new THREE.Mesh(geos.cheek, patchMat);
        cheek.scale.set(0.7, 0.9, 0.85);
        cheek.position.set(side * 0.082, -0.015, 0.068);
        headPivot.add(cheek);
      }
    }
  }

  if (spec.hasCrest) {
    const crestMat = new THREE.MeshStandardMaterial({
      color: spec.crestColor ?? spec.bodyColor,
      roughness: 0.62,
    });
    const crest = new THREE.Mesh(geos.crest, crestMat);
    crest.position.set(0, 0.165, -0.025);
    crest.rotation.x = -0.36;
    if (spec.id === 'rose_cardinal') {
      crest.scale.set(1.1, 1.35, 1.1);
      crest.position.y = 0.18;
    }
    crest.castShadow = true;
    headPivot.add(crest);
  }

  // Blinking shiny dark eyes with tiny white sparkle glints
  const leftEye = new THREE.Mesh(geos.eye, eyeMat);
  leftEye.position.set(0.095, 0.032, 0.115);
  const leftGlint = new THREE.Mesh(geos.glint, glintMat);
  leftGlint.position.set(0.009, 0.01, 0.024);
  leftEye.add(leftGlint);

  const rightEye = new THREE.Mesh(geos.eye, eyeMat);
  rightEye.position.set(-0.095, 0.032, 0.115);
  const rightGlint = new THREE.Mesh(geos.glint, glintMat);
  rightGlint.position.set(-0.009, 0.01, 0.024);
  rightEye.add(rightGlint);

  headPivot.add(leftEye, rightEye);

  // Cute beak (slender for hummingbirds, longish for sandpipers, striped for puffins)
  const beakGeo = spec.isHummingbird
    ? geos.beakSlender
    : spec.isSandpiper
      ? geos.beakLong
      : geos.beakStd;
  const beakZ = spec.isHummingbird ? 0.25 : spec.isSandpiper ? 0.22 : 0.20;
  const beak = new THREE.Mesh(beakGeo, beakMat);
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, -0.014, beakZ);
  beak.castShadow = true;
  headPivot.add(beak);

  if (spec.beakTipColor !== undefined) {
    const tipMat = new THREE.MeshStandardMaterial({
      color: spec.beakTipColor,
      roughness: 0.4,
    });
    const beakTip = new THREE.Mesh(geos.beakTip, tipMat);
    beakTip.rotation.x = Math.PI / 2;
    beakTip.position.set(0, -0.014, beakZ + 0.045);
    headPivot.add(beakTip);
  }

  // Left (+X) & Right (-X) flapping wings pivoted at shoulders
  const leftWingPivot = new THREE.Group();
  leftWingPivot.position.set(0.185, 0.055, 0.01);
  const leftMain = new THREE.Mesh(geos.wingMain, wingMat);
  leftMain.scale.set(1.5, 0.27, 0.85);
  leftMain.position.set(0.15, 0, -0.02);
  leftMain.castShadow = true;
  const leftTip = new THREE.Mesh(geos.wingTip, wingTipMat);
  leftTip.scale.set(1.4, 0.22, 0.65);
  leftTip.position.set(0.28, -0.004, -0.055);
  leftWingPivot.add(leftMain, leftTip);

  const rightWingPivot = new THREE.Group();
  rightWingPivot.position.set(-0.185, 0.055, 0.01);
  const rightMain = new THREE.Mesh(geos.wingMain, wingMat);
  rightMain.scale.set(1.5, 0.27, 0.85);
  rightMain.position.set(-0.15, 0, -0.02);
  rightMain.castShadow = true;
  const rightTip = new THREE.Mesh(geos.wingTip, wingTipMat);
  rightTip.scale.set(1.4, 0.22, 0.65);
  rightTip.position.set(-0.28, -0.004, -0.055);
  rightWingPivot.add(rightMain, rightTip);

  bodyPivot.add(leftWingPivot, rightWingPivot);

  // Bobbing tail feathers pivoted at back
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.03, -0.22);
  const tailCenter = new THREE.Mesh(geos.tailFeather, wingTipMat);
  tailCenter.position.set(0, 0, -0.1);
  tailCenter.castShadow = true;
  const tailLeft = new THREE.Mesh(geos.tailFeather, wingMat);
  tailLeft.position.set(0.045, 0.003, -0.095);
  tailLeft.rotation.y = -0.22;
  const tailRight = new THREE.Mesh(geos.tailFeather, wingMat);
  tailRight.position.set(-0.045, 0.003, -0.095);
  tailRight.rotation.y = 0.22;
  tailPivot.add(tailCenter, tailLeft, tailRight);
  bodyPivot.add(tailPivot);

  // Subtle warm sparkle halo while unspotted so Rose can spot birdies easily
  const haloGroup = new THREE.Group();
  haloGroup.position.set(0, 0.34, 0);

  const haloSphereMat = new THREE.MeshBasicMaterial({
    color: spec.sparkleColor,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const haloSphere = new THREE.Mesh(geos.haloSphere, haloSphereMat);
  haloGroup.add(haloSphere);

  const haloRingMat = new THREE.MeshBasicMaterial({
    color: 0xffe885,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const haloRing = new THREE.Mesh(geos.haloRing, haloRingMat);
  haloRing.rotation.x = Math.PI * 0.42;
  for (let d = 0; d < 2; d++) {
    const dot = new THREE.Mesh(geos.haloDot, haloRingMat);
    const ang = d * Math.PI;
    dot.position.set(Math.cos(ang) * 0.42, Math.sin(ang) * 0.42, 0);
    haloRing.add(dot);
  }
  haloGroup.add(haloRing);
  group.add(haloGroup);

  return {
    group,
    bodyPivot,
    headPivot,
    leftWingPivot,
    rightWingPivot,
    tailPivot,
    feetGroup,
    leftEye,
    rightEye,
    haloGroup,
    haloSphereMat,
    haloRingMat,
    haloRing,
  };
}

function buildBunnyMesh(coatColor: number): {
  group: THREE.Group;
  leftEar: THREE.Mesh;
  rightEar: THREE.Mesh;
} {
  const group = new THREE.Group();
  const coatMat = new THREE.MeshStandardMaterial({
    color: coatColor,
    roughness: 0.78,
    flatShading: false,
  });
  const innerEarMat = new THREE.MeshStandardMaterial({
    color: 0xffb7c5,
    roughness: 0.65,
    flatShading: false,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    flatShading: false,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x221b18,
    roughness: 0.25,
    flatShading: false,
  });
  const noseMat = new THREE.MeshStandardMaterial({
    color: 0xff8fa3,
    roughness: 0.45,
    flatShading: false,
  });

  // Plump body
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.32, 24, 18), coatMat);
  body.scale.set(0.95, 0.85, 1.2);
  body.position.set(0, 0.3, 0);
  body.castShadow = true;
  group.add(body);

  // Cute round head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 22, 16), coatMat);
  head.position.set(0, 0.52, 0.26);
  head.castShadow = true;
  group.add(head);

  // Eyes & pink nose
  const eyeGeo = new THREE.SphereGeometry(0.032, 14, 12);
  const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
  leftEye.position.set(-0.095, 0.56, 0.43);
  const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
  rightEye.position.set(0.095, 0.56, 0.43);
  group.add(leftEye, rightEye);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.03, 14, 12), noseMat);
  nose.position.set(0, 0.5, 0.47);
  group.add(nose);

  // Perky ears
  const earGeo = new THREE.CapsuleGeometry(0.055, 0.24, 10, 16);
  const leftEar = new THREE.Mesh(earGeo, coatMat);
  leftEar.position.set(-0.1, 0.82, 0.22);
  leftEar.rotation.set(-0.18, 0, 0.22);
  leftEar.castShadow = true;

  const rightEar = new THREE.Mesh(earGeo, coatMat);
  rightEar.position.set(0.1, 0.82, 0.22);
  rightEar.rotation.set(-0.18, 0, -0.22);
  rightEar.castShadow = true;

  const innerGeo = new THREE.CapsuleGeometry(0.03, 0.16, 8, 14);
  const leftInner = new THREE.Mesh(innerGeo, innerEarMat);
  leftInner.position.set(0, 0, 0.035);
  leftEar.add(leftInner);

  const rightInner = new THREE.Mesh(innerGeo, innerEarMat);
  rightInner.position.set(0, 0, 0.035);
  rightEar.add(rightInner);

  group.add(leftEar, rightEar);

  // Cotton tail
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.11, 18, 14), tailMat);
  tail.position.set(0, 0.32, -0.37);
  tail.castShadow = true;
  group.add(tail);

  // Little paws
  const pawGeo = new THREE.SphereGeometry(0.08, 14, 12);
  const pawOffsets: Array<[number, number, number]> = [
    [-0.14, 0.08, 0.22],
    [0.14, 0.08, 0.22],
    [-0.16, 0.09, -0.18],
    [0.16, 0.09, -0.18],
  ];
  for (const [px, py, pz] of pawOffsets) {
    const paw = new THREE.Mesh(pawGeo, coatMat);
    paw.scale.set(1, 0.65, 1.3);
    paw.position.set(px, py, pz);
    group.add(paw);
  }

  return { group, leftEar, rightEar };
}

function buildDeerMesh(hasAntlers: boolean): {
  group: THREE.Group;
  neckPivot: THREE.Group;
  legs: THREE.Mesh[];
} {
  const group = new THREE.Group();
  const furMat = new THREE.MeshStandardMaterial({
    color: 0xb67b4b,
    roughness: 0.78,
    flatShading: false,
  });
  const creamMat = new THREE.MeshStandardMaterial({
    color: 0xf4e3cc,
    roughness: 0.8,
    flatShading: false,
  });
  const hoofMat = new THREE.MeshStandardMaterial({
    color: 0x3b281e,
    roughness: 0.65,
    flatShading: false,
  });
  const antlerMat = new THREE.MeshStandardMaterial({
    color: 0xd9c2a3,
    roughness: 0.7,
    flatShading: false,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x1e1815,
    roughness: 0.25,
    flatShading: false,
  });

  // Body
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.88, 14, 24), furMat);
  body.rotation.x = Math.PI / 2;
  body.position.set(0, 1.12, 0);
  body.castShadow = true;
  group.add(body);

  // Soft cream chest & belly accent
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.31, 20, 16), creamMat);
  chest.position.set(0, 1.05, 0.44);
  group.add(chest);

  // White tail
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 16), creamMat);
  tail.position.set(0, 1.24, -0.68);
  tail.rotation.x = -0.6;
  group.add(tail);

  // 4 slender legs
  const legs: THREE.Mesh[] = [];
  const legGeo = new THREE.CylinderGeometry(0.065, 0.05, 0.96, 16);
  legGeo.translate(0, -0.48, 0);
  const legCoords: Array<[number, number, number]> = [
    [-0.19, 0.96, 0.42],
    [0.19, 0.96, 0.42],
    [-0.19, 0.96, -0.42],
    [0.19, 0.96, -0.42],
  ];
  for (const [lx, ly, lz] of legCoords) {
    const leg = new THREE.Mesh(legGeo, furMat);
    leg.position.set(lx, ly, lz);
    leg.castShadow = true;
    const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.1, 16), hoofMat);
    hoof.position.set(0, -0.94, 0);
    leg.add(hoof);
    group.add(leg);
    legs.push(leg);
  }

  // Neck & head pivot
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 1.24, 0.5);
  group.add(neckPivot);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 0.65, 18), furMat);
  neck.position.set(0, 0.28, 0.08);
  neck.rotation.x = 0.28;
  neck.castShadow = true;
  neckPivot.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 22, 16), furMat);
  head.scale.set(0.92, 0.95, 1.25);
  head.position.set(0, 0.62, 0.22);
  head.castShadow = true;
  neckPivot.add(head);

  const snout = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 14), creamMat);
  snout.scale.set(0.9, 0.8, 1.2);
  snout.position.set(0, 0.56, 0.46);
  neckPivot.add(snout);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 12), hoofMat);
  nose.position.set(0, 0.59, 0.59);
  neckPivot.add(nose);

  const eyeGeo = new THREE.SphereGeometry(0.032, 14, 12);
  const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
  leftEye.position.set(-0.14, 0.67, 0.34);
  const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
  rightEye.position.set(0.14, 0.67, 0.34);
  neckPivot.add(leftEye, rightEye);

  // Ears
  const earGeo = new THREE.ConeGeometry(0.075, 0.26, 14);
  const leftEar = new THREE.Mesh(earGeo, furMat);
  leftEar.position.set(-0.18, 0.82, 0.15);
  leftEar.rotation.set(-0.2, 0, 0.65);
  const rightEar = new THREE.Mesh(earGeo, furMat);
  rightEar.position.set(0.18, 0.82, 0.15);
  rightEar.rotation.set(-0.2, 0, -0.65);
  neckPivot.add(leftEar, rightEar);

  if (hasAntlers) {
    const mainBranchGeo = new THREE.CylinderGeometry(0.024, 0.032, 0.48, 12);
    const tineGeo = new THREE.CylinderGeometry(0.016, 0.022, 0.24, 12);

    for (const side of [-1, 1]) {
      const main = new THREE.Mesh(mainBranchGeo, antlerMat);
      main.position.set(side * 0.15, 0.98, 0.18);
      main.rotation.set(-0.15, 0, -side * 0.38);
      main.castShadow = true;
      neckPivot.add(main);

      const tine = new THREE.Mesh(tineGeo, antlerMat);
      tine.position.set(side * 0.05, 0.08, 0.08);
      tine.rotation.set(0.55, 0, -side * 0.35);
      main.add(tine);
    }
  }

  return { group, neckPivot, legs };
}

function buildButterflyMesh(wingColor: number): {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
} {
  const group = new THREE.Group();
  const wingMat = new THREE.MeshStandardMaterial({
    color: wingColor,
    emissive: wingColor,
    emissiveIntensity: 0.25,
    side: THREE.DoubleSide,
    roughness: 0.4,
  });
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x3b3040, roughness: 0.7 });

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.14, 4, 6), bodyMat);
  body.rotation.x = Math.PI / 2;
  group.add(body);

  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.quadraticCurveTo(0.24, 0.22, 0.28, 0.04);
  wingShape.quadraticCurveTo(0.24, -0.18, 0, -0.06);
  const wingGeo = new THREE.ShapeGeometry(wingShape);
  wingGeo.rotateX(-Math.PI / 2);

  const leftWing = new THREE.Mesh(wingGeo, wingMat);
  leftWing.scale.x = -1;
  const rightWing = new THREE.Mesh(wingGeo, wingMat);
  group.add(leftWing, rightWing);

  return { group, leftWing, rightWing };
}

function buildSeagullMesh(): {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
} {
  const group = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xfafcff, roughness: 0.65 });
  const tipMat = new THREE.MeshStandardMaterial({ color: 0x3f4c59, roughness: 0.7 });
  const beakMat = new THREE.MeshStandardMaterial({ color: 0xffb833, roughness: 0.5 });

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.55, 6, 8), whiteMat);
  body.rotation.x = Math.PI / 2;
  group.add(body);

  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.22, 6), beakMat);
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, -0.01, 0.44);
  group.add(beak);

  const wingGeo = new THREE.BoxGeometry(0.95, 0.045, 0.28);
  wingGeo.translate(0.47, 0, 0);

  const rightWing = new THREE.Mesh(wingGeo, whiteMat);
  const rightTip = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.048, 0.24), tipMat);
  rightTip.position.set(0.95, 0, -0.02);
  rightWing.add(rightTip);

  const leftWing = new THREE.Mesh(wingGeo, whiteMat);
  leftWing.scale.x = -1;
  const leftTip = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.048, 0.24), tipMat);
  leftTip.position.set(0.95, 0, -0.02);
  leftWing.add(leftTip);

  group.add(leftWing, rightWing);
  return { group, leftWing, rightWing };
}

export function createWildlifeAndCollectibles(
  scene: THREE.Scene,
  terrain: TerrainSystem,
  sound: SoundSystem,
  landmarks: Array<{ name: string; position: THREE.Vector3; biome: BiomeId }>,
  roseVoice?: RoseVoiceSystem
): WildlifeAndCollectiblesHandle {
  const rand = createSeededRandom(421337);
  const root = new THREE.Group();
  root.name = 'wildlife_and_collectibles';
  scene.add(root);

  const toastQueue: string[] = [];
  const discoveredBiomes: BiomeId[] = [];
  let starsCollected = 0;
  let firefliesCollected = 0;
  let friendlyPets = 0;

  // Voice & chirp cooldowns so sound cues remain musical and never spammy
  let chaseVoiceCooldown = 0;
  let birdieVoiceCooldown = 0;
  let featherVoiceCooldown = 0;
  let giggleVoiceCooldown = 0;
  let globalChirpCooldown = 0;

  // Player spawn is at (0, z=4); keep initial spawns at least 7.5m away so nothing triggers on splash screen
  const SPAWN_X = 0;
  const SPAWN_Z = 4;

  function isClearOfColliders(x: number, z: number, margin: number): boolean {
    const colliders = terrain.getColliders();
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      const dist = Math.hypot(x - c.x, z - c.z);
      if (dist < c.radius + margin) return false;
    }
    return true;
  }

  function findPositionInBiomes(
    allowedBiomes: BiomeId[],
    existingPoints: THREE.Vector3[],
    minSpacing: number,
    minAboveWater = 0.55,
    minDistFromSpawn = 0
  ): THREE.Vector3 {
    const maxR = terrain.islandRadius * 0.92;
    const isTooClose = (x: number, z: number, spacing: number): boolean => {
      for (let i = 0; i < existingPoints.length; i++) {
        if (Math.hypot(x - existingPoints[i].x, z - existingPoints[i].z) < spacing) {
          return true;
        }
      }
      return false;
    };

    // Pass 1: island-wide sampling in requested biomes
    for (let attempt = 0; attempt < 360; attempt++) {
      const angle = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * maxR;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;

      if (minDistFromSpawn > 0 && Math.hypot(x - SPAWN_X, z - SPAWN_Z) < minDistFromSpawn) {
        continue;
      }

      const y = terrain.getHeightAt(x, z);
      if (y < terrain.waterLevel + minAboveWater) continue;

      const biome = terrain.getBiomeAt(x, z);
      if (!allowedBiomes.includes(biome)) continue;
      if (!isClearOfColliders(x, z, 1.3)) continue;
      if (isTooClose(x, z, minSpacing)) continue;

      return new THREE.Vector3(x, y, z);
    }

    // Pass 2: sample outward around matching biome landmarks with slightly tighter spacing
    const matchingLandmarks = landmarks.filter((l) => allowedBiomes.includes(l.biome));
    if (matchingLandmarks.length > 0) {
      for (let attempt = 0; attempt < 120; attempt++) {
        const lm = matchingLandmarks[attempt % matchingLandmarks.length];
        const angle = rand() * Math.PI * 2;
        const dist = 4.2 + rand() * 20.0;
        const x = lm.position.x + Math.cos(angle) * dist;
        const z = lm.position.z + Math.sin(angle) * dist;
        if (Math.hypot(x, z) > maxR) continue;
        if (minDistFromSpawn > 0 && Math.hypot(x - SPAWN_X, z - SPAWN_Z) < minDistFromSpawn) {
          continue;
        }
        const y = terrain.getHeightAt(x, z);
        if (y < terrain.waterLevel + minAboveWater) continue;
        if (!allowedBiomes.includes(terrain.getBiomeAt(x, z))) continue;
        if (!isClearOfColliders(x, z, 1.15)) continue;
        if (isTooClose(x, z, minSpacing * 0.65)) continue;
        return new THREE.Vector3(x, y, z);
      }
    }

    // Pass 3: relaxed spacing anywhere in matching biomes
    for (let attempt = 0; attempt < 260; attempt++) {
      const angle = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * maxR;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      if (minDistFromSpawn > 0 && Math.hypot(x - SPAWN_X, z - SPAWN_Z) < minDistFromSpawn) {
        continue;
      }
      const y = terrain.getHeightAt(x, z);
      if (y < terrain.waterLevel + minAboveWater) continue;
      if (!allowedBiomes.includes(terrain.getBiomeAt(x, z))) continue;
      if (!isClearOfColliders(x, z, 1.0)) continue;
      if (isTooClose(x, z, 4.0)) continue;
      return new THREE.Vector3(x, y, z);
    }

    // Final fallback: any valid land point on island
    for (let attempt = 0; attempt < 120; attempt++) {
      const angle = rand() * Math.PI * 2;
      const r = 8 + rand() * (maxR * 0.75);
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      if (minDistFromSpawn > 0 && Math.hypot(x - SPAWN_X, z - SPAWN_Z) < minDistFromSpawn) {
        continue;
      }
      const y = terrain.getHeightAt(x, z);
      if (y >= terrain.waterLevel + 0.45 && isClearOfColliders(x, z, 1.0)) {
        return new THREE.Vector3(x, y, z);
      }
    }

    const fx = (rand() - 0.5) * 18;
    const fz = -8 - rand() * 10;
    return new THREE.Vector3(
      fx,
      Math.max(terrain.getHeightAt(fx, fz), terrain.waterLevel + 0.55),
      fz
    );
  }

  function pickNearbyLandPoint(center: THREE.Vector3, maxRadius: number): THREE.Vector3 {
    for (let attempt = 0; attempt < 14; attempt++) {
      const ang = rand() * Math.PI * 2;
      const dist = 1.1 + rand() * maxRadius;
      const x = center.x + Math.cos(ang) * dist;
      const z = center.z + Math.sin(ang) * dist;
      if (Math.hypot(x, z) > terrain.islandRadius * 0.88) continue;
      const y = terrain.getHeightAt(x, z);
      if (y >= terrain.waterLevel + 0.55 && isClearOfColliders(x, z, 0.9)) {
        return new THREE.Vector3(x, y, z);
      }
    }
    return center.clone();
  }

  function pickSwoopDestination(birdPos: THREE.Vector3, playerPos: THREE.Vector3): THREE.Vector3 {
    const awayAngle = Math.atan2(birdPos.x - playerPos.x, birdPos.z - playerPos.z);
    const angleOffsets = [0, 0.35, -0.35, 0.75, -0.75, 1.2, -1.2, 1.75, -1.75, 2.35, -2.35];

    for (let i = 0; i < angleOffsets.length; i++) {
      const ang = awayAngle + angleOffsets[i];
      const dist = 5.3 + rand() * 2.5; // Playful 5.3–7.8m swoop
      const x = birdPos.x + Math.sin(ang) * dist;
      const z = birdPos.z + Math.cos(ang) * dist;
      if (Math.hypot(x, z) > terrain.islandRadius * 0.88) continue;
      const y = terrain.getHeightAt(x, z);
      if (y >= terrain.waterLevel + 0.55 && isClearOfColliders(x, z, 1.05)) {
        return new THREE.Vector3(x, y, z);
      }
    }

    // Fallback: any angle around birdie 5-8m away on valid land
    for (let attempt = 0; attempt < 24; attempt++) {
      const ang = rand() * Math.PI * 2;
      const dist = 5.0 + rand() * 3.0;
      const x = birdPos.x + Math.sin(ang) * dist;
      const z = birdPos.z + Math.cos(ang) * dist;
      if (Math.hypot(x, z) > terrain.islandRadius * 0.88) continue;
      const y = terrain.getHeightAt(x, z);
      if (y >= terrain.waterLevel + 0.55 && isClearOfColliders(x, z, 0.95)) {
        return new THREE.Vector3(x, y, z);
      }
    }

    return birdPos.clone();
  }

  // --- Floating particles (sparkles, pink hearts, drifting feather puffs, & water splash rings) ---
  const particles: FloatingParticle[] = [];
  const sparkleGeo = new THREE.OctahedronGeometry(0.11, 0);
  const heartGeo = createHeartGeometry();
  const featherParticleGeo = new THREE.PlaneGeometry(0.16, 0.08);
  const splashRingGeo = new THREE.RingGeometry(0.18, 0.34, 24);
  splashRingGeo.rotateX(-Math.PI / 2);

  function spawnSparkleBurst(origin: THREE.Vector3, colorHex: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(sparkleGeo, mat);
      mesh.position.copy(origin);
      const angle = rand() * Math.PI * 2;
      const speed = 1.6 + rand() * 2.7;
      const vel = new THREE.Vector3(
        Math.cos(angle) * speed,
        2.3 + rand() * 2.9,
        Math.sin(angle) * speed
      );
      root.add(mesh);
      particles.push({
        mesh,
        mat,
        velocity: vel,
        age: 0,
        lifetime: 0.72 + rand() * 0.45,
        kind: 'sparkle',
        swayPhase: rand() * Math.PI * 2,
      });
    }
  }

  function spawnHeartParticles(origin: THREE.Vector3, count: number): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xff6b9d : 0xff9ec4,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(heartGeo, mat);
      mesh.position.set(
        origin.x + (rand() - 0.5) * 0.65,
        origin.y + 0.75 + rand() * 0.35,
        origin.z + (rand() - 0.5) * 0.65
      );
      const vel = new THREE.Vector3(
        (rand() - 0.5) * 0.75,
        1.45 + rand() * 0.85,
        (rand() - 0.5) * 0.75
      );
      root.add(mesh);
      particles.push({
        mesh,
        mat,
        velocity: vel,
        age: 0,
        lifetime: 1.2 + rand() * 0.35,
        kind: 'heart',
        swayPhase: rand() * Math.PI * 2,
      });
    }
  }

  function spawnFeatherTrailParticle(origin: THREE.Vector3, colorHex: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(featherParticleGeo, mat);
    mesh.position.set(
      origin.x + (rand() - 0.5) * 0.25,
      origin.y + 0.2 + rand() * 0.15,
      origin.z + (rand() - 0.5) * 0.25
    );
    mesh.rotation.set(rand() * 0.8, rand() * Math.PI * 2, rand() * 0.6);
    root.add(mesh);
    particles.push({
      mesh,
      mat,
      velocity: new THREE.Vector3((rand() - 0.5) * 0.55, -0.35 + rand() * 0.2, (rand() - 0.5) * 0.55),
      age: 0,
      lifetime: 0.95 + rand() * 0.35,
      kind: 'feather',
      swayPhase: rand() * Math.PI * 2,
    });
  }

  function spawnWaterSplash(origin: THREE.Vector3): void {
    const surfacePos = new THREE.Vector3(origin.x, terrain.waterLevel + 0.06, origin.z);
    spawnSparkleBurst(surfacePos, 0x4de6ff, 10);
    spawnSparkleBurst(surfacePos, 0xf4fcff, 8);

    const ringColors = [0xffffff, 0x62ecff];
    for (let r = 0; r < ringColors.length; r++) {
      const mat = new THREE.MeshBasicMaterial({
        color: ringColors[r],
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(splashRingGeo, mat);
      mesh.position.set(origin.x, terrain.waterLevel + 0.05 + r * 0.015, origin.z);
      mesh.scale.setScalar(0.55 + r * 0.25);
      root.add(mesh);
      particles.push({
        mesh,
        mat,
        velocity: new THREE.Vector3(0, 0, 0),
        age: 0,
        lifetime: 0.65 + r * 0.2,
        kind: 'splash_ring',
        swayPhase: 0,
      });
    }
  }

  // --- 1. Twenty Distinct Stylized 3D Birdies (4 per biome across all 5 biomes) ---
  const birdSharedGeos = createBirdSharedGeometries();
  const birdies: BirdEntity[] = [];
  const birdPlacedPoints: THREE.Vector3[] = [];

  for (let bIdx = 0; bIdx < DISCOVERABLE_BIOMES.length; bIdx++) {
    const biome = DISCOVERABLE_BIOMES[bIdx];
    const [speciesA, speciesB] = BIRD_SPECIES[biome];
    const biomeLandmarks = landmarks.filter((l) => l.biome === biome);

    for (let slot = 0; slot < 4; slot++) {
      const spec = slot % 2 === 0 ? speciesA : speciesB;
      let pos: THREE.Vector3 | null = null;

      // Put the very first Meadow Robin in cozy sightline of Rose's starting trail (8.5-12.5m away)
      if (biome === 'meadow' && slot === 0) {
        for (let attempt = 0; attempt < 30; attempt++) {
          const ang = -Math.PI * 0.85 + (rand() - 0.5) * 1.1; // Forward into the meadow (-Z)
          const dist = 8.5 + rand() * 4.0;
          const bx = SPAWN_X + Math.sin(ang) * dist;
          const bz = SPAWN_Z + Math.cos(ang) * dist;
          const by = terrain.getHeightAt(bx, bz);
          if (
            by >= terrain.waterLevel + 0.55 &&
            terrain.getBiomeAt(bx, bz) === 'meadow' &&
            isClearOfColliders(bx, bz, 1.4)
          ) {
            pos = new THREE.Vector3(bx, by, bz);
            break;
          }
        }
      }

      // Otherwise try near one of this biome's landmarks first
      if (!pos && biomeLandmarks.length > 0) {
        const lm = biomeLandmarks[slot % biomeLandmarks.length];
        for (let attempt = 0; attempt < 28; attempt++) {
          const ang = rand() * Math.PI * 2;
          const dist = 4.6 + rand() * 8.4;
          const bx = lm.position.x + Math.cos(ang) * dist;
          const bz = lm.position.z + Math.sin(ang) * dist;
          if (Math.hypot(bx - SPAWN_X, bz - SPAWN_Z) < 8.0) continue;
          const by = terrain.getHeightAt(bx, bz);
          if (
            by >= terrain.waterLevel + 0.55 &&
            terrain.getBiomeAt(bx, bz) === biome &&
            isClearOfColliders(bx, bz, 1.4)
          ) {
            let tooClose = false;
            for (let p = 0; p < birdPlacedPoints.length; p++) {
              if (Math.hypot(bx - birdPlacedPoints[p].x, bz - birdPlacedPoints[p].z) < 9.0) {
                tooClose = true;
                break;
              }
            }
            if (!tooClose) {
              pos = new THREE.Vector3(bx, by, bz);
              break;
            }
          }
        }
      }

      if (!pos) {
        pos = findPositionInBiomes([biome], birdPlacedPoints, 9.0, 0.55, 8.0);
      }

      birdPlacedPoints.push(pos);

      const built = buildBirdieMesh(spec, birdSharedGeos);
      const startY = spec.isHummingbird ? pos.y + 0.72 : pos.y;
      built.group.position.set(pos.x, startY, pos.z);
      const initialYaw = rand() * Math.PI * 2;
      built.group.rotation.y = initialYaw;
      root.add(built.group);

      birdies.push({
        species: spec,
        group: built.group,
        bodyPivot: built.bodyPivot,
        headPivot: built.headPivot,
        leftWingPivot: built.leftWingPivot,
        rightWingPivot: built.rightWingPivot,
        tailPivot: built.tailPivot,
        feetGroup: built.feetGroup,
        leftEye: built.leftEye,
        rightEye: built.rightEye,
        haloGroup: built.haloGroup,
        haloSphereMat: built.haloSphereMat,
        haloRingMat: built.haloRingMat,
        haloRing: built.haloRing,
        homePos: pos.clone(),
        pos: new THREE.Vector3(pos.x, startY, pos.z),
        hopStartPos: pos.clone(),
        hopTargetPos: pos.clone(),
        flightStart: pos.clone(),
        flightEnd: pos.clone(),
        celebrateOrigin: pos.clone(),
        facingYaw: initialYaw,
        state: 'idle',
        hasFluttered: false,
        spotted: false,
        hopTimer: 0.6 + rand() * 1.8,
        hopProgress: 0,
        isHopping: false,
        peckTimer: 1.5 + rand() * 3.0,
        headTiltTarget: 0,
        headTiltTimer: 0.8 + rand() * 2.0,
        blinkTimer: 1.8 + rand() * 3.2,
        blinkProgress: 0,
        chirpCooldown: 0.5 + rand() * 1.5,
        waveCooldown: 0,
        flightProgress: 0,
        flightDuration: 1.15,
        flightArcHeight: 2.3,
        featherTrailTimer: 0,
        celebrateProgress: 0,
        celebrateStartAngle: 0,
        celebrateTrailTimer: 0,
        phase: rand() * Math.PI * 2,
      });
    }
  }

  // --- 2. Fifteen Sparkly Birdie Feathers across trails, beaches & birdie perches ---
  const feathers: FeatherCollectible[] = [];
  const featherVaneGeo = createFeatherVaneGeometry();
  const featherQuillGeo = createFeatherQuillGeometry();
  const featherHaloGeo = new THREE.SphereGeometry(0.54, 10, 8);
  const featherQuillMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    emissive: 0xffe484,
    emissiveIntensity: 0.5,
    roughness: 0.3,
  });
  const featherPlacedPoints: THREE.Vector3[] = [];

  for (let i = 0; i < TOTAL_FEATHERS; i++) {
    const colorHex = FEATHER_PALETTE[i % FEATHER_PALETTE.length];
    let groundPt: THREE.Vector3 | null = null;

    // First 6 feathers sit playfully along trails near birdie perches
    if (i < 6) {
      const anchorBird = birdies[(i * 3) % birdies.length];
      for (let attempt = 0; attempt < 22; attempt++) {
        const ang = rand() * Math.PI * 2;
        const dist = 4.2 + rand() * 3.8;
        const fx = anchorBird.homePos.x + Math.cos(ang) * dist;
        const fz = anchorBird.homePos.z + Math.sin(ang) * dist;
        if (Math.hypot(fx - SPAWN_X, fz - SPAWN_Z) < 7.5) continue;
        const fy = terrain.getHeightAt(fx, fz);
        if (fy >= terrain.waterLevel + 0.5 && isClearOfColliders(fx, fz, 1.1)) {
          let tooClose = false;
          for (let j = 0; j < featherPlacedPoints.length; j++) {
            if (Math.hypot(fx - featherPlacedPoints[j].x, fz - featherPlacedPoints[j].z) < 7.0) {
              tooClose = true;
              break;
            }
          }
          if (!tooClose) {
            groundPt = new THREE.Vector3(fx, fy, fz);
            break;
          }
        }
      }
    }

    if (!groundPt) {
      const preferredBiome = DISCOVERABLE_BIOMES[i % DISCOVERABLE_BIOMES.length];
      groundPt = findPositionInBiomes([preferredBiome], featherPlacedPoints, 8.0, 0.5, 7.5);
    }

    const basePos = new THREE.Vector3(
      groundPt.x,
      groundPt.y + 1.05 + rand() * 0.35,
      groundPt.z
    );
    featherPlacedPoints.push(basePos);

    const group = new THREE.Group();
    group.position.copy(basePos);

    const featherTiltGroup = new THREE.Group();
    featherTiltGroup.rotation.z = 0.28;
    const vaneMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.55,
      metalness: 0.22,
      roughness: 0.26,
      side: THREE.DoubleSide,
    });
    const vane = new THREE.Mesh(featherVaneGeo, vaneMat);
    vane.castShadow = true;
    const quill = new THREE.Mesh(featherQuillGeo, featherQuillMat);
    featherTiltGroup.add(vane, quill);
    group.add(featherTiltGroup);

    const haloMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(featherHaloGeo, haloMat);
    group.add(halo);

    root.add(group);
    feathers.push({
      group,
      halo,
      haloMat,
      basePos,
      phase: rand() * Math.PI * 2,
      colorHex,
      collected: false,
    });
  }

  // --- 3. Four Cute Hopping Bunnies (meadow / forest) ---
  const bunnies: BunnyEntity[] = [];
  const bunnyColors = [0xffffff, 0xfff3e0, 0xd8a47f, 0xfaf0e6];
  const bunnyPositions: THREE.Vector3[] = [];
  for (let i = 0; i < 4; i++) {
    const pos = findPositionInBiomes(['meadow', 'forest'], bunnyPositions, 8.5, 0.7, 7.5);
    bunnyPositions.push(pos);
    const { group, leftEar, rightEar } = buildBunnyMesh(bunnyColors[i % bunnyColors.length]);
    group.position.copy(pos);
    root.add(group);
    bunnies.push({
      group,
      leftEar,
      rightEar,
      homePos: pos.clone(),
      pos: pos.clone(),
      targetPos: pos.clone(),
      facingYaw: rand() * Math.PI * 2,
      hopTimer: 0.6 + rand() * 2.0,
      hopProgress: 0,
      isHopping: false,
      excitedHopsRemaining: 0,
      waveCooldown: 0,
      boingTimer: 0,
      boingOriginY: pos.y,
    });
  }

  // --- 4. Six Graceful Woodland Deer (meadow, forest & hilltop) ---
  const deerList: DeerEntity[] = [];
  const deerPositions: THREE.Vector3[] = [];
  const deerPreferredBiomes: BiomeId[][] = [
    ['meadow'],
    ['meadow', 'forest'],
    ['forest'],
    ['forest', 'hilltop'],
    ['hilltop'],
    ['meadow', 'forest', 'hilltop'],
  ];
  for (let i = 0; i < 6; i++) {
    const pos = findPositionInBiomes(
      deerPreferredBiomes[i % deerPreferredBiomes.length],
      deerPositions,
      11,
      0.8,
      8.5
    );
    deerPositions.push(pos);
    const { group, neckPivot, legs } = buildDeerMesh(i % 2 === 0);
    group.position.copy(pos);
    root.add(group);
    deerList.push({
      group,
      neckPivot,
      legs,
      homePos: pos.clone(),
      pos: pos.clone(),
      targetPos: pos.clone(),
      facingYaw: rand() * Math.PI * 2,
      pauseTimer: 1.0 + rand() * 2.5,
      walkPhase: rand() * Math.PI * 2,
      waveCooldown: 0,
      nodTimer: 0,
      boingTimer: 0,
      boingOriginY: pos.y,
    });
  }

  // --- 5. Ten Fluttering Pastel Butterflies ---
  const butterflies: ButterflyEntity[] = [];
  const butterflyColors = [0x9be7ff, 0xd7b3ff, 0xffc6a8, 0xfff29c, 0xa8f0c6, 0xffb3d9];
  const butterflyCenters: THREE.Vector3[] = [];
  for (let i = 0; i < 10; i++) {
    const center = findPositionInBiomes(
      ['meadow', 'forest', 'crystal_grove'],
      butterflyCenters,
      5.0,
      0.6
    );
    butterflyCenters.push(center);
    const { group, leftWing, rightWing } = buildButterflyMesh(
      butterflyColors[i % butterflyColors.length]
    );
    root.add(group);
    butterflies.push({
      group,
      leftWing,
      rightWing,
      center,
      radiusX: 1.6 + rand() * 2.2,
      radiusZ: 1.6 + rand() * 2.2,
      speed: 0.65 + rand() * 0.55,
      phase: rand() * Math.PI * 2,
      hoverHeight: 1.3 + rand() * 1.4,
    });
  }

  // --- 6. Six Soaring White Seagulls above Beach & Lighthouse ---
  const seagulls: SeagullEntity[] = [];
  const beachLandmark = landmarks.find(
    (l) => l.biome === 'beach' || l.name.toLowerCase().includes('lighthouse')
  );
  const gullCenter = beachLandmark
    ? beachLandmark.position.clone()
    : new THREE.Vector3(terrain.islandRadius * 0.58, 0, -terrain.islandRadius * 0.35);

  for (let i = 0; i < 6; i++) {
    const { group, leftWing, rightWing } = buildSeagullMesh();
    root.add(group);
    seagulls.push({
      group,
      leftWing,
      rightWing,
      center: gullCenter.clone(),
      radius: 14 + rand() * 14,
      altitude: terrain.waterLevel + 15 + rand() * 8,
      speed: 0.22 + rand() * 0.14,
      angle: (i / 6) * Math.PI * 2 + rand() * 0.4,
      flapPhase: rand() * Math.PI * 2,
    });
  }

  function befriendBirdie(bird: BirdEntity, playerPos: THREE.Vector3): void {
    if (bird.spotted) return;
    bird.spotted = true;
    bird.state = 'celebrating';
    bird.celebrateProgress = 0;
    bird.celebrateOrigin.copy(bird.pos);
    bird.celebrateStartAngle = Math.atan2(bird.pos.z - playerPos.z, bird.pos.x - playerPos.x);
    bird.celebrateTrailTimer = 0;
    bird.waveCooldown = 3.0;

    starsCollected++;
    friendlyPets++;
    sound.playCollectStar();

    if (birdieVoiceCooldown <= 0) {
      roseVoice?.speak('birdie');
      birdieVoiceCooldown = 1.0;
    }

    spawnHeartParticles(bird.pos, 6);
    spawnSparkleBurst(bird.pos, bird.species.sparkleColor, 10);
    spawnSparkleBurst(bird.pos, 0xffe066, 8);

    toastQueue.push(
      starsCollected === TOTAL_BIRDIES
        ? `🎉🌟 Rose spotted ALL ${TOTAL_BIRDIES} Birdies on Starlight Isle! 🐦✨`
        : `🐦 Rose found a ${bird.species.name}! (${starsCollected}/${TOTAL_BIRDIES})`
    );
  }

  interface CorkProjectile {
    mesh: THREE.Mesh;
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    age: number;
    bounces: number;
  }
  const corkProjectiles: CorkProjectile[] = [];
  const corkGeo = new THREE.SphereGeometry(0.14, 12, 10);
  const corkMat = new THREE.MeshStandardMaterial({
    color: 0xff5a5a,
    emissive: 0xff8844,
    emissiveIntensity: 0.35,
    roughness: 0.4,
  });

  const DEER_BOING_DURATION = 0.95;
  const BUNNY_BOING_DURATION = 0.85;

  return {
    fireShot(origin: THREE.Vector3, direction: THREE.Vector3): void {
      const mesh = new THREE.Mesh(corkGeo, corkMat);
      const pos = origin.clone();
      const vel = direction.clone().normalize().multiplyScalar(32);
      vel.y += 1.8;
      mesh.position.copy(pos);
      root.add(mesh);
      corkProjectiles.push({ mesh, pos, vel, age: 0, bounces: 0 });
    },

    update(
      dt: number,
      elapsedTime: number,
      timeOfDay: number,
      playerPos: THREE.Vector3,
      isWaving: boolean
    ) {
      const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);
      let justScored = false;
      const prevStarsCollected = starsCollected;

      if (chaseVoiceCooldown > 0) chaseVoiceCooldown = Math.max(0, chaseVoiceCooldown - safeDt);
      if (birdieVoiceCooldown > 0) birdieVoiceCooldown = Math.max(0, birdieVoiceCooldown - safeDt);
      if (featherVoiceCooldown > 0) featherVoiceCooldown = Math.max(0, featherVoiceCooldown - safeDt);
      if (giggleVoiceCooldown > 0) giggleVoiceCooldown = Math.max(0, giggleVoiceCooldown - safeDt);
      if (globalChirpCooldown > 0) globalChirpCooldown = Math.max(0, globalChirpCooldown - safeDt);

      // 0. Check biome discovery
      const playerBiome = terrain.getBiomeAt(playerPos.x, playerPos.z);
      if (
        DISCOVERABLE_BIOMES.includes(playerBiome) &&
        !discoveredBiomes.includes(playerBiome)
      ) {
        discoveredBiomes.push(playerBiome);
        toastQueue.push(BIOME_TOASTS[playerBiome]);
      }

      // 1. Update 20 Birdies (Idle Hopping, Curious Chirping, Playful Chase Swoops, & Befriending)
      for (let i = 0; i < birdies.length; i++) {
        const b = birdies[i];
        if (b.chirpCooldown > 0) b.chirpCooldown = Math.max(0, b.chirpCooldown - safeDt);
        if (b.waveCooldown > 0) b.waveCooldown = Math.max(0, b.waveCooldown - safeDt);

        const dxP = playerPos.x - b.pos.x;
        const dyP = playerPos.y - b.pos.y;
        const dzP = playerPos.z - b.pos.z;
        const horizDist = Math.hypot(dxP, dzP);
        const dist3D = Math.hypot(horizDist, dyP);
        const isHumming = Boolean(b.species.isHummingbird);

        // Eye blinking animation
        b.blinkTimer -= safeDt;
        if (b.blinkTimer <= 0 && b.blinkProgress <= 0) {
          b.blinkProgress = 1.0;
          b.blinkTimer = 2.4 + rand() * 3.4;
        }
        if (b.blinkProgress > 0) {
          b.blinkProgress = Math.max(0, b.blinkProgress - safeDt * 7.5);
          const eyeScaleY = 1 - Math.sin(b.blinkProgress * Math.PI) * 0.88;
          b.leftEye.scale.y = eyeScaleY;
          b.rightEye.scale.y = eyeScaleY;
        } else {
          b.leftEye.scale.y = 1;
          b.rightEye.scale.y = 1;
        }

        // Unspotted warm sparkle halo pulse (smoothly hides once spotted)
        if (!b.spotted) {
          const haloPulse = 0.92 + Math.sin(elapsedTime * 3.2 + b.phase) * 0.14;
          b.haloGroup.scale.setScalar(haloPulse);
          b.haloRing.rotation.z = elapsedTime * 1.4 + b.phase;
          b.haloSphereMat.opacity = 0.18 + Math.sin(elapsedTime * 2.8 + b.phase) * 0.06;
        } else if (b.haloGroup.visible) {
          const nextScale = b.haloGroup.scale.x - safeDt * 2.6;
          if (nextScale <= 0.02) {
            b.haloGroup.visible = false;
          } else {
            b.haloGroup.scale.setScalar(nextScale);
            b.haloSphereMat.opacity = Math.max(0, b.haloSphereMat.opacity - safeDt * 0.8);
            b.haloRingMat.opacity = Math.max(0, b.haloRingMat.opacity - safeDt * 1.2);
          }
        }

        // Instant wave-catch for any unspotted birdie within 7.5m
        if (!b.spotted && isWaving && horizDist < 7.5 && Math.abs(dyP) < 5.0) {
          befriendBirdie(b, playerPos);
        }

        if (b.state === 'idle' || b.state === 'awaiting_catch') {
          // Chirp to invite Rose when within 15m
          if (dist3D < 15.0 && b.chirpCooldown <= 0 && globalChirpCooldown <= 0) {
            sound.playAnimalChirp();
            b.chirpCooldown = 3.4 + rand() * 2.2;
            globalChirpCooldown = 1.1;
            b.headTiltTarget = (rand() > 0.5 ? 1 : -1) * 0.34;
          }

          // First close approach (< 4.0m): playful flutter-hop 5-8m away!
          if (!b.hasFluttered && horizDist < 4.0 && Math.abs(dyP) < 2.8) {
            b.hasFluttered = true;
            b.isHopping = false;
            b.state = 'fluttering';
            b.flightStart.copy(b.pos);
            const dest = pickSwoopDestination(b.pos, playerPos);
            const destY = isHumming ? dest.y + 0.78 : dest.y;
            b.flightEnd.set(dest.x, destY, dest.z);
            b.flightProgress = 0;
            b.flightDuration = 1.05 + rand() * 0.25;
            b.flightArcHeight = 2.0 + rand() * 0.65;
            b.featherTrailTimer = 0;
            b.facingYaw = Math.atan2(dest.x - b.pos.x, dest.z - b.pos.z);

            sound.playAnimalChirp();
            spawnFeatherTrailParticle(b.pos, b.species.sparkleColor);
            if (chaseVoiceCooldown <= 0) {
              roseVoice?.speak('chase');
              chaseVoiceCooldown = 4.0;
            }
            toastQueue.push(`🐦 Ooh! A ${b.species.name} fluttered away — chase it!`);
          } else if (
            b.state === 'awaiting_catch' &&
            !b.spotted &&
            horizDist < 2.3 &&
            Math.abs(dyP) < 2.6
          ) {
            // Rose chased down the birdie!
            befriendBirdie(b, playerPos);
          }
        }

        // State animation & motion update
        if (b.state === 'fluttering') {
          b.flightProgress += safeDt / b.flightDuration;
          const t = Math.min(1, b.flightProgress);
          const easeXZ = 1 - (1 - t) * (1 - t);
          const nx = THREE.MathUtils.lerp(b.flightStart.x, b.flightEnd.x, easeXZ);
          const nz = THREE.MathUtils.lerp(b.flightStart.z, b.flightEnd.z, easeXZ);
          const baseY = THREE.MathUtils.lerp(b.flightStart.y, b.flightEnd.y, t);
          const arcY = Math.sin(t * Math.PI) * b.flightArcHeight;
          b.pos.set(nx, baseY + arcY, nz);
          b.group.position.copy(b.pos);

          const yawDiff = shortestAngleDiff(b.facingYaw, Math.atan2(b.flightEnd.x - b.flightStart.x, b.flightEnd.z - b.flightStart.z));
          b.facingYaw += yawDiff * Math.min(1, safeDt * 12);
          b.group.rotation.y = b.facingYaw;

          // Rapid wing flaps & tucked feet
          const flap = Math.sin(elapsedTime * 34 + b.phase) * 0.95 + 0.15;
          b.leftWingPivot.rotation.z = flap;
          b.rightWingPivot.rotation.z = -flap;
          b.bodyPivot.rotation.x = THREE.MathUtils.lerp(0.18, -0.25, t);
          b.headPivot.rotation.z = THREE.MathUtils.lerp(b.headPivot.rotation.z, 0, safeDt * 8);
          b.feetGroup.position.y = 0.08;
          b.feetGroup.rotation.x = -0.55;
          b.tailPivot.rotation.x = 0.25 + Math.sin(elapsedTime * 18) * 0.15;

          // Shed floating feather sparkles along flight arc
          b.featherTrailTimer -= safeDt;
          if (b.featherTrailTimer <= 0) {
            b.featherTrailTimer = 0.085;
            spawnFeatherTrailParticle(b.pos, b.species.sparkleColor);
            if (rand() > 0.45) {
              spawnSparkleBurst(b.pos, 0xffe680, 1);
            }
          }

          if (t >= 1) {
            b.pos.copy(b.flightEnd);
            b.homePos.set(b.flightEnd.x, terrain.getHeightAt(b.flightEnd.x, b.flightEnd.z), b.flightEnd.z);
            b.state = 'awaiting_catch';
            b.hopTimer = 0.35;
            b.facingYaw = Math.atan2(playerPos.x - b.pos.x, playerPos.z - b.pos.z);
          }
        } else if (b.state === 'celebrating') {
          b.celebrateProgress += safeDt / 2.2;
          const p = Math.min(1, b.celebrateProgress);
          const angle = b.celebrateStartAngle + p * Math.PI * 4;
          const radius = 1.45 - Math.sin(p * Math.PI) * 0.3;
          const spiralX = playerPos.x + Math.cos(angle) * radius;
          const spiralZ = playerPos.z + Math.sin(angle) * radius;
          const spiralY = playerPos.y + 1.45 + Math.sin(p * Math.PI) * 1.15;

          let targetX = spiralX;
          let targetY = spiralY;
          let targetZ = spiralZ;
          const homeY = isHumming ? b.homePos.y + 0.72 : b.homePos.y;
          if (p < 0.22) {
            const blend = p / 0.22;
            const s = blend * blend * (3 - 2 * blend);
            targetX = THREE.MathUtils.lerp(b.celebrateOrigin.x, spiralX, s);
            targetY = THREE.MathUtils.lerp(b.celebrateOrigin.y, spiralY, s);
            targetZ = THREE.MathUtils.lerp(b.celebrateOrigin.z, spiralZ, s);
          } else if (p > 0.74) {
            const blend = (p - 0.74) / 0.26;
            const s = blend * blend * (3 - 2 * blend);
            targetX = THREE.MathUtils.lerp(spiralX, b.homePos.x, s);
            targetY = THREE.MathUtils.lerp(spiralY, homeY, s);
            targetZ = THREE.MathUtils.lerp(spiralZ, b.homePos.z, s);
          }

          const vx = targetX - b.pos.x;
          const vz = targetZ - b.pos.z;
          if (Math.hypot(vx, vz) > 0.002) {
            b.facingYaw = Math.atan2(vx, vz);
          }
          b.pos.set(targetX, targetY, targetZ);
          b.group.position.copy(b.pos);
          b.group.rotation.y = b.facingYaw;

          const flap = Math.sin(elapsedTime * 36 + b.phase) * 1.0;
          b.leftWingPivot.rotation.z = flap;
          b.rightWingPivot.rotation.z = -flap;
          b.bodyPivot.rotation.x = 0.14;
          b.feetGroup.position.y = 0.08;
          b.feetGroup.rotation.x = -0.5;
          b.tailPivot.rotation.x = 0.35 + Math.sin(elapsedTime * 16) * 0.2;

          b.celebrateTrailTimer -= safeDt;
          if (b.celebrateTrailTimer <= 0) {
            b.celebrateTrailTimer = 0.18;
            spawnSparkleBurst(b.pos, 0xffe066, 2);
            if (rand() > 0.5) spawnHeartParticles(b.pos, 1);
          }

          if (p >= 1) {
            b.pos.set(b.homePos.x, homeY, b.homePos.z);
            b.group.position.copy(b.pos);
            b.state = 'befriended';
            b.hopTimer = 0.8 + rand() * 1.4;
          }
        } else if (b.state === 'swoop_greet') {
          b.celebrateProgress += safeDt / 1.85;
          const p = Math.min(1, b.celebrateProgress);
          const greetYaw = Math.atan2(b.celebrateOrigin.x - playerPos.x, b.celebrateOrigin.z - playerPos.z);
          const orbitAngle = greetYaw + Math.sin(p * Math.PI) * 1.4;
          const greetX = playerPos.x + Math.sin(orbitAngle) * 1.85;
          const greetZ = playerPos.z + Math.cos(orbitAngle) * 1.85;
          const greetY = playerPos.y + 1.55 + Math.sin(p * Math.PI * 2) * 0.3;

          const homeY = isHumming ? b.homePos.y + 0.72 : b.homePos.y;
          let tx = greetX;
          let ty = greetY;
          let tz = greetZ;
          if (p < 0.3) {
            const s = p / 0.3;
            const smooth = s * s * (3 - 2 * s);
            tx = THREE.MathUtils.lerp(b.celebrateOrigin.x, greetX, smooth);
            ty = THREE.MathUtils.lerp(b.celebrateOrigin.y, greetY, smooth);
            tz = THREE.MathUtils.lerp(b.celebrateOrigin.z, greetZ, smooth);
          } else if (p > 0.65) {
            const s = (p - 0.65) / 0.35;
            const smooth = s * s * (3 - 2 * s);
            tx = THREE.MathUtils.lerp(greetX, b.homePos.x, smooth);
            ty = THREE.MathUtils.lerp(greetY, homeY, smooth);
            tz = THREE.MathUtils.lerp(greetZ, b.homePos.z, smooth);
          }

          const vx = tx - b.pos.x;
          const vz = tz - b.pos.z;
          if (Math.hypot(vx, vz) > 0.002) {
            b.facingYaw = Math.atan2(vx, vz);
          }
          b.pos.set(tx, ty, tz);
          b.group.position.copy(b.pos);
          b.group.rotation.y = b.facingYaw;

          const flap = Math.sin(elapsedTime * 34 + b.phase) * 0.95;
          b.leftWingPivot.rotation.z = flap;
          b.rightWingPivot.rotation.z = -flap;
          b.feetGroup.position.y = 0.08;
          b.feetGroup.rotation.x = -0.5;

          if (p >= 1) {
            b.pos.set(b.homePos.x, homeY, b.homePos.z);
            b.group.position.copy(b.pos);
            b.state = 'befriended';
            b.hopTimer = 1.0 + rand() * 1.5;
          }
        } else {
          // 'idle', 'awaiting_catch', or 'befriended'
          if (b.state === 'befriended' && isWaving && horizDist < 13.5 && b.waveCooldown <= 0) {
            b.waveCooldown = 6.0;
            b.state = 'swoop_greet';
            b.celebrateProgress = 0;
            b.celebrateOrigin.copy(b.pos);
            b.isHopping = false;
            sound.playAnimalChirp();
            spawnHeartParticles(b.pos, 3);
            continue;
          }

          if (isHumming) {
            // Hummingbirds gracefully hover and dart around their blossom/crystal patch
            const t = elapsedTime * 1.45 + b.phase;
            const hx = b.homePos.x + Math.sin(t) * 1.15;
            const hz = b.homePos.z + Math.cos(t * 1.35) * 1.15;
            const groundY = terrain.getHeightAt(hx, hz);
            const hy = groundY + 0.72 + Math.sin(elapsedTime * 4.2 + b.phase) * 0.18;

            const vx = hx - b.pos.x;
            const vz = hz - b.pos.z;
            if (horizDist < 7.0) {
              const targetYaw = Math.atan2(dxP, dzP);
              b.facingYaw += shortestAngleDiff(b.facingYaw, targetYaw) * Math.min(1, safeDt * 6);
            } else if (Math.hypot(vx, vz) > 0.002) {
              b.facingYaw += shortestAngleDiff(b.facingYaw, Math.atan2(vx, vz)) * Math.min(1, safeDt * 6);
            }

            b.pos.set(hx, hy, hz);
            b.group.position.copy(b.pos);
            b.group.rotation.y = b.facingYaw;

            const rapidFlap = Math.sin(elapsedTime * 46 + b.phase) * 0.85 + 0.2;
            b.leftWingPivot.rotation.z = rapidFlap;
            b.rightWingPivot.rotation.z = -rapidFlap;
            b.bodyPivot.rotation.x = 0.08;
            b.feetGroup.position.y = 0.06;
            b.feetGroup.rotation.x = -0.45;
            b.tailPivot.rotation.x = 0.2 + Math.sin(elapsedTime * 10 + b.phase) * 0.12;
          } else if (b.isHopping) {
            b.hopProgress += safeDt * 2.7;
            const t = Math.min(1, b.hopProgress);
            const nx = THREE.MathUtils.lerp(b.hopStartPos.x, b.hopTargetPos.x, t);
            const nz = THREE.MathUtils.lerp(b.hopStartPos.z, b.hopTargetPos.z, t);
            const groundY = terrain.getHeightAt(nx, nz);
            const hopArc = Math.sin(t * Math.PI) * 0.34;
            b.pos.set(nx, groundY + hopArc, nz);
            b.group.position.copy(b.pos);
            b.group.rotation.y = b.facingYaw;

            const hopFlap = Math.sin(t * Math.PI * 3) * 0.65 + 0.2;
            b.leftWingPivot.rotation.z = hopFlap;
            b.rightWingPivot.rotation.z = -hopFlap;
            b.bodyPivot.rotation.x = Math.cos(t * Math.PI) * 0.18;
            b.feetGroup.position.y = hopArc * 0.15;
            b.feetGroup.rotation.x = -hopArc * 0.8;
            b.tailPivot.rotation.x = (b.species.upturnedTail ? 0.55 : 0.2) + hopArc * 0.6;

            if (t >= 1) {
              b.pos.set(
                b.hopTargetPos.x,
                terrain.getHeightAt(b.hopTargetPos.x, b.hopTargetPos.z),
                b.hopTargetPos.z
              );
              b.group.position.copy(b.pos);
              b.isHopping = false;
              b.hopTimer =
                b.state === 'awaiting_catch' ? 0.65 + rand() * 0.9 : 1.0 + rand() * 2.0;
            }
          } else {
            // Standing on patch: curious head tilts, gentle pecking, and tail bobbing
            b.hopTimer -= safeDt;
            b.peckTimer -= safeDt;
            b.headTiltTimer -= safeDt;

            if (b.headTiltTimer <= 0) {
              b.headTiltTimer = 1.1 + rand() * 1.8;
              b.headTiltTarget = (rand() - 0.5) * 0.55;
            }
            b.headPivot.rotation.z = THREE.MathUtils.lerp(
              b.headPivot.rotation.z,
              b.headTiltTarget,
              safeDt * 6
            );

            // Look curiously toward Rose when she's nearby
            if (horizDist < 9.5) {
              const lookYaw = Math.atan2(dxP, dzP);
              b.facingYaw += shortestAngleDiff(b.facingYaw, lookYaw) * Math.min(1, safeDt * 4.5);
            }
            b.group.rotation.y = b.facingYaw;

            // Gentle pecking dip
            let peckPitch = 0;
            if (b.peckTimer <= 0) {
              const peckDur = 0.65;
              if (b.peckTimer > -peckDur) {
                const pt = -b.peckTimer / peckDur;
                peckPitch = Math.sin(pt * Math.PI * 2) * 0.42;
                if (peckPitch < 0) peckPitch = 0;
              } else {
                b.peckTimer = 2.0 + rand() * 3.5;
              }
            }
            b.bodyPivot.rotation.x = THREE.MathUtils.lerp(b.bodyPivot.rotation.x, peckPitch, safeDt * 14);
            b.feetGroup.position.y = 0;
            b.feetGroup.rotation.x = 0;

            // Folded wings with occasional tiny happy ruffle
            const wingFold = 0.08 + Math.max(0, Math.sin(elapsedTime * 5 + b.phase)) * 0.06;
            b.leftWingPivot.rotation.z = -wingFold;
            b.rightWingPivot.rotation.z = wingFold;

            // Bobbing tail
            const baseTail = b.species.upturnedTail ? 0.55 : 0.16;
            b.tailPivot.rotation.x = baseTail + Math.sin(elapsedTime * 5.2 + b.phase) * 0.14;
            b.tailPivot.rotation.y = Math.sin(elapsedTime * 3.1 + b.phase) * 0.08;

            if (b.hopTimer <= 0) {
              const hopRadius = b.state === 'awaiting_catch' ? 1.5 : 2.2;
              b.hopStartPos.copy(b.pos);
              b.hopTargetPos.copy(pickNearbyLandPoint(b.homePos, hopRadius));
              if (b.hopTargetPos.distanceToSquared(b.pos) > 0.04) {
                b.facingYaw = Math.atan2(
                  b.hopTargetPos.x - b.pos.x,
                  b.hopTargetPos.z - b.pos.z
                );
                b.isHopping = true;
                b.hopProgress = 0;
              } else {
                b.hopTimer = 1.0 + rand() * 1.4;
              }
            }
          }
        }
      }

      // 2. Update 15 Sparkly Birdie Feathers & Check Pickups
      const nightFactor = Math.max(
        0,
        Math.min(1, (Math.cos(timeOfDay * Math.PI * 2) + 1) * 0.5)
      );
      for (let i = 0; i < feathers.length; i++) {
        const f = feathers[i];
        if (f.collected) continue;

        const bob = Math.sin(elapsedTime * 2.2 + f.phase) * 0.2;
        const swayX = Math.sin(elapsedTime * 1.4 + f.phase) * 0.12;
        f.group.position.set(f.basePos.x + swayX, f.basePos.y + bob, f.basePos.z);
        f.group.rotation.y = elapsedTime * 1.5 + f.phase;
        const pulse = (0.9 + nightFactor * 0.32) * (0.9 + 0.14 * Math.sin(elapsedTime * 4.0 + f.phase));
        f.halo.scale.setScalar(pulse);
        f.haloMat.opacity = (0.26 + nightFactor * 0.25) * (0.85 + 0.15 * Math.sin(elapsedTime * 4.0 + f.phase));

        const fdx = playerPos.x - f.group.position.x;
        const fdy = playerPos.y + 0.75 - f.group.position.y;
        const fdz = playerPos.z - f.group.position.z;
        if (Math.hypot(fdx, fdy, fdz) < 2.2) {
          f.collected = true;
          f.group.visible = false;
          firefliesCollected++;
          sound.playCollectFirefly();
          if (featherVoiceCooldown <= 0) {
            roseVoice?.speak('feather');
            featherVoiceCooldown = 1.2;
          }
          spawnSparkleBurst(f.group.position, f.colorHex, 12);
          spawnSparkleBurst(f.group.position, 0xffe885, 6);
          toastQueue.push(
            firefliesCollected === TOTAL_FEATHERS
              ? `🪶✨ All ${TOTAL_FEATHERS} Sparkly Feathers Found!`
              : `🪶 Sparkly Feather! (${firefliesCollected}/${TOTAL_FEATHERS})`
          );
        }
      }

      // 3. Update 4 Hopping Bunnies
      for (let i = 0; i < bunnies.length; i++) {
        const b = bunnies[i];
        if (b.waveCooldown > 0) b.waveCooldown = Math.max(0, b.waveCooldown - safeDt);

        const distToPlayer = b.pos.distanceTo(playerPos);
        if (isWaving && distToPlayer < 6.0 && b.waveCooldown <= 0) {
          b.waveCooldown = 4.5;
          b.excitedHopsRemaining = 2;
          b.isHopping = true;
          b.hopProgress = 0;
          b.targetPos.copy(b.pos);
          b.facingYaw = Math.atan2(playerPos.x - b.pos.x, playerPos.z - b.pos.z);

          friendlyPets++;
          sound.playAnimalChirp();
          if (giggleVoiceCooldown <= 0) {
            roseVoice?.speak('giggle');
            giggleVoiceCooldown = 2.2;
          }
          spawnHeartParticles(b.pos, 4);
          toastQueue.push('🐰 Bunny loved your wave!');
        }

        if (b.boingTimer > 0) {
          b.boingTimer = Math.max(0, b.boingTimer - safeDt);
          const progress = 1 - b.boingTimer / BUNNY_BOING_DURATION;
          const jumpArc = Math.sin(progress * Math.PI) * 2.1;
          b.group.position.set(b.pos.x, b.boingOriginY + jumpArc, b.pos.z);
          b.group.rotation.y = b.facingYaw + progress * Math.PI * 2;
          const earFlap = Math.sin(progress * Math.PI * 5) * 0.65;
          b.leftEar.rotation.z = 0.22 + earFlap;
          b.rightEar.rotation.z = -0.22 - earFlap;
          if (b.boingTimer <= 0) {
            const groundY = terrain.getHeightAt(b.pos.x, b.pos.z);
            b.pos.y = groundY;
            b.group.position.set(b.pos.x, groundY, b.pos.z);
            b.group.rotation.y = b.facingYaw;
            b.hopProgress = 0;
          }
        } else if (b.excitedHopsRemaining > 0) {
          b.hopProgress += safeDt * 3.4;
          const jumpArc = Math.sin(Math.min(1, b.hopProgress) * Math.PI) * 0.85;
          const groundY = terrain.getHeightAt(b.pos.x, b.pos.z);
          b.group.position.set(b.pos.x, groundY + jumpArc, b.pos.z);
          b.group.rotation.y = b.facingYaw;
          b.leftEar.rotation.z = 0.22 + jumpArc * 0.35;
          b.rightEar.rotation.z = -0.22 - jumpArc * 0.35;

          if (b.hopProgress >= 1) {
            b.excitedHopsRemaining--;
            b.hopProgress = 0;
            if (b.excitedHopsRemaining === 0) {
              b.isHopping = false;
              b.hopTimer = 1.2;
            }
          }
        } else if (b.isHopping) {
          b.hopProgress += safeDt * 1.9;
          const t = Math.min(1, b.hopProgress);
          const nx = THREE.MathUtils.lerp(b.pos.x, b.targetPos.x, t);
          const nz = THREE.MathUtils.lerp(b.pos.z, b.targetPos.z, t);
          const groundY = terrain.getHeightAt(nx, nz);
          const hopArc = Math.sin(t * Math.PI) * 0.45;
          b.group.position.set(nx, groundY + hopArc, nz);
          b.group.rotation.y = b.facingYaw;
          b.leftEar.rotation.z = 0.22 + hopArc * 0.3;
          b.rightEar.rotation.z = -0.22 - hopArc * 0.3;

          if (t >= 1) {
            b.pos.set(
              b.targetPos.x,
              terrain.getHeightAt(b.targetPos.x, b.targetPos.z),
              b.targetPos.z
            );
            b.isHopping = false;
            b.hopTimer = 1.1 + rand() * 2.2;
          }
        } else {
          b.hopTimer -= safeDt;
          const earWiggle = Math.sin(elapsedTime * 3.2 + i) * 0.06;
          b.leftEar.rotation.z = 0.22 + earWiggle;
          b.rightEar.rotation.z = -0.22 - earWiggle;
          if (b.hopTimer <= 0) {
            b.targetPos.copy(pickNearbyLandPoint(b.homePos, 5.5));
            b.facingYaw = Math.atan2(b.targetPos.x - b.pos.x, b.targetPos.z - b.pos.z);
            b.isHopping = true;
            b.hopProgress = 0;
          }
        }
      }

      // 4. Update 6 Graceful Woodland Deer
      for (let i = 0; i < deerList.length; i++) {
        const d = deerList[i];
        if (d.waveCooldown > 0) d.waveCooldown = Math.max(0, d.waveCooldown - safeDt);
        if (d.nodTimer > 0) d.nodTimer = Math.max(0, d.nodTimer - safeDt);

        const distToPlayer = d.pos.distanceTo(playerPos);
        if (isWaving && distToPlayer < 7.0 && d.waveCooldown <= 0 && d.boingTimer <= 0) {
          d.waveCooldown = 5.5;
          d.nodTimer = 1.5;
          d.pauseTimer = 2.0;
          d.facingYaw = Math.atan2(playerPos.x - d.pos.x, playerPos.z - d.pos.z);

          friendlyPets++;
          sound.playAnimalChirp();
          if (giggleVoiceCooldown <= 0) {
            roseVoice?.speak('giggle');
            giggleVoiceCooldown = 2.2;
          }
          spawnHeartParticles(new THREE.Vector3(d.pos.x, d.pos.y + 0.9, d.pos.z), 4);
          toastQueue.push('🦌 Woodland Deer bowed to you!');
        }

        if (d.boingTimer > 0) {
          d.boingTimer = Math.max(0, d.boingTimer - safeDt);
          const progress = 1 - d.boingTimer / DEER_BOING_DURATION;
          const jumpHeight = Math.sin(progress * Math.PI) * 2.4;
          d.group.position.set(d.pos.x, d.boingOriginY + jumpHeight, d.pos.z);
          d.group.rotation.y = d.facingYaw + progress * Math.PI * 2;

          const kick = Math.sin(progress * Math.PI * 6) * 0.95;
          d.legs[0].rotation.x = kick;
          d.legs[1].rotation.x = -kick;
          d.legs[2].rotation.x = -kick;
          d.legs[3].rotation.x = kick;
          d.neckPivot.rotation.x = -0.35 * Math.sin(progress * Math.PI);

          if (d.boingTimer <= 0) {
            d.pos.y = terrain.getHeightAt(d.pos.x, d.pos.z);
            d.group.position.copy(d.pos);
            d.group.rotation.y = d.facingYaw;
            d.pauseTimer = Math.max(d.pauseTimer, 0.8);
          }
        } else if (d.pauseTimer > 0) {
          d.pauseTimer -= safeDt;
          if (d.nodTimer > 0) {
            d.neckPivot.rotation.x = Math.sin((1.5 - d.nodTimer) * Math.PI * 1.4) * 0.45;
          } else {
            d.neckPivot.rotation.x = THREE.MathUtils.lerp(d.neckPivot.rotation.x, 0.25, safeDt * 2.5);
          }
          for (let l = 0; l < d.legs.length; l++) {
            d.legs[l].rotation.x = THREE.MathUtils.lerp(d.legs[l].rotation.x, 0, safeDt * 6);
          }
          d.group.rotation.y += shortestAngleDiff(d.group.rotation.y, d.facingYaw) * Math.min(1, safeDt * 4);
          if (d.pauseTimer <= 0) {
            d.targetPos.copy(pickNearbyLandPoint(d.homePos, 11.0));
          }
        } else {
          const dx = d.targetPos.x - d.pos.x;
          const dz = d.targetPos.z - d.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.6) {
            d.pauseTimer = 2.2 + rand() * 3.0;
          } else {
            const speed = 1.65;
            const step = Math.min(dist, speed * safeDt);
            d.pos.x += (dx / dist) * step;
            d.pos.z += (dz / dist) * step;
            d.pos.y = terrain.getHeightAt(d.pos.x, d.pos.z);
            d.facingYaw = Math.atan2(dx, dz);

            d.walkPhase += safeDt * 5.2;
            const swing = Math.sin(d.walkPhase) * 0.35;
            d.legs[0].rotation.x = swing;
            d.legs[1].rotation.x = -swing;
            d.legs[2].rotation.x = -swing;
            d.legs[3].rotation.x = swing;
            d.neckPivot.rotation.x = THREE.MathUtils.lerp(d.neckPivot.rotation.x, 0.02, safeDt * 4);

            d.group.position.copy(d.pos);
            d.group.rotation.y = d.facingYaw;
          }
        }
      }

      // 5. Update 10 Butterflies
      for (let i = 0; i < butterflies.length; i++) {
        const bf = butterflies[i];
        const t = elapsedTime * bf.speed + bf.phase;
        const x = bf.center.x + Math.cos(t) * bf.radiusX;
        const z = bf.center.z + Math.sin(t * 1.5) * bf.radiusZ;
        const groundY = terrain.getHeightAt(x, z);
        const y = groundY + bf.hoverHeight + Math.sin(t * 3.2) * 0.35;

        const prevX = bf.group.position.x;
        const prevZ = bf.group.position.z;
        bf.group.position.set(x, y, z);
        if (Math.hypot(x - prevX, z - prevZ) > 0.0005) {
          bf.group.rotation.y = Math.atan2(x - prevX, z - prevZ);
        }

        const flap = Math.sin(elapsedTime * 19 + bf.phase) * 0.85;
        bf.leftWing.rotation.z = -flap;
        bf.rightWing.rotation.z = flap;
      }

      // 6. Update 6 Soaring Seagulls
      for (let i = 0; i < seagulls.length; i++) {
        const sg = seagulls[i];
        sg.angle += sg.speed * safeDt;
        const x = sg.center.x + Math.cos(sg.angle) * sg.radius;
        const z = sg.center.z + Math.sin(sg.angle) * sg.radius;
        const y = sg.altitude + Math.sin(elapsedTime * 0.9 + sg.flapPhase) * 1.4;

        sg.group.position.set(x, y, z);
        const tx = -Math.sin(sg.angle);
        const tz = Math.cos(sg.angle);
        sg.group.rotation.y = Math.atan2(tx, tz);
        sg.group.rotation.z = 0.18;

        const flap = Math.sin(elapsedTime * 4.8 + sg.flapPhase) * 0.35;
        sg.leftWing.rotation.z = -flap;
        sg.rightWing.rotation.z = flap;
      }

      // 6b. Update Flying Cork Pop-Gun Projectiles — Shoot ANYTHING in the World!
      const worldColliders = terrain.getColliders();
      for (let i = corkProjectiles.length - 1; i >= 0; i--) {
        const proj = corkProjectiles[i];
        proj.age += safeDt;
        proj.vel.y -= 9.5 * safeDt;
        proj.pos.addScaledVector(proj.vel, safeDt);
        proj.mesh.position.copy(proj.pos);

        let hit = false;

        // 1) Check hits against all 20 island birdies
        for (let j = 0; j < birdies.length; j++) {
          const b = birdies[j];
          if (proj.pos.distanceTo(b.pos) < 1.65) {
            spawnSparkleBurst(b.pos, b.species.sparkleColor, 14);
            if (!b.spotted) {
              befriendBirdie(b, playerPos);
            } else {
              sound.playAnimalChirp();
              roseVoice?.speak('giggle');
              toastQueue.push(`🎯 Pop! ${b.species.name} did a funny feather poof!`);
            }
            justScored = true;
            hit = true;
            break;
          }
        }

        // 2) Check hits against soaring seagulls
        if (!hit) {
          for (let j = 0; j < seagulls.length; j++) {
            const sg = seagulls[j];
            if (proj.pos.distanceTo(sg.group.position) < 2.2) {
              spawnSparkleBurst(sg.group.position, 0xffffff, 14);
              sound.playAnimalChirp();
              roseVoice?.speak('birdie');
              toastQueue.push('🎯 Bonk! Seagull dropped a cloud of feathers! 🪶');
              justScored = true;
              hit = true;
              break;
            }
          }
        }

        // 3) Check hits against Woodland Deer (hilarious comical super-leap!)
        if (!hit) {
          for (let j = 0; j < deerList.length; j++) {
            const d = deerList[j];
            const deerCenterY = d.group.position.y + 1.0;
            const distToDeer = Math.hypot(
              proj.pos.x - d.pos.x,
              proj.pos.y - deerCenterY,
              proj.pos.z - d.pos.z
            );
            if (distToDeer < 1.9) {
              d.boingOriginY = terrain.getHeightAt(d.pos.x, d.pos.z);
              d.boingTimer = DEER_BOING_DURATION;
              d.pauseTimer = 1.4;
              d.facingYaw = Math.atan2(playerPos.x - d.pos.x, playerPos.z - d.pos.z);

              const burstPos = new THREE.Vector3(d.pos.x, deerCenterY, d.pos.z);
              spawnSparkleBurst(burstPos, 0xffe066, 14);
              spawnHeartParticles(burstPos, 6);
              sound.playAnimalChirp();
              roseVoice?.speak('giggle');
              toastQueue.push('🦌 Boing! Deer did a silly super-leap!');
              justScored = true;
              hit = true;
              break;
            }
          }
        }

        // 4) Check hits against Bunnies (springy sky-high super-boing!)
        if (!hit) {
          for (let j = 0; j < bunnies.length; j++) {
            const b = bunnies[j];
            const bunnyCenterY = b.group.position.y + 0.45;
            const distToBunny = Math.hypot(
              proj.pos.x - b.group.position.x,
              proj.pos.y - bunnyCenterY,
              proj.pos.z - b.group.position.z
            );
            if (distToBunny < 1.35) {
              b.boingOriginY = terrain.getHeightAt(b.pos.x, b.pos.z);
              b.boingTimer = BUNNY_BOING_DURATION;
              b.excitedHopsRemaining = 2;
              b.isHopping = false;
              b.facingYaw = Math.atan2(playerPos.x - b.pos.x, playerPos.z - b.pos.z);

              const burstPos = new THREE.Vector3(
                b.group.position.x,
                bunnyCenterY,
                b.group.position.z
              );
              spawnHeartParticles(burstPos, 5);
              spawnSparkleBurst(burstPos, 0xffb3d9, 10);
              spawnSparkleBurst(burstPos, 0xffe066, 6);
              sound.playAnimalChirp();
              roseVoice?.speak('giggle');
              toastQueue.push('🐰 Boing! Bunny bounced sky-high!');
              justScored = true;
              hit = true;
              break;
            }
          }
        }

        // 5) Check hits against Trees, Rocks, Crystals, Cottages, Lighthouse
        if (!hit) {
          for (let j = 0; j < worldColliders.length; j++) {
            const c = worldColliders[j];
            const dx = proj.pos.x - c.x;
            const dz = proj.pos.z - c.z;
            const horizDist = Math.hypot(dx, dz);
            const hitRadius = c.radius + 0.35;
            if (horizDist < hitRadius) {
              const baseY = terrain.getHeightAt(c.x, c.z);
              const topY = baseY + (c.height ?? Math.max(4.5, c.radius * 3.2));
              if (proj.pos.y >= baseY - 0.5 && proj.pos.y <= topY) {
                const propBiome = terrain.getBiomeAt(c.x, c.z);
                const [primaryHex, secondaryHex] =
                  propBiome === 'crystal_grove'
                    ? [0xd7a8ff, 0x7ef2ff]
                    : propBiome === 'forest'
                      ? [0x6ee07e, 0xffe066]
                      : propBiome === 'beach'
                        ? [0xffe29a, 0x6ce5ff]
                        : propBiome === 'hilltop'
                          ? [0xffe885, 0xff9ad5]
                          : [0xff9ec4, 0x8be878];
                spawnSparkleBurst(proj.pos, primaryHex, 9);
                spawnSparkleBurst(proj.pos, secondaryHex, 5);
                sound.playPop();

                if (proj.bounces < 1) {
                  const invDist = horizDist > 0.001 ? 1 / horizDist : 1;
                  const nx = horizDist > 0.001 ? dx * invDist : 1;
                  const nz = horizDist > 0.001 ? dz * invDist : 0;
                  proj.pos.x = c.x + nx * (hitRadius + 0.12);
                  proj.pos.z = c.z + nz * (hitRadius + 0.12);
                  const dot = proj.vel.x * nx + proj.vel.z * nz;
                  if (dot < 0) {
                    proj.vel.x = (proj.vel.x - 2 * dot * nx) * 0.62;
                    proj.vel.z = (proj.vel.z - 2 * dot * nz) * 0.62;
                  } else {
                    proj.vel.x = nx * 8;
                    proj.vel.z = nz * 8;
                  }
                  proj.vel.y = Math.max(proj.vel.y * 0.45, 4.4);
                  proj.bounces++;
                  proj.mesh.position.copy(proj.pos);
                } else {
                  hit = true;
                }
                break;
              }
            }
          }
        }

        // 6) Check hits against Ocean Water, Ground / Hills, or lifetime timeout
        if (!hit) {
          const groundY = terrain.getHeightAt(proj.pos.x, proj.pos.z);
          if (proj.pos.y <= terrain.waterLevel && groundY <= terrain.waterLevel + 0.05) {
            spawnWaterSplash(proj.pos);
            sound.playFootstep('water');
            hit = true;
          } else if (proj.pos.y <= groundY) {
            const impactPos = new THREE.Vector3(proj.pos.x, groundY + 0.08, proj.pos.z);
            const impactBiome = terrain.getBiomeAt(proj.pos.x, proj.pos.z);
            const [dustColor, accentColor] =
              impactBiome === 'beach'
                ? [0xf7dfa0, 0xffffff]
                : impactBiome === 'crystal_grove'
                  ? [0xd7b3ff, 0x9be7ff]
                  : impactBiome === 'hilltop'
                    ? [0xffe885, 0x98e070]
                    : [0x8ee070, 0xffe48f];
            spawnSparkleBurst(impactPos, dustColor, 6);
            spawnSparkleBurst(impactPos, accentColor, 4);
            hit = true;
          } else if (proj.age > 2.2) {
            spawnSparkleBurst(proj.pos, 0xffd580, 4);
            hit = true;
          }
        }

        if (hit) {
          root.remove(proj.mesh);
          corkProjectiles.splice(i, 1);
        }
      }

      // 7. Update Floating Particles (Sparkles, Pink Hearts, Drifting Feathers, & Splash Rings)
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.age += safeDt;
        if (p.age >= p.lifetime) {
          root.remove(p.mesh);
          p.mat.dispose();
          particles.splice(i, 1);
          continue;
        }

        if (p.kind === 'sparkle') {
          p.velocity.y -= 5.5 * safeDt;
          p.mesh.position.addScaledVector(p.velocity, safeDt);
          p.mesh.rotation.y += 5.0 * safeDt;
        } else if (p.kind === 'heart') {
          p.mesh.position.addScaledVector(p.velocity, safeDt);
          p.mesh.rotation.y += 1.8 * safeDt;
        } else if (p.kind === 'splash_ring') {
          const progress = p.age / p.lifetime;
          p.mesh.scale.setScalar(0.6 + progress * 3.8);
          p.mat.opacity = (1 - progress) * 0.85;
          continue;
        } else {
          // Gentle swaying descent for floating feather sparkles
          const sway = Math.sin(p.age * 7.5 + p.swayPhase) * 0.9;
          p.mesh.position.x += (p.velocity.x + sway * 0.4) * safeDt;
          p.mesh.position.y += p.velocity.y * safeDt;
          p.mesh.position.z += (p.velocity.z + Math.cos(p.age * 6.0 + p.swayPhase) * 0.3) * safeDt;
          p.mesh.rotation.z = Math.sin(p.age * 6.5 + p.swayPhase) * 0.5;
          p.mesh.rotation.y += 2.2 * safeDt;
        }

        const lifeRatio = 1 - p.age / p.lifetime;
        p.mat.opacity = lifeRatio;
        const scale =
          p.kind === 'heart'
            ? 0.75 + (1 - lifeRatio) * 0.45
            : p.kind === 'feather'
              ? 0.7 + lifeRatio * 0.4
              : lifeRatio;
        p.mesh.scale.setScalar(Math.max(0.01, scale));
      }

      if (starsCollected > prevStarsCollected) {
        justScored = true;
      }

      const newToast = toastQueue.length > 0 ? (toastQueue.shift() ?? null) : null;

      return {
        progress: {
          starsCollected,
          totalStars: TOTAL_BIRDIES,
          firefliesCollected,
          totalFireflies: TOTAL_FEATHERS,
          discoveredBiomes: [...discoveredBiomes],
          totalBiomes: DISCOVERABLE_BIOMES.length,
          friendlyPets,
        },
        newToast,
        justScored,
      };
    },
  };
}
