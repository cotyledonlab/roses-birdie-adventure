import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface NormalizedGLBResult {
  group: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  actions: Record<string, THREE.AnimationAction>;
}

const TARGET_CHARACTER_HEIGHT = 1.35;

const CANONICAL_CLIP_PATTERNS: ReadonlyArray<{ key: string; patterns: readonly string[] }> = [
  { key: 'idle', patterns: ['idle', 'stand', 'breath', 'rest'] },
  { key: 'walk', patterns: ['walk', 'stroll'] },
  { key: 'run', patterns: ['run', 'sprint', 'jog'] },
  { key: 'jump', patterns: ['jump', 'hop', 'leap'] },
  { key: 'fall', patterns: ['fall', 'descend', 'air'] },
  { key: 'glide', patterns: ['glide', 'fly', 'float', 'soar'] },
  { key: 'wave', patterns: ['wave', 'greet', 'hello', 'cheer'] },
];

function enableShadowsRecursive(object: THREE.Object3D): void {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

function normalizeModelBounds(model: THREE.Object3D): void {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);

  if (box.isEmpty()) {
    return;
  }

  const size = new THREE.Vector3();
  box.getSize(size);

  if (size.y > 1e-4) {
    const scaleFactor = TARGET_CHARACTER_HEIGHT / size.y;
    model.scale.multiplyScalar(scaleFactor);
    model.updateMatrixWorld(true);
    box.setFromObject(model);
  }

  const center = new THREE.Vector3();
  box.getCenter(center);

  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= box.min.y;
  model.updateMatrixWorld(true);
}

function buildAnimationActions(
  model: THREE.Object3D,
  clips: readonly THREE.AnimationClip[],
): { mixer: THREE.AnimationMixer | null; actions: Record<string, THREE.AnimationAction> } {
  if (clips.length === 0) {
    return { mixer: null, actions: {} };
  }

  const mixer = new THREE.AnimationMixer(model);
  const actions: Record<string, THREE.AnimationAction> = {};
  const normalizedClips: Array<{ lowerName: string; action: THREE.AnimationAction }> = [];

  for (const clip of clips) {
    const action = mixer.clipAction(clip);
    const lowerName = clip.name.trim().toLowerCase();
    if (lowerName.length > 0 && !(lowerName in actions)) {
      actions[lowerName] = action;
    }
    normalizedClips.push({ lowerName, action });
  }

  for (const { key, patterns } of CANONICAL_CLIP_PATTERNS) {
    if (key in actions) {
      continue;
    }
    const exactOrSubMatch = normalizedClips.find(({ lowerName }) =>
      patterns.some((pattern) => lowerName === pattern || lowerName.includes(pattern)),
    );
    if (exactOrSubMatch) {
      actions[key] = exactOrSubMatch.action;
    }
  }

  if (!('idle' in actions) && normalizedClips.length > 0) {
    actions.idle = normalizedClips[0].action;
  }

  return { mixer, actions };
}

/**
 * Loads a GLB model from a URL string or File object, normalizes its scale (~1.35 units tall),
 * centers X/Z at 0 with bottom at y = 0, enables shadows, and maps animation clips.
 */
export async function loadNormalizedGLB(source: string | File): Promise<NormalizedGLBResult> {
  const loader = new GLTFLoader();
  let objectUrl: string | null = null;

  try {
    const url =
      typeof source === 'string'
        ? source
        : ((objectUrl = URL.createObjectURL(source)), objectUrl);

    const gltf: GLTF = await loader.loadAsync(url);
    const model = gltf.scene;

    normalizeModelBounds(model);
    enableShadowsRecursive(model);

    const group = new THREE.Group();
    group.name = 'NormalizedGLBGroup';
    group.add(model);

    const { mixer, actions } = buildAnimationActions(model, gltf.animations);

    return {
      group,
      mixer,
      actions,
    };
  } finally {
    if (objectUrl !== null) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
