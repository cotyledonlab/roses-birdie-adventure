import * as THREE from 'three';
import type {
  AnimationState,
  BiomeId,
  CharacterControllerHandle,
  InputState,
  SoundSystem,
  TerrainSystem,
} from '../types';

export interface PlayerControllerResult {
  update(
    dt: number,
    input: InputState,
    isPhotoMode: boolean
  ): {
    position: THREE.Vector3;
    isGrounded: boolean;
    isGliding: boolean;
    isWaving: boolean;
    isSwimming: boolean;
    currentBiome: BiomeId;
  };
  getPosition(): THREE.Vector3;
  triggerWave(): void;
  getCameraYaw(): number;
}

const WALK_SPEED = 5.5;
const RUN_SPEED = 9.0;
const GLIDE_SPEED = 7.2;
const SWIM_SPEED = 4.6;
const SWIM_SPRINT_SPEED = 6.4;
const SWIM_JUMP_VELOCITY = 7.4;
const GRAVITY = 22.0;
const JUMP_VELOCITY = 9.2;
const DOUBLE_JUMP_VELOCITY = 8.4;
const GLIDE_MAX_FALL_SPEED = -1.8;
const PLAYER_RADIUS = 0.48;
const WAVE_DURATION = 1.4;
const COYOTE_TIME = 0.12;
const JUMP_BUFFER_TIME = 0.12;
const MIN_PITCH = -0.25;
const MAX_PITCH = 1.05;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function createPlayerController(
  character: CharacterControllerHandle,
  terrain: TerrainSystem,
  camera: THREE.PerspectiveCamera,
  sound: SoundSystem
): PlayerControllerResult {
  const spawnX = 0;
  const spawnZ = 4;
  const spawnY = Math.max(terrain.getHeightAt(spawnX, spawnZ), terrain.waterLevel + 0.1);

  const position = new THREE.Vector3(spawnX, spawnY, spawnZ);
  const velocity = new THREE.Vector3(0, 0, 0);

  let facingYaw = Math.PI; // Facing -Z (forward into the island from z=4)
  let cameraYaw = 0; // Camera behind player at +Z looking toward -Z
  let targetCameraYaw = 0;
  let cameraPitch = 0.30;
  let targetCameraPitch = 0.30;
  let manualLookCooldown = 0;
  let cameraDistance = 6.2;
  let photoZoomDistance = 3.8;

  let isGrounded = true;
  let isGliding = false;
  let isSwimming = false;
  let jumpsUsed = 0;
  let coyoteTimer = 0;
  let jumpBufferTimer = 0;
  let waveTimer = 0;
  let footstepTimer = 0;
  let swimBobPhase = 0;
  let swimSplashTimer = 0;
  let swimReenterCooldown = 0;

  const currentCamPos = new THREE.Vector3(
    position.x + Math.sin(cameraYaw) * Math.cos(cameraPitch) * cameraDistance,
    position.y + 1.5 + Math.sin(cameraPitch) * cameraDistance,
    position.z + Math.cos(cameraYaw) * Math.cos(cameraPitch) * cameraDistance
  );
  const currentLookTarget = new THREE.Vector3(position.x, position.y + 1.35, position.z);
  const desiredCamPos = new THREE.Vector3();
  const desiredLookTarget = new THREE.Vector3();
  const moveDir = new THREE.Vector3();

  // Initialize character transform & camera immediately
  character.root.position.copy(position);
  character.root.rotation.y = facingYaw;
  character.setGliderVisible(false);
  character.setAnimation('idle', 0);
  camera.position.copy(currentCamPos);
  camera.lookAt(currentLookTarget);

  function triggerWaveInternal(): void {
    waveTimer = WAVE_DURATION;
    sound.playWave();
  }

  function resolveWorldBounds(dt: number): void {
    const distFromCenter = Math.hypot(position.x, position.z);
    const maxRadius = terrain.islandRadius * 1.38;

    if (distFromCenter > maxRadius) {
      const pushX = -position.x / distFromCenter;
      const pushZ = -position.z / distFromCenter;
      const radiusPastLimit = distFromCenter - maxRadius;
      const pushStrength = (4.5 + radiusPastLimit * 8.0) * dt;

      position.x += pushX * pushStrength;
      position.z += pushZ * pushStrength;

      // Cancel outward velocity component
      const outwardDot = velocity.x * pushX + velocity.z * pushZ;
      if (outwardDot < 0) {
        velocity.x -= pushX * outwardDot;
        velocity.z -= pushZ * outwardDot;
      }
    }
  }

  function resolveColliders(): void {
    const colliders = terrain.getColliders();
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      if (col.height !== undefined) {
        const colBaseY = terrain.getHeightAt(col.x, col.z);
        if (position.y > colBaseY + col.height) {
          continue;
        }
      }

      const dx = position.x - col.x;
      const dz = position.z - col.z;
      const minDist = PLAYER_RADIUS + col.radius;
      const distSq = dx * dx + dz * dz;

      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const overlap = minDist - dist;
          const nx = dx / dist;
          const nz = dz / dist;
          position.x += nx * overlap;
          position.z += nz * overlap;

          const vn = velocity.x * nx + velocity.z * nz;
          if (vn < 0) {
            velocity.x -= nx * vn;
            velocity.z -= nz * vn;
          }
        } else {
          position.x += minDist;
        }
      }
    }
  }

  return {
    update(dt: number, input: InputState, isPhotoMode: boolean) {
      const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);

      // Update wave timer
      if (input.wavePressed) {
        triggerWaveInternal();
      }
      if (waveTimer > 0) {
        waveTimer = Math.max(0, waveTimer - safeDt);
      }

      // Camera orbit inputs (clamped per-frame & smoothly damped)
      const clampedLookX = clamp(input.lookDeltaX, -0.25, 0.25);
      const clampedLookY = clamp(input.lookDeltaY, -0.2, 0.2);
      if (Math.abs(clampedLookX) > 0.0001 || Math.abs(clampedLookY) > 0.0001) {
        targetCameraYaw -= clampedLookX;
        targetCameraPitch = clamp(targetCameraPitch + clampedLookY, MIN_PITCH, MAX_PITCH);
        manualLookCooldown = 1.25;
      } else if (manualLookCooldown > 0) {
        manualLookCooldown = Math.max(0, manualLookCooldown - safeDt);
      }

      // Gentle auto-follow behind character when steering left/right without manual orbit
      if (!isPhotoMode && manualLookCooldown <= 0 && Math.abs(input.moveX) > 0.15) {
        targetCameraYaw -= input.moveX * 0.72 * safeDt;
      }

      const angleDamp = 1 - Math.exp(-16.0 * safeDt);
      cameraYaw += (targetCameraYaw - cameraYaw) * angleDamp;
      cameraPitch += (targetCameraPitch - cameraPitch) * angleDamp;

      if (isPhotoMode) {
        // Freeze locomotion; let moveY zoom and moveX gently orbit for framing
        velocity.x *= Math.exp(-12 * safeDt);
        velocity.z *= Math.exp(-12 * safeDt);
        velocity.y = 0;

        if (isGliding) {
          isGliding = false;
          character.setGliderVisible(false);
        }

        if (isSwimming) {
          swimBobPhase += safeDt * 2.4;
          const targetSwimY = terrain.waterLevel - 0.34 + Math.sin(swimBobPhase) * 0.05;
          position.y += (targetSwimY - position.y) * (1 - Math.exp(-7.5 * safeDt));
        }

        photoZoomDistance = clamp(photoZoomDistance - input.moveY * 4.5 * safeDt, 2.2, 9.0);
        targetCameraYaw -= input.moveX * 1.4 * safeDt;

        const animState: AnimationState = waveTimer > 0 ? 'wave' : isSwimming ? 'swim' : 'idle';
        character.setAnimation(animState, 0);
        character.root.position.copy(position);
        character.root.rotation.y = facingYaw;
      } else {
        if (swimReenterCooldown > 0) {
          swimReenterCooldown = Math.max(0, swimReenterCooldown - safeDt);
        }

        // Input magnitude for movement & auto-sprint
        const inputMag = Math.min(1, Math.hypot(input.moveX, input.moveY));
        const isSprinting = input.sprintHeld || inputMag > 0.78;

        // Camera-relative horizontal basis vectors
        const forwardX = -Math.sin(cameraYaw);
        const forwardZ = -Math.cos(cameraYaw);
        const rightX = Math.cos(cameraYaw);
        const rightZ = -Math.sin(cameraYaw);

        moveDir.set(
          rightX * input.moveX + forwardX * input.moveY,
          0,
          rightZ * input.moveX + forwardZ * input.moveY
        );
        if (moveDir.lengthSq() > 1) {
          moveDir.normalize();
        }

        // Check swim entry before movement acceleration
        const currentGroundY = terrain.getHeightAt(position.x, position.z);
        if (
          !isSwimming &&
          swimReenterCooldown <= 0 &&
          currentGroundY < terrain.waterLevel - 0.30 &&
          position.y <= terrain.waterLevel + 0.15 &&
          velocity.y <= 0.5
        ) {
          isSwimming = true;
          isGrounded = false;
          jumpsUsed = 0;
          velocity.y *= 0.25;
          if (isGliding) {
            isGliding = false;
            character.setGliderVisible(false);
          }
          sound.playFootstep('water');
        }

        // Shallow water slowdown factor when wading
        const isWading = !isSwimming && isGrounded && currentGroundY < terrain.waterLevel;
        const waterSpeedMult = isWading ? 0.78 : 1.0;

        const targetSpeed = isSwimming
          ? isSprinting
            ? SWIM_SPRINT_SPEED
            : SWIM_SPEED
          : isGliding
            ? GLIDE_SPEED
            : (isSprinting ? RUN_SPEED : WALK_SPEED) * waterSpeedMult;

        let targetVx = moveDir.x * targetSpeed;
        let targetVz = moveDir.z * targetSpeed;

        // While gliding with no directional input, keep a gentle forward drift
        if (isGliding && inputMag < 0.1) {
          targetVx = Math.sin(facingYaw) * (GLIDE_SPEED * 0.55);
          targetVz = Math.cos(facingYaw) * (GLIDE_SPEED * 0.55);
        }

        const accelLambda = isSwimming
          ? inputMag > 0.05
            ? 5.2
            : 3.2
          : isGrounded
            ? 12.0
            : isGliding
              ? 4.5
              : 6.0;
        const accelFactor = 1 - Math.exp(-accelLambda * safeDt);
        velocity.x += (targetVx - velocity.x) * accelFactor;
        velocity.z += (targetVz - velocity.z) * accelFactor;

        // Coyote time & jump buffering
        if (isGrounded) {
          coyoteTimer = COYOTE_TIME;
          jumpsUsed = 0;
        } else {
          coyoteTimer = Math.max(0, coyoteTimer - safeDt);
        }

        if (input.jumpPressed) {
          jumpBufferTimer = JUMP_BUFFER_TIME;
        } else {
          jumpBufferTimer = Math.max(0, jumpBufferTimer - safeDt);
        }

        // Jump, Dolphin-hop from water, & Double-jump execution
        if (jumpBufferTimer > 0) {
          if (isSwimming) {
            velocity.y = SWIM_JUMP_VELOCITY;
            isSwimming = false;
            isGrounded = false;
            coyoteTimer = 0;
            jumpBufferTimer = 0;
            jumpsUsed = 1;
            swimReenterCooldown = 0.25;
            waveTimer = 0;
            sound.playJump();
          } else if (coyoteTimer > 0 && jumpsUsed === 0) {
            velocity.y = JUMP_VELOCITY;
            isGrounded = false;
            coyoteTimer = 0;
            jumpBufferTimer = 0;
            jumpsUsed = 1;
            waveTimer = 0;
            sound.playJump();
          } else if (!isGrounded && jumpsUsed < 2) {
            velocity.y = DOUBLE_JUMP_VELOCITY;
            jumpBufferTimer = 0;
            jumpsUsed = 2;
            waveTimer = 0;
            if (isGliding) {
              isGliding = false;
              character.setGliderVisible(false);
            }
            sound.playDoubleJump();
          }
        }

        // Glider activation while falling in midair
        const wantsGlide =
          !isGrounded &&
          !isSwimming &&
          (input.jumpHeld || input.glideHeld) &&
          velocity.y < -0.5 &&
          position.y - Math.max(currentGroundY, terrain.waterLevel) > 0.65;

        if (wantsGlide && !isGliding) {
          isGliding = true;
          character.setGliderVisible(true);
          sound.playGlideOpen();
        } else if (!wantsGlide && isGliding) {
          isGliding = false;
          character.setGliderVisible(false);
        }

        // Vertical physics & buoyancy
        if (isSwimming) {
          const swimHorizSpeed = Math.hypot(velocity.x, velocity.z);
          swimBobPhase += safeDt * (2.6 + (swimHorizSpeed / SWIM_SPRINT_SPEED) * 2.2);
          const targetSwimY = terrain.waterLevel - 0.34 + Math.sin(swimBobPhase) * 0.05;
          position.y += (targetSwimY - position.y) * (1 - Math.exp(-7.5 * safeDt));
          velocity.y = 0;
        } else if (isGliding) {
          velocity.y -= GRAVITY * 0.35 * safeDt;
          if (velocity.y < GLIDE_MAX_FALL_SPEED) {
            velocity.y += (GLIDE_MAX_FALL_SPEED - velocity.y) * (1 - Math.exp(-10 * safeDt));
          }
        } else {
          velocity.y -= GRAVITY * safeDt;
        }

        // Integrate position
        position.x += velocity.x * safeDt;
        if (!isSwimming) {
          position.y += velocity.y * safeDt;
        }
        position.z += velocity.z * safeDt;

        // Resolve circle-circle colliders and generous ocean boundary
        resolveColliders();
        resolveWorldBounds(safeDt);

        // Swim transition & ground snap / landing check
        const groundY = terrain.getHeightAt(position.x, position.z);

        if (isSwimming) {
          if (groundY >= terrain.waterLevel - 0.25) {
            // Seamlessly walk back onto the sandy beach
            isSwimming = false;
            isGrounded = true;
            position.y = Math.max(position.y, groundY);
            velocity.y = 0;
            jumpsUsed = 0;
          } else {
            isGrounded = false;
          }
        } else if (
          swimReenterCooldown <= 0 &&
          groundY < terrain.waterLevel - 0.30 &&
          position.y <= terrain.waterLevel + 0.15 &&
          velocity.y <= 0.5
        ) {
          // Splash into ocean swimming
          isSwimming = true;
          isGrounded = false;
          jumpsUsed = 0;
          velocity.y = 0;
          if (isGliding) {
            isGliding = false;
            character.setGliderVisible(false);
          }
          sound.playFootstep('water');
        } else if (position.y <= groundY + 0.04 && velocity.y <= 0) {
          position.y = groundY;
          velocity.y = 0;
          if (!isGrounded) {
            isGrounded = true;
            if (isGliding) {
              isGliding = false;
              character.setGliderVisible(false);
            }
            const landBiome: BiomeId =
              groundY < terrain.waterLevel ? 'water' : terrain.getBiomeAt(position.x, position.z);
            sound.playFootstep(landBiome);
          }
        } else if (position.y > groundY + 0.12) {
          isGrounded = false;
        }

        // Smooth character facing toward horizontal velocity
        const horizSpeed = Math.hypot(velocity.x, velocity.z);
        if (horizSpeed > 0.25) {
          const targetYaw = Math.atan2(velocity.x, velocity.z);
          const diff = shortestAngleDiff(facingYaw, targetYaw);
          const turnLambda = isSwimming ? 7.5 : isGliding ? 5.5 : 11.0;
          facingYaw += diff * (1 - Math.exp(-turnLambda * safeDt));
        }

        // Water splashes while paddling or footsteps when moving on ground
        if (isSwimming) {
          footstepTimer = 0.08;
          if (horizSpeed > 0.5) {
            const splashInterval = clamp(
              0.62 - (horizSpeed / SWIM_SPRINT_SPEED) * 0.24,
              0.34,
              0.62
            );
            swimSplashTimer -= safeDt;
            if (swimSplashTimer <= 0) {
              sound.playFootstep('water');
              swimSplashTimer = splashInterval;
            }
          } else {
            swimSplashTimer = 0.18;
          }
        } else if (isGrounded && horizSpeed > 0.8) {
          const stepInterval = clamp(0.5 - (horizSpeed / RUN_SPEED) * 0.22, 0.26, 0.48);
          footstepTimer -= safeDt;
          if (footstepTimer <= 0) {
            const stepBiome: BiomeId =
              groundY < terrain.waterLevel ? 'water' : terrain.getBiomeAt(position.x, position.z);
            sound.playFootstep(stepBiome);
            footstepTimer = stepInterval;
          }
        } else {
          footstepTimer = 0.08;
        }

        // Update character animation state
        if (isSwimming) {
          const swimSpeedRatio = clamp(horizSpeed / SWIM_SPRINT_SPEED, 0, 1);
          character.setAnimation('swim', swimSpeedRatio);
        } else {
          const speedRatio = clamp(horizSpeed / RUN_SPEED, 0, 1);
          let animState: AnimationState;
          if (!isGrounded) {
            if (isGliding) {
              animState = 'glide';
            } else if (velocity.y > 0.5) {
              animState = 'jump';
            } else {
              animState = 'fall';
            }
          } else if (waveTimer > 0 && horizSpeed < 1.5) {
            animState = 'wave';
          } else if (horizSpeed > 6.2) {
            animState = 'run';
          } else if (horizSpeed > 0.45) {
            animState = 'walk';
          } else {
            animState = 'idle';
          }

          character.setAnimation(animState, speedRatio);
        }
        character.root.position.copy(position);
        character.root.rotation.y = facingYaw;
      }

      // Smooth 3rd-person spring-damped orbit camera
      const activeDist = isPhotoMode ? photoZoomDistance : cameraDistance;
      const horizCamDist = Math.cos(cameraPitch) * activeDist;
      const vertCamDist = Math.sin(cameraPitch) * activeDist;

      desiredLookTarget.set(
        position.x,
        position.y + (isPhotoMode ? 1.2 : isSwimming ? 0.95 : 1.38),
        position.z
      );
      desiredCamPos.set(
        desiredLookTarget.x + Math.sin(cameraYaw) * horizCamDist,
        desiredLookTarget.y + vertCamDist,
        desiredLookTarget.z + Math.cos(cameraYaw) * horizCamDist
      );

      // Keep camera safely above terrain & water
      const camGroundY = Math.max(
        terrain.getHeightAt(desiredCamPos.x, desiredCamPos.z),
        terrain.waterLevel
      );
      const minCamY = camGroundY + 0.8;
      if (desiredCamPos.y < minCamY) {
        desiredCamPos.y = minCamY;
      }

      const camFollowFactor = 1 - Math.exp(-10.0 * safeDt);
      const lookFollowFactor = 1 - Math.exp(-14.0 * safeDt);
      currentCamPos.lerp(desiredCamPos, camFollowFactor);
      currentLookTarget.lerp(desiredLookTarget, lookFollowFactor);

      // Double-check lerped camera height so it never clips during fast swings
      const lerpedGroundY = Math.max(
        terrain.getHeightAt(currentCamPos.x, currentCamPos.z),
        terrain.waterLevel
      );
      if (currentCamPos.y < lerpedGroundY + 0.8) {
        currentCamPos.y = lerpedGroundY + 0.8;
      }

      camera.position.copy(currentCamPos);
      camera.lookAt(currentLookTarget);

      const currentBiome = terrain.getBiomeAt(position.x, position.z);

      return {
        position: position.clone(),
        isGrounded,
        isGliding,
        isWaving: waveTimer > 0,
        isSwimming,
        currentBiome,
      };
    },

    getPosition(): THREE.Vector3 {
      return position.clone();
    },

    triggerWave(): void {
      triggerWaveInternal();
    },

    getCameraYaw(): number {
      return cameraYaw;
    },
  };
}
