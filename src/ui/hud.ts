import type { BiomeId, GameHUDState } from '../types';

export interface HUDCallbacks {
  onStart: () => void;
  onToggleMute: () => void;
  onCycleTimeOfDay: () => void;
  onTogglePhotoMode: () => void;
  onTakePhoto: () => void;
  onUploadGLB: (file: File) => void;
  onResetCharacter: () => void;
}

export interface HUDHandle {
  update(state: GameHUDState): void;
  showToast(message: string): void;
  setGLBStatus(usingCustom: boolean): void;
}

const BIOME_LABELS: Record<BiomeId, { icon: string; name: string }> = {
  meadow: { icon: '🌼', name: 'Sunlit Meadow' },
  forest: { icon: '🌲', name: 'Whispering Forest' },
  beach: { icon: '🐚', name: 'Golden Cove Beach' },
  crystal_grove: { icon: '💎', name: 'Crystal Grove' },
  hilltop: { icon: '🌟', name: 'Starlight Hilltop' },
  water: { icon: '🌊', name: 'Azure Shallows' },
};

function getTimeOfDayDisplay(timeOfDay: number): { icon: string; label: string } {
  const t = ((timeOfDay % 1) + 1) % 1;
  if (t >= 0.22 && t < 0.68) {
    return { icon: '☀️', label: 'Day' };
  }
  if ((t >= 0.68 && t < 0.85) || (t >= 0.15 && t < 0.22)) {
    return { icon: '🌅', label: 'Sunset' };
  }
  return { icon: '🌙', label: 'Starlight' };
}

function isGLBFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return lower.endsWith('.glb') || lower.endsWith('.gltf');
}

export function createHUD(uiRoot: HTMLElement, callbacks: HUDCallbacks): HUDHandle {
  let toastTimer: number | null = null;
  let lastStateToast: string | null = null;
  let dragDepth = 0;

  // --- 1. Welcome Splash Overlay ---
  const welcomeOverlay = document.createElement('div');
  welcomeOverlay.className = 'si-welcome-overlay';
  welcomeOverlay.setAttribute('role', 'dialog');
  welcomeOverlay.setAttribute('aria-modal', 'true');
  welcomeOverlay.setAttribute('aria-label', "Welcome to Rose's Birdie Adventure");

  const welcomeCard = document.createElement('div');
  welcomeCard.className = 'si-welcome-card';

  const welcomeBadge = document.createElement('div');
  welcomeBadge.className = 'si-welcome-badge';
  welcomeBadge.textContent = '🐦 Cozy Island Adventure';

  const welcomePreview = document.createElement('div');
  welcomePreview.className = 'si-welcome-preview';
  const previewImg = document.createElement('img');
  previewImg.src = './character-ref.jpg';
  previewImg.alt = "Rose's Birdie Adventure";
  welcomePreview.appendChild(previewImg);

  const welcomeTitle = document.createElement('h1');
  welcomeTitle.className = 'si-welcome-title';
  welcomeTitle.textContent = "Rose's Birdie Adventure";

  const welcomeSubtitle = document.createElement('p');
  welcomeSubtitle.className = 'si-welcome-subtitle';
  welcomeSubtitle.textContent =
    'Explore the sunny island, chase playful birdies, and find sparkly feathers!';

  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'si-btn si-btn--primary si-welcome-play-btn';
  playBtn.textContent = "Let's Find Birdies! 🐦";

  const hintsBox = document.createElement('div');
  hintsBox.className = 'si-welcome-hints';
  hintsBox.innerHTML = `
    <div class="si-hint-row">
      <span class="si-kbd">WASD / Arrows</span> Move
      <span class="si-kbd">Space</span> Jump &amp; Glide
      <span class="si-kbd">Shift</span> Sprint
    </div>
    <div class="si-hint-row">
      <span class="si-kbd">Drag</span> Orbit
      <span class="si-kbd">E</span> Birdie!
      <span class="si-kbd">P</span> Photo Mode
      · Touch: Left Stick &amp; Action Buttons
    </div>
  `;

  welcomeCard.append(
    welcomeBadge,
    welcomePreview,
    welcomeTitle,
    welcomeSubtitle,
    playBtn,
    hintsBox,
  );
  welcomeOverlay.appendChild(welcomeCard);

  let started = false;
  playBtn.addEventListener('click', () => {
    if (started) {
      return;
    }
    started = true;
    welcomeOverlay.classList.add('is-dismissed');
    callbacks.onStart();
    window.setTimeout(() => {
      welcomeOverlay.classList.add('si-hidden');
    }, 460);
  });

  // --- 2. Top HUD Bar ---
  const topBar = document.createElement('header');
  topBar.className = 'si-hud-top';

  const statsCluster = document.createElement('div');
  statsCluster.className = 'si-hud-stats';

  const starPill = document.createElement('div');
  starPill.className = 'si-pill si-stat-pill si-stat-pill--stars';
  starPill.setAttribute('aria-label', 'Birdies found');
  const starIcon = document.createElement('span');
  starIcon.className = 'si-stat-icon';
  starIcon.textContent = '🐦';
  const starLabel = document.createElement('span');
  starLabel.className = 'si-btn-label--optional';
  starLabel.textContent = 'Birdies';
  const starValue = document.createElement('span');
  starValue.className = 'si-stat-value';
  starValue.textContent = '0 / 0';
  starPill.append(starIcon, starLabel, starValue);

  const fireflyPill = document.createElement('div');
  fireflyPill.className = 'si-pill si-stat-pill si-stat-pill--fireflies';
  fireflyPill.setAttribute('aria-label', 'Feathers found');
  const fireflyIcon = document.createElement('span');
  fireflyIcon.className = 'si-stat-icon';
  fireflyIcon.textContent = '🪶';
  const fireflyLabel = document.createElement('span');
  fireflyLabel.className = 'si-btn-label--optional';
  fireflyLabel.textContent = 'Feathers';
  const fireflyValue = document.createElement('span');
  fireflyValue.className = 'si-stat-value';
  fireflyValue.textContent = '0 / 0';
  fireflyPill.append(fireflyIcon, fireflyLabel, fireflyValue);

  const biomePill = document.createElement('div');
  biomePill.className = 'si-pill si-biome-pill';
  biomePill.setAttribute('aria-label', 'Current Biome');
  const biomeIcon = document.createElement('span');
  biomeIcon.className = 'si-stat-icon';
  biomeIcon.textContent = '🌼';
  const biomeLabel = document.createElement('span');
  biomeLabel.textContent = 'Sunlit Meadow';
  biomePill.append(biomeIcon, biomeLabel);

  statsCluster.append(starPill, fireflyPill, biomePill);

  const actionsCluster = document.createElement('div');
  actionsCluster.className = 'si-hud-actions';

  const timeBtn = document.createElement('button');
  timeBtn.type = 'button';
  timeBtn.className = 'si-btn si-icon-btn';
  timeBtn.title = 'Cycle Time of Day';
  timeBtn.setAttribute('aria-label', 'Cycle Time of Day');
  const timeIcon = document.createElement('span');
  timeIcon.textContent = '☀️';
  const timeText = document.createElement('span');
  timeText.className = 'si-btn-label--optional';
  timeText.textContent = 'Day';
  timeBtn.append(timeIcon, timeText);
  timeBtn.addEventListener('click', () => callbacks.onCycleTimeOfDay());

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'si-btn si-icon-btn si-icon-btn--square';
  muteBtn.title = 'Toggle Sound';
  muteBtn.setAttribute('aria-label', 'Toggle Sound');
  muteBtn.textContent = '🔊';
  muteBtn.addEventListener('click', () => callbacks.onToggleMute());

  const photoBtn = document.createElement('button');
  photoBtn.type = 'button';
  photoBtn.className = 'si-btn si-icon-btn si-icon-btn--square';
  photoBtn.title = 'Photo Mode (P)';
  photoBtn.setAttribute('aria-label', 'Photo Mode');
  photoBtn.textContent = '📷';
  photoBtn.addEventListener('click', () => callbacks.onTogglePhotoMode());

  const glbInput = document.createElement('input');
  glbInput.type = 'file';
  glbInput.accept = '.glb,.gltf';
  glbInput.className = 'si-glb-input';
  glbInput.addEventListener('change', () => {
    const file = glbInput.files?.[0];
    if (file) {
      callbacks.onUploadGLB(file);
    }
    glbInput.value = '';
  });

  const modelBtn = document.createElement('button');
  modelBtn.type = 'button';
  modelBtn.className = 'si-btn si-icon-btn si-icon-btn--model';
  modelBtn.title = 'Swap 3D Character Model (.glb)';
  modelBtn.setAttribute('aria-label', 'Upload 3D Model');
  modelBtn.innerHTML =
    '<span aria-hidden="true">🧸</span><span class="si-btn-label--optional">3D Model</span>';
  modelBtn.addEventListener('click', () => glbInput.click());

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'si-btn si-icon-btn si-icon-btn--reset si-hidden';
  resetBtn.title = 'Reset to Default Character';
  resetBtn.setAttribute('aria-label', 'Reset Character');
  resetBtn.innerHTML = '<span aria-hidden="true">↺</span><span>Reset</span>';
  resetBtn.addEventListener('click', () => callbacks.onResetCharacter());

  actionsCluster.append(timeBtn, muteBtn, photoBtn, modelBtn, resetBtn, glbInput);
  topBar.append(statsCluster, actionsCluster);

  // --- 3. Toast Notification Pill ---
  const toastContainer = document.createElement('div');
  toastContainer.className = 'si-toast-container';
  toastContainer.setAttribute('aria-live', 'polite');

  const toastEl = document.createElement('div');
  toastEl.className = 'si-toast';
  toastContainer.appendChild(toastEl);

  // --- 4. Photo Mode Overlay ---
  const photoOverlay = document.createElement('div');
  photoOverlay.className = 'si-photo-overlay';

  const photoFrame = document.createElement('div');
  photoFrame.className = 'si-photo-frame';
  photoFrame.innerHTML = `
    <span class="si-photo-corner si-photo-corner--tl"></span>
    <span class="si-photo-corner si-photo-corner--tr"></span>
    <span class="si-photo-corner si-photo-corner--bl"></span>
    <span class="si-photo-corner si-photo-corner--br"></span>
  `;

  const photoHint = document.createElement('div');
  photoHint.className = 'si-pill si-photo-hint';
  photoHint.textContent = '✨ Drag to orbit camera';

  const photoControls = document.createElement('div');
  photoControls.className = 'si-photo-controls';

  const snapBtn = document.createElement('button');
  snapBtn.type = 'button';
  snapBtn.className = 'si-btn si-btn--primary si-photo-btn';
  snapBtn.textContent = 'Snap Photo 📸';
  snapBtn.addEventListener('click', () => callbacks.onTakePhoto());

  const exitPhotoBtn = document.createElement('button');
  exitPhotoBtn.type = 'button';
  exitPhotoBtn.className = 'si-btn si-photo-btn';
  exitPhotoBtn.textContent = 'Exit Photo Mode';
  exitPhotoBtn.addEventListener('click', () => callbacks.onTogglePhotoMode());

  photoControls.append(snapBtn, exitPhotoBtn);
  photoOverlay.append(photoFrame, photoHint, photoControls);

  // --- 5. Drag-and-Drop .glb Overlay ---
  const dropOverlay = document.createElement('div');
  dropOverlay.className = 'si-drop-overlay';
  dropOverlay.innerHTML = `
    <div class="si-drop-card">
      <div class="si-drop-card__icon" aria-hidden="true">🧸✨</div>
      <h2 class="si-drop-card__title">Drop 3D Model Here</h2>
      <p class="si-drop-card__desc">Drop a <strong>.glb</strong> or <strong>.gltf</strong> character model to explore Rose's Birdie Adventure with it!</p>
    </div>
  `;

  uiRoot.append(topBar, toastContainer, photoOverlay, dropOverlay, welcomeOverlay);

  function showToast(message: string): void {
    toastEl.textContent = message;
    toastEl.classList.add('is-visible');

    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove('is-visible');
      toastTimer = null;
    }, 3200);
  }

  function setGLBStatus(usingCustom: boolean): void {
    resetBtn.classList.toggle('si-hidden', !usingCustom);
  }

  // --- Window Drag-and-Drop Support for .glb / .gltf ---
  const hasFilePayload = (e: DragEvent): boolean => {
    const types = e.dataTransfer?.types;
    if (!types) {
      return false;
    }
    for (let i = 0; i < types.length; i += 1) {
      if (types[i] === 'Files') {
        return true;
      }
    }
    return false;
  };

  window.addEventListener('dragenter', (e: DragEvent) => {
    if (!hasFilePayload(e)) {
      return;
    }
    e.preventDefault();
    dragDepth += 1;
    dropOverlay.classList.add('is-active');
  });

  window.addEventListener('dragover', (e: DragEvent) => {
    if (!hasFilePayload(e)) {
      return;
    }
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
  });

  window.addEventListener('dragleave', () => {
    if (dragDepth <= 0) {
      return;
    }
    dragDepth -= 1;
    if (dragDepth === 0) {
      dropOverlay.classList.remove('is-active');
    }
  });

  window.addEventListener('drop', (e: DragEvent) => {
    if (!hasFilePayload(e)) {
      return;
    }
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.remove('is-active');

    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) {
      return;
    }

    let chosen: File | null = null;
    for (let i = 0; i < files.length; i += 1) {
      if (isGLBFile(files[i])) {
        chosen = files[i];
        break;
      }
    }

    if (chosen) {
      callbacks.onUploadGLB(chosen);
    } else {
      showToast('Please drop a .glb or .gltf 3D model file ✨');
    }
  });

  return {
    update(state: GameHUDState): void {
      starValue.textContent = `${state.progress.starsCollected} / ${state.progress.totalStars}`;
      fireflyValue.textContent = `${state.progress.firefliesCollected} / ${state.progress.totalFireflies}`;

      const biome = BIOME_LABELS[state.currentBiome] ?? BIOME_LABELS.meadow;
      biomeIcon.textContent = biome.icon;
      biomeLabel.textContent = biome.name;

      const tod = getTimeOfDayDisplay(state.timeOfDay);
      timeIcon.textContent = tod.icon;
      timeText.textContent = tod.label;

      muteBtn.textContent = state.isMuted ? '🔇' : '🔊';
      muteBtn.setAttribute('aria-pressed', String(state.isMuted));

      uiRoot.classList.toggle('si-photo-mode', state.isPhotoMode);
      topBar.classList.toggle('is-hidden', state.isPhotoMode);
      photoOverlay.classList.toggle('is-active', state.isPhotoMode);

      setGLBStatus(state.usingCustomGLB);

      if (state.toastMessage && state.toastMessage !== lastStateToast) {
        lastStateToast = state.toastMessage;
        showToast(state.toastMessage);
      } else if (!state.toastMessage) {
        lastStateToast = null;
      }
    },

    showToast,
    setGLBStatus,
  };
}
