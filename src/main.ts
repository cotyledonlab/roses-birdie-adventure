import './ui/styles.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { StatusBar } from '@capacitor/status-bar';
import { createDaughterCharacter } from './character/daughterCharacter';
import { createNiamhSidekick } from './character/niamhSidekick';
import { createTerrain } from './world/terrain';
import { createSkyAndLighting } from './world/skyAndLighting';
import { populateWorld } from './world/biomes';
import { createPlayerController } from './gameplay/playerController';
import { createWildlifeAndCollectibles } from './gameplay/wildlifeAndCollectibles';
import { createSoundSystem } from './audio/soundSystem';
import { createRoseVoice } from './audio/roseVoice';
import { createInputManager } from './ui/inputManager';
import { createHUD } from './ui/hud';
import type { GameHUDState } from './types';

function triggerHaptic(style: ImpactStyle = ImpactStyle.Light): void {
  if (!Capacitor.isNativePlatform()) return;
  void Haptics.impact({ style }).catch(() => {
    // Ignore unsupported haptic devices
  });
}

async function configureNativeMobile(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await StatusBar.hide();
  } catch {
    // StatusBar plugin may be unavailable on some platforms
  }
}

function bootstrap(): void {
  void configureNativeMobile();

  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root');
  if (!canvas || !uiRoot) {
    throw new Error('Missing #game-canvas or #ui-root in index.html');
  }

  // Renderer tuned for crisp 60fps on iOS, Android, and Desktop
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true, // Enables instant Photo Mode snapshots
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();

  // Subtle Pixar/Nintendo-grade IBL sheen across PBR surfaces (water, crystals, hair, outfits)
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.42;
  pmremGenerator.dispose();

  const camera = new THREE.PerspectiveCamera(
    56,
    window.innerWidth / Math.max(window.innerHeight, 1),
    0.15,
    450,
  );

  // Build world, character, audio, gameplay, and UI
  const sound = createSoundSystem();
  const roseVoice = createRoseVoice();
  const terrain = createTerrain(scene);
  const sky = createSkyAndLighting(scene);
  const world = populateWorld(scene, terrain);

  const character = createDaughterCharacter();
  scene.add(character.root);

  // Niamh ("Nih" / Mama) — 6ft strawberry-blonde Irish-Scandinavian sidekick!
  const niamh = createNiamhSidekick(scene, terrain);

  const player = createPlayerController(character, terrain, camera, sound);
  const wildlife = createWildlifeAndCollectibles(scene, terrain, sound, world.landmarks, roseVoice);
  const input = createInputManager(canvas, uiRoot);

  // Game state
  let started = false;
  let isPhotoMode = false;
  let timeOfDay = 0.46; // Bright sunny morning/midday start
  let targetTimeOfDay: number | null = null;
  const timePresets = [0.46, 0.74, 0.04, 0.27]; // Day -> Sunset -> Starlight -> Sunrise
  let timePresetIndex = 0;
  let prevStars = 0;
  let prevFireflies = 0;
  let wasGliding = false;

  const hud = createHUD(uiRoot, {
    onStart: () => {
      started = true;
      sound.unlock();
      roseVoice.unlock();
      roseVoice.speak('birdie');
      triggerHaptic(ImpactStyle.Light);
      hud.showToast("🐦 Listen for chirps & chase the birdies, Rose!");
    },
    onToggleMute: () => {
      sound.unlock();
      roseVoice.unlock();
      const nextMuted = !sound.isMuted();
      sound.setMuted(nextMuted);
      roseVoice.setMuted(nextMuted);
    },
    onCycleTimeOfDay: () => {
      sound.unlock();
      timePresetIndex = (timePresetIndex + 1) % timePresets.length;
      targetTimeOfDay = timePresets[timePresetIndex];
      const labels = ['☀️ Sunny Day', '🌅 Golden Sunset', '🌙 Starlight Night', '🌸 Cozy Sunrise'];
      hud.showToast(labels[timePresetIndex]);
      triggerHaptic(ImpactStyle.Light);
    },
    onTogglePhotoMode: () => {
      sound.unlock();
      isPhotoMode = !isPhotoMode;
      input.setPhotoMode(isPhotoMode);
      triggerHaptic(ImpactStyle.Light);
    },
    onTakePhoto: () => {
      sound.unlock();
      sound.playShutter();
      triggerHaptic(ImpactStyle.Medium);

      // Render a fresh frame before capture
      renderer.render(scene, camera);
      try {
        const dataUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        link.download = `starlight-isle-${stamp}.png`;
        link.href = dataUrl;
        document.body.appendChild(link);
        link.click();
        link.remove();
        hud.showToast('📸 Photo saved!');
      } catch {
        hud.showToast('📸 Snap! (Use device screenshot if download is blocked)');
      }
    },
    onUploadGLB: (file: File) => {
      sound.unlock();
      hud.showToast(`Loading ${file.name}...`);
      void character
        .loadCustomGLB(file)
        .then(() => {
          hud.setGLBStatus(true);
          hud.showToast('✨ Custom 3D character loaded!');
          triggerHaptic(ImpactStyle.Medium);
        })
        .catch(() => {
          hud.showToast('Could not load that .glb/.gltf file.');
        });
    },
    onResetCharacter: () => {
      character.resetToProcedural();
      hud.setGLBStatus(false);
      hud.showToast('Restored stylized character!');
    },
  });

  // Optionally auto-load public/models/character.glb if the user drops one there later
  void fetch('./models/character.glb', { method: 'HEAD' })
    .then((res) => {
      if (res.ok) {
        return character.loadCustomGLB('./models/character.glb').then(() => {
          hud.setGLBStatus(true);
          hud.showToast('✨ Loaded public/models/character.glb');
        });
      }
      return undefined;
    })
    .catch(() => {
      // No custom GLB present; keep procedural character
    });

  // Resize handling
  const onResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(window.innerHeight, 1);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
  };
  window.addEventListener('resize', onResize);

  // Main animation loop
  const clock = new THREE.Clock();
  let elapsed = 0;

  const animate = (): void => {
    requestAnimationFrame(animate);

    const dt = Math.min(clock.getDelta(), 0.05);
    elapsed += dt;

    // Gentle day/night progression (full day every ~8 minutes) or smooth transition to chosen preset
    if (targetTimeOfDay !== null) {
      let diff = targetTimeOfDay - timeOfDay;
      if (diff > 0.5) diff -= 1;
      if (diff < -0.5) diff += 1;
      if (Math.abs(diff) < 0.004) {
        timeOfDay = targetTimeOfDay;
        targetTimeOfDay = null;
      } else {
        timeOfDay = (timeOfDay + diff * Math.min(1, dt * 4.5) + 1) % 1;
      }
    } else if (started && !isPhotoMode) {
      timeOfDay = (timeOfDay + dt / 480) % 1;
    }

    const polled = input.poll();

    if (started && polled.photoModeToggle) {
      isPhotoMode = !isPhotoMode;
      input.setPhotoMode(isPhotoMode);
    }

    if (started && polled.jumpPressed && !isPhotoMode) {
      triggerHaptic(ImpactStyle.Light);
      roseVoice.speak('jump');
    }

    if (started && polled.wavePressed && !isPhotoMode) {
      roseVoice.speak('wave');
    }

    if (started && polled.firePressed && !isPhotoMode) {
      const aimDir = new THREE.Vector3();
      camera.getWorldDirection(aimDir);
      const muzzleOrigin = player.getPosition().add(new THREE.Vector3(0, 0.85, 0)).addScaledVector(aimDir, 0.55);
      wildlife.fireShot(muzzleOrigin, aimDir);
      sound.playPop();
      character.triggerPopRecoil?.();
      triggerHaptic(ImpactStyle.Medium);
    }

    // Freeze input before Start is clicked (let camera gently showcase the island)
    const activeInput = started
      ? polled
      : {
          moveX: 0,
          moveY: 0,
          lookDeltaX: dt * 0.14,
          lookDeltaY: 0,
          jumpPressed: false,
          jumpHeld: false,
          glideHeld: false,
          wavePressed: false,
          firePressed: false,
          photoModeToggle: false,
          sprintHeld: false,
        };

    const playerState = player.update(dt, activeInput, isPhotoMode);
    if (started && playerState.isGliding && !wasGliding) {
      roseVoice.speak('glide');
    }
    wasGliding = playerState.isGliding;
    character.update(dt, elapsed);

    terrain.update(elapsed, dt);
    sky.setSunTarget(playerState.position);
    sky.update(dt, timeOfDay);
    world.update(dt, elapsed, timeOfDay);

    const wildlifeResult = wildlife.update(
      dt,
      elapsed,
      timeOfDay,
      playerState.position,
      playerState.isWaving,
    );

    niamh.update(
      dt,
      elapsed,
      playerState.position,
      character.root.rotation.y,
      playerState.isWaving,
      wildlifeResult.justScored,
    );

    if (
      wildlifeResult.progress.starsCollected > prevStars ||
      wildlifeResult.progress.firefliesCollected > prevFireflies
    ) {
      prevStars = wildlifeResult.progress.starsCollected;
      prevFireflies = wildlifeResult.progress.firefliesCollected;
      triggerHaptic(ImpactStyle.Medium);
    }

    if (wildlifeResult.newToast && started) {
      hud.showToast(wildlifeResult.newToast);
    }

    if (started) {
      sound.updateAmbience(dt, timeOfDay, playerState.currentBiome);
    }

    const hudState: GameHUDState = {
      progress: wildlifeResult.progress,
      currentBiome: playerState.currentBiome,
      timeOfDay,
      isGliding: playerState.isGliding,
      isGrounded: playerState.isGrounded,
      isPhotoMode,
      isMuted: sound.isMuted(),
      usingCustomGLB: character.isUsingCustomGLB(),
      toastMessage: wildlifeResult.newToast,
    };
    hud.update(hudState);

    renderer.render(scene, camera);
  };

  animate();
}

bootstrap();
