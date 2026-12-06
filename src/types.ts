import * as THREE from 'three';

export type BiomeId = 'meadow' | 'forest' | 'beach' | 'crystal_grove' | 'hilltop' | 'water';

export type AnimationState = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'glide' | 'wave' | 'swim';

export interface TerrainCollider {
  x: number;
  z: number;
  radius: number;
  height?: number;
}

export interface TerrainSystem {
  mesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  islandRadius: number;
  waterLevel: number;
  getHeightAt(x: number, z: number): number;
  getNormalAt(x: number, z: number, out?: THREE.Vector3): THREE.Vector3;
  getBiomeAt(x: number, z: number): BiomeId;
  addCollider(collider: TerrainCollider): void;
  getColliders(): TerrainCollider[];
  update(time: number, dt: number): void;
}

export interface CharacterControllerHandle {
  root: THREE.Group;
  gliderMesh: THREE.Group;
  setAnimation(state: AnimationState, speedRatio?: number): void;
  setGliderVisible(visible: boolean): void;
  triggerPopRecoil?(): void;
  update(dt: number, elapsedTime: number): void;
  loadCustomGLB(source: string | File): Promise<void>;
  resetToProcedural(): void;
  isUsingCustomGLB(): boolean;
}

export interface InputState {
  moveX: number; // -1..1 (right positive)
  moveY: number; // -1..1 (forward positive)
  lookDeltaX: number; // accumulated radians/pixels since last frame
  lookDeltaY: number;
  jumpPressed: boolean; // edge-triggered
  jumpHeld: boolean;
  glideHeld: boolean;
  wavePressed: boolean; // edge-triggered
  firePressed: boolean; // edge-triggered
  photoModeToggle: boolean; // edge-triggered
  sprintHeld: boolean;
}

export interface CollectibleProgress {
  starsCollected: number;
  totalStars: number;
  firefliesCollected: number;
  totalFireflies: number;
  discoveredBiomes: BiomeId[];
  totalBiomes: number;
  friendlyPets: number;
}

export interface GameHUDState {
  progress: CollectibleProgress;
  currentBiome: BiomeId;
  timeOfDay: number; // 0..1 (0.25 = sunrise, 0.5 = noon, 0.75 = sunset, 0/1 = midnight)
  isGliding: boolean;
  isGrounded: boolean;
  isPhotoMode: boolean;
  isMuted: boolean;
  usingCustomGLB: boolean;
  toastMessage: string | null;
}

export type RoseVoiceCue = 'birdie' | 'chase' | 'giggle' | 'jump' | 'glide' | 'wave' | 'feather';

export interface RoseVoiceSystem {
  unlock(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  speak(cue: RoseVoiceCue): void;
  hasRealClips(): boolean;
}

export interface SoundSystem {
  unlock(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  playFootstep(biome: BiomeId): void;
  playJump(): void;
  playDoubleJump(): void;
  playGlideOpen(): void;
  playCollectStar(): void;
  playCollectFirefly(): void;
  playWave(): void;
  playAnimalChirp(): void;
  playShutter(): void;
  playPop(): void;
  updateAmbience(dt: number, timeOfDay: number, biome: BiomeId): void;
}
