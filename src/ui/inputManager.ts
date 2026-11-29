import type { InputState } from '../types';

export interface InputManagerHandle {
  poll(): InputState;
  setPhotoMode(enabled: boolean): void;
  destroy(): void;
}

const MOVEMENT_CODES = new Set<string>([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

const PREVENT_DEFAULT_CODES = new Set<string>([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}

export function createInputManager(
  canvas: HTMLCanvasElement,
  uiRoot: HTMLElement,
): InputManagerHandle {
  const heldKeys = new Set<string>();

  let lookDeltaX = 0;
  let lookDeltaY = 0;
  let jumpPressed = false;
  let wavePressed = false;
  let firePressed = false;
  let photoModeToggle = false;

  // Desktop mouse orbit state
  let isMouseDragging = false;
  let activeMouseButton: number | null = null;
  let lastMouseX = 0;
  let lastMouseY = 0;

  // Mobile multi-touch identifiers
  let joyTouchId: number | null = null;
  let lookTouchId: number | null = null;
  let jumpTouchId: number | null = null;
  let waveTouchId: number | null = null;
  let fireTouchId: number | null = null;

  let lastLookTouchX = 0;
  let lastLookTouchY = 0;

  // Virtual joystick state (-1..1)
  let joyX = 0;
  let joyY = 0;
  let joyCenterX = 0;
  let joyCenterY = 0;
  let joyMaxRadius = 46;

  // Touch / pointer action button states
  let touchJumpHeld = false;
  let mouseJumpHeld = false;
  let mouseJoyActive = false;

  let photoModeActive = false;
  let destroyed = false;

  // --- Build Mobile Controls DOM ---
  const mobileControls = document.createElement('div');
  mobileControls.className = 'si-mobile-controls';

  const joystickZone = document.createElement('div');
  joystickZone.className = 'si-joystick-zone';
  joystickZone.setAttribute('aria-label', 'Movement Joystick');

  const joystickBase = document.createElement('div');
  joystickBase.className = 'si-joystick-base';

  const joystickThumb = document.createElement('div');
  joystickThumb.className = 'si-joystick-thumb';

  joystickBase.appendChild(joystickThumb);
  joystickZone.appendChild(joystickBase);

  const actionButtons = document.createElement('div');
  actionButtons.className = 'si-action-buttons';

  const waveBtn = document.createElement('button');
  waveBtn.type = 'button';
  waveBtn.className = 'si-action-btn si-action-btn--wave';
  waveBtn.setAttribute('aria-label', 'Birdie!');
  waveBtn.innerHTML =
    '<span class="si-action-btn__emoji" aria-hidden="true">🐦</span><span>Birdie!</span>';

  const fireBtn = document.createElement('button');
  fireBtn.type = 'button';
  fireBtn.className = 'si-action-btn si-action-btn--shoot';
  fireBtn.setAttribute('aria-label', 'Shoot Pop-Gun');
  fireBtn.innerHTML =
    '<span class="si-action-btn__emoji" aria-hidden="true">🎯</span><span>Pop!</span>';

  const jumpBtn = document.createElement('button');
  jumpBtn.type = 'button';
  jumpBtn.className = 'si-action-btn si-action-btn--jump';
  jumpBtn.setAttribute('aria-label', 'Jump and Glide');
  jumpBtn.innerHTML =
    '<span class="si-action-btn__emoji" aria-hidden="true">✨</span><span>Jump</span>';

  actionButtons.append(fireBtn, waveBtn, jumpBtn);
  mobileControls.append(joystickZone, actionButtons);
  uiRoot.appendChild(mobileControls);

  const reticle = document.createElement('div');
  reticle.className = 'si-reticle';
  reticle.setAttribute('aria-hidden', 'true');
  uiRoot.appendChild(reticle);

  function updateJoystickVisual(pxX: number, pxY: number): void {
    joystickThumb.style.transform = `translate3d(${pxX.toFixed(1)}px, ${pxY.toFixed(1)}px, 0)`;
  }

  function resetJoystick(): void {
    joyTouchId = null;
    mouseJoyActive = false;
    joyX = 0;
    joyY = 0;
    joystickZone.classList.remove('is-active');
    updateJoystickVisual(0, 0);
  }

  function updateJoystickFromPoint(clientX: number, clientY: number): void {
    const dx = clientX - joyCenterX;
    const dy = clientY - joyCenterY;
    const dist = Math.hypot(dx, dy);
    const maxR = Math.max(24, joyMaxRadius);

    const clampedDist = Math.min(dist, maxR);
    const angle = dist > 0.0001 ? Math.atan2(dy, dx) : 0;
    const clampedX = Math.cos(angle) * clampedDist;
    const clampedY = Math.sin(angle) * clampedDist;

    updateJoystickVisual(clampedX, clampedY);

    const norm = clampedDist / maxR;
    const deadzone = 0.12;
    if (norm <= deadzone) {
      joyX = 0;
      joyY = 0;
      return;
    }

    const rescaled = (norm - deadzone) / (1 - deadzone);
    joyX = Math.cos(angle) * rescaled;
    // Screen Y grows downward; forward movement (moveY) is positive upward
    joyY = -Math.sin(angle) * rescaled;
  }

  function beginJoystickAt(clientX: number, clientY: number): void {
    const rect = joystickBase.getBoundingClientRect();
    joyCenterX = rect.left + rect.width * 0.5;
    joyCenterY = rect.top + rect.height * 0.5;
    joyMaxRadius = rect.width * 0.42;
    joystickZone.classList.add('is-active');
    updateJoystickFromPoint(clientX, clientY);
  }

  function markTouchUsed(): void {
    uiRoot.classList.add('has-touch');
  }

  // --- Keyboard Listeners ---
  const onKeyDown = (e: KeyboardEvent): void => {
    if (destroyed || isEditableTarget(e.target)) {
      return;
    }

    if (PREVENT_DEFAULT_CODES.has(e.code)) {
      e.preventDefault();
    }

    if (!e.repeat) {
      if (e.code === 'Space') {
        jumpPressed = true;
      } else if (e.code === 'KeyE') {
        wavePressed = true;
      } else if (e.code === 'KeyF') {
        firePressed = true;
      } else if (e.code === 'KeyP') {
        photoModeToggle = true;
      }
    }

    heldKeys.add(e.code);
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    heldKeys.delete(e.code);
  };

  // --- Desktop Mouse Orbit Listeners ---
  const onCanvasMouseDown = (e: MouseEvent): void => {
    if (destroyed) {
      return;
    }
    if (e.button !== 0 && e.button !== 2) {
      return;
    }
    isMouseDragging = true;
    activeMouseButton = e.button;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  };

  const onWindowMouseMove = (e: MouseEvent): void => {
    if (destroyed) {
      return;
    }
    if (isMouseDragging) {
      const MOUSE_SENS = 0.0048;
      lookDeltaX += (e.clientX - lastMouseX) * MOUSE_SENS;
      lookDeltaY += (e.clientY - lastMouseY) * MOUSE_SENS;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    }
    if (mouseJoyActive) {
      updateJoystickFromPoint(e.clientX, e.clientY);
    }
  };

  const onWindowMouseUp = (e: MouseEvent): void => {
    if (isMouseDragging && (activeMouseButton === null || e.button === activeMouseButton)) {
      isMouseDragging = false;
      activeMouseButton = null;
    }
    if (mouseJoyActive) {
      resetJoystick();
    }
    if (mouseJumpHeld) {
      mouseJumpHeld = false;
      if (jumpTouchId === null) {
        jumpBtn.classList.remove('is-pressed');
      }
    }
    waveBtn.classList.remove('is-pressed');
    fireBtn.classList.remove('is-pressed');
  };

  const onCanvasContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  // --- Mouse Fallbacks for On-Screen Controls (for desktop/responsive testing) ---
  const onJoystickMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0 || photoModeActive) {
      return;
    }
    e.preventDefault();
    mouseJoyActive = true;
    beginJoystickAt(e.clientX, e.clientY);
  };

  const onJumpMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0 || photoModeActive) {
      return;
    }
    e.preventDefault();
    jumpPressed = true;
    mouseJumpHeld = true;
    jumpBtn.classList.add('is-pressed');
  };

  const onWaveMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0 || photoModeActive) {
      return;
    }
    e.preventDefault();
    wavePressed = true;
    waveBtn.classList.add('is-pressed');
  };

  const onFireMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0 || photoModeActive) {
      return;
    }
    e.preventDefault();
    firePressed = true;
    fireBtn.classList.add('is-pressed');
  };

  // --- Multi-Touch Handlers ---
  const onJoystickTouchStart = (e: TouchEvent): void => {
    if (destroyed || photoModeActive) {
      return;
    }
    e.preventDefault();
    markTouchUsed();

    if (joyTouchId !== null) {
      return;
    }
    const touch = e.changedTouches[0];
    if (!touch) {
      return;
    }
    joyTouchId = touch.identifier;
    beginJoystickAt(touch.clientX, touch.clientY);
  };

  const onJumpTouchStart = (e: TouchEvent): void => {
    if (destroyed || photoModeActive) {
      return;
    }
    e.preventDefault();
    markTouchUsed();

    if (jumpTouchId !== null) {
      return;
    }
    const touch = e.changedTouches[0];
    if (!touch) {
      return;
    }
    jumpTouchId = touch.identifier;
    jumpPressed = true;
    touchJumpHeld = true;
    jumpBtn.classList.add('is-pressed');
  };

  const onWaveTouchStart = (e: TouchEvent): void => {
    if (destroyed || photoModeActive) {
      return;
    }
    e.preventDefault();
    markTouchUsed();

    if (waveTouchId !== null) {
      return;
    }
    const touch = e.changedTouches[0];
    if (!touch) {
      return;
    }
    waveTouchId = touch.identifier;
    wavePressed = true;
    waveBtn.classList.add('is-pressed');
  };

  const onFireTouchStart = (e: TouchEvent): void => {
    if (destroyed || photoModeActive) {
      return;
    }
    e.preventDefault();
    markTouchUsed();

    if (fireTouchId !== null) {
      return;
    }
    const touch = e.changedTouches[0];
    if (!touch) {
      return;
    }
    fireTouchId = touch.identifier;
    firePressed = true;
    fireBtn.classList.add('is-pressed');
  };

  const onCanvasTouchStart = (e: TouchEvent): void => {
    if (destroyed) {
      return;
    }
    e.preventDefault();
    markTouchUsed();

    if (lookTouchId !== null) {
      return;
    }
    const touch = e.changedTouches[0];
    if (!touch) {
      return;
    }
    lookTouchId = touch.identifier;
    lastLookTouchX = touch.clientX;
    lastLookTouchY = touch.clientY;
  };

  const onWindowTouchMove = (e: TouchEvent): void => {
    if (destroyed) {
      return;
    }
    for (let i = 0; i < e.changedTouches.length; i += 1) {
      const touch = e.changedTouches[i];
      if (touch.identifier === joyTouchId) {
        updateJoystickFromPoint(touch.clientX, touch.clientY);
      } else if (touch.identifier === lookTouchId) {
        const TOUCH_SENS = 0.0058;
        lookDeltaX += (touch.clientX - lastLookTouchX) * TOUCH_SENS;
        lookDeltaY += (touch.clientY - lastLookTouchY) * TOUCH_SENS;
        lastLookTouchX = touch.clientX;
        lastLookTouchY = touch.clientY;
      }
    }
  };

  const onWindowTouchEnd = (e: TouchEvent): void => {
    for (let i = 0; i < e.changedTouches.length; i += 1) {
      const touch = e.changedTouches[i];
      if (touch.identifier === joyTouchId) {
        resetJoystick();
      } else if (touch.identifier === lookTouchId) {
        lookTouchId = null;
      } else if (touch.identifier === jumpTouchId) {
        jumpTouchId = null;
        touchJumpHeld = false;
        if (!mouseJumpHeld) {
          jumpBtn.classList.remove('is-pressed');
        }
      } else if (touch.identifier === waveTouchId) {
        waveTouchId = null;
        waveBtn.classList.remove('is-pressed');
      } else if (touch.identifier === fireTouchId) {
        fireTouchId = null;
        fireBtn.classList.remove('is-pressed');
      }
    }
  };

  const clearAllInputs = (): void => {
    heldKeys.clear();
    isMouseDragging = false;
    activeMouseButton = null;
    lookTouchId = null;
    jumpTouchId = null;
    waveTouchId = null;
    touchJumpHeld = false;
    mouseJumpHeld = false;
    jumpBtn.classList.remove('is-pressed');
    waveBtn.classList.remove('is-pressed');
    resetJoystick();
  };

  const onVisibilityChange = (): void => {
    if (document.hidden) {
      clearAllInputs();
    }
  };

  // Register listeners
  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('mousemove', onWindowMouseMove);
  window.addEventListener('mouseup', onWindowMouseUp);
  window.addEventListener('touchmove', onWindowTouchMove, { passive: false });
  window.addEventListener('touchend', onWindowTouchEnd);
  window.addEventListener('touchcancel', onWindowTouchEnd);
  window.addEventListener('blur', clearAllInputs);
  document.addEventListener('visibilitychange', onVisibilityChange);

  canvas.addEventListener('mousedown', onCanvasMouseDown);
  canvas.addEventListener('contextmenu', onCanvasContextMenu);
  canvas.addEventListener('touchstart', onCanvasTouchStart, { passive: false });

  joystickZone.addEventListener('touchstart', onJoystickTouchStart, { passive: false });
  joystickZone.addEventListener('mousedown', onJoystickMouseDown);

  jumpBtn.addEventListener('touchstart', onJumpTouchStart, { passive: false });
  jumpBtn.addEventListener('mousedown', onJumpMouseDown);

  waveBtn.addEventListener('touchstart', onWaveTouchStart, { passive: false });
  waveBtn.addEventListener('mousedown', onWaveMouseDown);

  fireBtn.addEventListener('touchstart', onFireTouchStart, { passive: false });
  fireBtn.addEventListener('mousedown', onFireMouseDown);

  return {
    poll(): InputState {
      let kbX = 0;
      let kbY = 0;

      if (heldKeys.has('KeyA') || heldKeys.has('ArrowLeft')) {
        kbX -= 1;
      }
      if (heldKeys.has('KeyD') || heldKeys.has('ArrowRight')) {
        kbX += 1;
      }
      if (heldKeys.has('KeyW') || heldKeys.has('ArrowUp')) {
        kbY += 1;
      }
      if (heldKeys.has('KeyS') || heldKeys.has('ArrowDown')) {
        kbY -= 1;
      }

      // Check if any movement key is held cleanly
      let hasKbMove = false;
      for (const code of MOVEMENT_CODES) {
        if (heldKeys.has(code)) {
          hasKbMove = true;
          break;
        }
      }

      let moveX = hasKbMove ? kbX + joyX : joyX;
      let moveY = hasKbMove ? kbY + joyY : joyY;

      const mag = Math.hypot(moveX, moveY);
      if (mag > 1) {
        moveX /= mag;
        moveY /= mag;
      }

      const keyJumpHeld = heldKeys.has('Space');
      const anyJumpHeld = keyJumpHeld || touchJumpHeld || mouseJumpHeld;
      const keySprintHeld = heldKeys.has('ShiftLeft') || heldKeys.has('ShiftRight');
      const joyMagnitude = Math.hypot(joyX, joyY);

      const snapshot: InputState = {
        moveX,
        moveY,
        lookDeltaX,
        lookDeltaY,
        jumpPressed,
        jumpHeld: anyJumpHeld,
        glideHeld: anyJumpHeld,
        wavePressed,
        firePressed,
        photoModeToggle,
        sprintHeld: keySprintHeld || joyMagnitude > 0.9,
      };

      // Reset accumulated / edge-triggered values
      lookDeltaX = 0;
      lookDeltaY = 0;
      jumpPressed = false;
      wavePressed = false;
      firePressed = false;
      photoModeToggle = false;

      return snapshot;
    },

    setPhotoMode(enabled: boolean): void {
      photoModeActive = enabled;
      mobileControls.classList.toggle('is-hidden', enabled);
      reticle.classList.toggle('is-hidden', enabled);
      if (enabled) {
        jumpTouchId = null;
        waveTouchId = null;
        touchJumpHeld = false;
        mouseJumpHeld = false;
        jumpBtn.classList.remove('is-pressed');
        waveBtn.classList.remove('is-pressed');
        resetJoystick();
      }
    },

    destroy(): void {
      if (destroyed) {
        return;
      }
      destroyed = true;
      clearAllInputs();

      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
      window.removeEventListener('touchmove', onWindowTouchMove);
      window.removeEventListener('touchend', onWindowTouchEnd);
      window.removeEventListener('touchcancel', onWindowTouchEnd);
      window.removeEventListener('blur', clearAllInputs);
      document.removeEventListener('visibilitychange', onVisibilityChange);

      canvas.removeEventListener('mousedown', onCanvasMouseDown);
      canvas.removeEventListener('contextmenu', onCanvasContextMenu);
      canvas.removeEventListener('touchstart', onCanvasTouchStart);

      joystickZone.removeEventListener('touchstart', onJoystickTouchStart);
      joystickZone.removeEventListener('mousedown', onJoystickMouseDown);

      jumpBtn.removeEventListener('touchstart', onJumpTouchStart);
      jumpBtn.removeEventListener('mousedown', onJumpMouseDown);

      waveBtn.removeEventListener('touchstart', onWaveTouchStart);
      waveBtn.removeEventListener('mousedown', onWaveMouseDown);

      mobileControls.remove();
    },
  };
}
