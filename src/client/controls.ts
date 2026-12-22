import type { PlayerInput } from '../shared/types.js';

/** Short, guarded haptic tap (no-op on iOS Safari, which has no Vibration API). */
export function hapticTap(ms = 12): void {
  try {
    const nav = navigator as Navigator & { vibrate?: (pattern: number | number[]) => boolean };
    if (typeof nav.vibrate === 'function') nav.vibrate(ms);
  } catch {
    // ignore unsupported / blocked vibration
  }
}

export class InputController {
  private keys = new Set<string>();
  private mouseFire = false;
  private latchedRoll = false;
  private latchedItem = false;

  // Double-tap left/right for Barrel Roll!
  private lastLeftTapMs = 0;
  private lastRightTapMs = 0;

  // Mobile virtual joystick & touch button states
  private touchSteer = 0;
  private touchPitch = 0;
  private touchDrift = false;
  private touchFire = false;

  private seq = 0;
  private enabled = false;
  private onFirstGesture: () => void;
  private canvasEl: HTMLElement;

  constructor(canvasEl: HTMLElement, onFirstGesture: () => void) {
    this.canvasEl = canvasEl;
    this.onFirstGesture = onFirstGesture;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    canvasEl.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    canvasEl.addEventListener('contextmenu', this.handleContextMenu);

    // iPhone Safari hardening: unlock audio on the very first touch anywhere,
    // and block pinch / double-tap zoom + long-press callouts on the game surface.
    window.addEventListener('pointerdown', this.handleAnyGesture, { passive: true, capture: true });
    window.addEventListener('touchstart', this.handleAnyGesture, { passive: true, capture: true });
    window.addEventListener('keydown', this.handleAnyGesture, { passive: true, capture: true });
    document.addEventListener('gesturestart', this.preventGesture, { passive: false } as AddEventListenerOptions);
    document.addEventListener('gesturechange', this.preventGesture, { passive: false } as AddEventListenerOptions);
    document.addEventListener('dblclick', this.preventGesture, { passive: false });
    document.addEventListener('visibilitychange', this.handleVisibility);
    window.addEventListener('pagehide', this.handleBlur);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.resetAllInputs();
    }
  }

  setTouchStick(steer: number, pitch: number): void {
    this.onFirstGesture();
    this.touchSteer = Math.max(-1, Math.min(1, steer));
    this.touchPitch = Math.max(-1, Math.min(1, pitch));
  }

  setTouchFire(active: boolean): void {
    this.onFirstGesture();
    this.touchFire = active;
  }

  setTouchDrift(active: boolean): void {
    this.onFirstGesture();
    this.touchDrift = active;
  }

  triggerRoll(): void {
    this.onFirstGesture();
    this.latchedRoll = true;
  }

  triggerItem(): void {
    this.onFirstGesture();
    this.latchedItem = true;
  }

  sampleInput(): PlayerInput {
    let keySteer = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) keySteer -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) keySteer += 1;

    let keyPitch = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) keyPitch += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) keyPitch -= 1;

    const steer = Math.abs(this.touchSteer) > 0.05 ? this.touchSteer : keySteer;
    const pitch = Math.abs(this.touchPitch) > 0.05 ? this.touchPitch : keyPitch;

    const drift =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchDrift;
    const fire = this.keys.has('Space') || this.mouseFire || this.touchFire;
    const roll = this.latchedRoll;
    const useItem = this.latchedItem;

    this.latchedRoll = false;
    this.latchedItem = false;

    return {
      seq: ++this.seq,
      steer,
      pitch,
      drift,
      fire,
      roll,
      useItem,
    };
  }

  private resetAllInputs(): void {
    this.keys.clear();
    this.mouseFire = false;
    this.touchSteer = 0;
    this.touchPitch = 0;
    this.touchDrift = false;
    this.touchFire = false;
    this.latchedRoll = false;
    this.latchedItem = false;
  }

  private isTypingInField(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
  }

  private handleAnyGesture = (): void => {
    this.onFirstGesture();
  };

  private preventGesture = (e: Event): void => {
    const target = e.target;
    if (target instanceof HTMLElement && this.isTypingInField(target)) return;
    if (e.cancelable) e.preventDefault();
  };

  private handleVisibility = (): void => {
    if (document.visibilityState === 'hidden') {
      this.resetAllInputs();
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.onFirstGesture();
    if (!this.enabled || this.isTypingInField(e.target)) return;

    const code = e.code;
    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (!e.repeat) {
      const now = performance.now();
      if (code === 'KeyQ' || code === 'KeyE') {
        this.latchedRoll = true;
      } else if (code === 'KeyF' || code === 'Enter') {
        this.latchedItem = true;
      } else if (code === 'KeyA' || code === 'ArrowLeft') {
        if (now - this.lastLeftTapMs < 260) {
          this.latchedRoll = true;
        }
        this.lastLeftTapMs = now;
      } else if (code === 'KeyD' || code === 'ArrowRight') {
        if (now - this.lastRightTapMs < 260) {
          this.latchedRoll = true;
        }
        this.lastRightTapMs = now;
      }
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.mouseFire = false;
    this.touchDrift = false;
    this.touchFire = false;
  };

  private handleMouseDown = (e: MouseEvent): void => {
    this.onFirstGesture();
    if (!this.enabled) return;
    if (e.button === 0) {
      this.mouseFire = true;
    } else if (e.button === 2) {
      this.latchedItem = true;
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mouseFire = false;
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.enabled) e.preventDefault();
  };

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.canvasEl.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.canvasEl.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('pointerdown', this.handleAnyGesture, { capture: true } as EventListenerOptions);
    window.removeEventListener('touchstart', this.handleAnyGesture, { capture: true } as EventListenerOptions);
    window.removeEventListener('keydown', this.handleAnyGesture, { capture: true } as EventListenerOptions);
    document.removeEventListener('gesturestart', this.preventGesture);
    document.removeEventListener('gesturechange', this.preventGesture);
    document.removeEventListener('dblclick', this.preventGesture);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    window.removeEventListener('pagehide', this.handleBlur);
  }
}
