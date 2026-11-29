/**
 * @module platform/ui/useMobileKeyboardOpen
 * Mobile on-screen keyboard visibility detector combining `window.visualViewport` height
 * shrinkage, `window.innerHeight` baseline tracking (for Android Chrome `resizes-content`),
 * and active editable input focus awareness. Keeps floating bottom bars/docks/FABs out of
 * the visible area above the mobile keyboard without affecting desktop layouts.
 */
import { useEffect, useRef, useState } from 'react';

/** Maximum viewport width (CSS px) treated as a mobile/compact touch layout. */
const MOBILE_VIEWPORT_MAX_WIDTH_PX = 768;

/**
 * Minimum viewport height reduction (CSS px) required alongside an actively focused
 * editable control to infer an open mobile software keyboard.
 * Set strictly above Safari/Chrome dynamic address-bar/toolbar collapse & expansion (~50–120px)
 * while remaining well below typical mobile software keyboards (~240–380px).
 */
const KEYBOARD_HEIGHT_DROP_PX = 140;

/** Input types that do NOT summon a soft text keyboard on mobile devices. */
const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/**
 * Determines whether a DOM element is an editable control that opens the mobile soft keyboard.
 * @param {Element | null} element - Active/focused DOM element.
 * @returns {boolean} `true` when focusing `element` typically invokes a soft keyboard.
 */
export function isEditableKeyboardElement(element: Element | null): boolean {
  if (!element) return false;
  if (element instanceof HTMLTextAreaElement) {
    return !element.readOnly && !element.disabled;
  }
  if (element instanceof HTMLInputElement) {
    if (element.readOnly || element.disabled) return false;
    const type = (element.type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  if (element instanceof HTMLElement && element.isContentEditable) {
    return true;
  }
  return false;
}

function getViewportMetrics(): {
  width: number;
  height: number;
  windowHeight: number;
  scale: number;
} {
  const vv = globalThis.visualViewport;
  const windowHeight = globalThis.innerHeight || 0;
  const windowWidth = globalThis.innerWidth || 0;
  const scale = vv && Number.isFinite(vv.scale) && vv.scale > 0 ? vv.scale : 1;
  // Normalize visualViewport height by pinch/page zoom scale so browser zoom never mimics a soft keyboard
  const scaledHeight =
    vv && Number.isFinite(vv.height) && vv.height > 0 ? vv.height * scale : windowHeight;
  return {
    width: vv && Number.isFinite(vv.width) && vv.width > 0 ? vv.width * scale : windowWidth,
    height: Math.min(windowHeight || scaledHeight, scaledHeight),
    windowHeight,
    scale,
  };
}

/**
 * React hook returning `true` while a mobile on-screen keyboard is detected via
 * `visualViewport` / `innerHeight` height reduction on mobile viewports.
 * Smoothly returns to `false` once the keyboard closes and viewport height recovers.
 * @returns {boolean} Whether the mobile on-screen keyboard is currently open.
 */
export function useMobileKeyboardOpen(): boolean {
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const baselineHeightRef = useRef<number>(0);
  const lastWidthRef = useRef<number>(0);

  useEffect(() => {
    const initial = getViewportMetrics();
    baselineHeightRef.current = Math.max(initial.height, initial.windowHeight);
    lastWidthRef.current = initial.width;
    let focusOutTimerId: ReturnType<typeof setTimeout> | null = null;

    const evaluate = (): void => {
      const { width, height, windowHeight } = getViewportMetrics();
      const layoutHeight = document.documentElement?.clientHeight || windowHeight;

      // Reset baseline on device rotation or desktop window width resize
      if (Math.abs(width - lastWidthRef.current) > 40) {
        baselineHeightRef.current = Math.max(height, windowHeight, layoutHeight);
        lastWidthRef.current = width;
      } else {
        const observedMax = Math.max(height, windowHeight, layoutHeight);
        if (observedMax > baselineHeightRef.current) {
          baselineHeightRef.current = observedMax;
        }
      }

      const isCoarsePointer =
        typeof globalThis.matchMedia === 'function' &&
        globalThis.matchMedia('(pointer: coarse)').matches;
      const isMobileViewport = width <= MOBILE_VIEWPORT_MAX_WIDTH_PX || isCoarsePointer;

      if (!isMobileViewport) {
        setKeyboardOpen(false);
        return;
      }

      const editableFocused = isEditableKeyboardElement(document.activeElement);
      // Never hide floating chrome when no editable text/search/textarea input is focused
      // (prevents Safari/Chrome dynamic toolbar shifts during scroll or map gestures from
      // falsely triggering keyboard-open state).
      if (!editableFocused) {
        setKeyboardOpen(false);
        return;
      }

      const dropFromBaseline = baselineHeightRef.current - height;
      const dropFromWindow = windowHeight - height;
      const dropFromLayout = layoutHeight - height;
      const effectiveDrop = Math.max(dropFromBaseline, dropFromWindow, dropFromLayout);

      setKeyboardOpen(effectiveDrop >= KEYBOARD_HEIGHT_DROP_PX);
    };

    const handleFocusOut = (): void => {
      evaluate();
      // Re-evaluate on the next tick once `document.activeElement` settles after blur
      if (focusOutTimerId !== null) {
        clearTimeout(focusOutTimerId);
      }
      focusOutTimerId = setTimeout(() => {
        focusOutTimerId = null;
        evaluate();
      }, 0);
    };

    evaluate();

    const vv = globalThis.visualViewport;
    vv?.addEventListener('resize', evaluate);
    globalThis.addEventListener('resize', evaluate);
    document.addEventListener('focusin', evaluate);
    document.addEventListener('focusout', handleFocusOut);

    return () => {
      if (focusOutTimerId !== null) {
        clearTimeout(focusOutTimerId);
      }
      vv?.removeEventListener('resize', evaluate);
      globalThis.removeEventListener('resize', evaluate);
      document.removeEventListener('focusin', evaluate);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  return keyboardOpen;
}
