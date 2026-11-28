/**
 * @module platform/ui/useAutoCenterFocusedField
 * Automatically scrolls the focused `<input>`, `<textarea>`, or `<select>` into the
 * vertical center of its scrollable container after `focusin` and `window.visualViewport`
 * resize settles, keeping lower form fields clearly visible above the mobile software keyboard.
 */
import { useEffect, type RefObject } from 'react';

const FOCUS_CENTER_DEBOUNCE_MS = 180;

const IGNORED_INPUT_TYPES = new Set([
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
 * Determines whether a focused element is a form control that should be centered
 * vertically above the mobile keyboard.
 * @param {Element | null} element - Candidate DOM element.
 * @returns {boolean} `true` for focusable text/number/date inputs, textareas, and selects.
 */
export function isCenterableFormField(element: Element | null): element is HTMLElement {
  if (!(element instanceof HTMLElement)) return false;
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
    return !element.disabled;
  }
  if (element instanceof HTMLInputElement) {
    if (element.disabled || element.readOnly) return false;
    const type = (element.type || 'text').toLowerCase();
    return !IGNORED_INPUT_TYPES.has(type);
  }
  return false;
}

/**
 * Smoothly scrolls `element` into the vertical center of `scrollContainer` (taking
 * `window.visualViewport` height into account when available), falling back to
 * `element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })`.
 * @param {HTMLElement} element - Focused form control.
 * @param {HTMLElement | null} scrollContainer - Scrollable ancestor container, if any.
 * @returns {void}
 */
export function centerElementInScrollContainer(
  element: HTMLElement,
  scrollContainer: HTMLElement | null,
): void {
  if (scrollContainer && scrollContainer.scrollHeight > scrollContainer.clientHeight) {
    const containerRect = scrollContainer.getBoundingClientRect();
    const fieldRect = element.getBoundingClientRect();

    if (containerRect.height > 0 && fieldRect.height > 0) {
      const vv = globalThis.visualViewport;
      const visibleTop = containerRect.top;
      const visibleBottom =
        vv && Number.isFinite(vv.height) && vv.height > 0
          ? Math.min(containerRect.bottom, (vv.offsetTop || 0) + vv.height)
          : containerRect.bottom;
      const visibleHeight = Math.max(0, visibleBottom - visibleTop);

      if (visibleHeight > 0) {
        const fieldCenterY = fieldRect.top + fieldRect.height / 2;
        const targetCenterY = visibleTop + visibleHeight / 2;
        const deltaY = fieldCenterY - targetCenterY;
        const maxScrollTop = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
        const nextTop = Math.max(0, Math.min(maxScrollTop, Math.round(scrollContainer.scrollTop + deltaY)));

        if (typeof scrollContainer.scrollTo === 'function') {
          scrollContainer.scrollTo({ top: nextTop, behavior: 'smooth' });
        } else {
          scrollContainer.scrollTop = nextTop;
        }
        return;
      }
    }
  }

  if (typeof element.scrollIntoView === 'function') {
    element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
  }
}

/**
 * React hook attaching `focusin` and `window.visualViewport` resize listeners to a
 * scrollable form container so focused fields smoothly center above the mobile keyboard.
 * @param {RefObject<HTMLElement | null>} containerRef - Ref to the scrollable container.
 * @param {boolean} [enabled] - Whether listeners are active (e.g., modal `open` state).
 * @returns {void}
 */
export function useAutoCenterFocusedField(
  containerRef: RefObject<HTMLElement | null>,
  enabled: boolean = true,
): void {
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !enabled) return;

    let timerId: ReturnType<typeof globalThis.setTimeout> | null = null;
    let rafId: number | null = null;

    const clearPending = (): void => {
      if (timerId !== null) {
        globalThis.clearTimeout(timerId);
        timerId = null;
      }
      if (rafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const scheduleCenter = (target: HTMLElement): void => {
      clearPending();
      timerId = globalThis.setTimeout(() => {
        timerId = null;
        const run = (): void => {
          rafId = null;
          if (document.activeElement === target && container.contains(target)) {
            centerElementInScrollContainer(target, container);
          }
        };
        if (typeof globalThis.requestAnimationFrame === 'function') {
          rafId = globalThis.requestAnimationFrame(run);
        } else {
          run();
        }
      }, FOCUS_CENTER_DEBOUNCE_MS);
    };

    const handleFocusIn = (event: FocusEvent): void => {
      const target = event.target instanceof Element ? event.target : null;
      if (!isCenterableFormField(target)) return;
      scheduleCenter(target);
    };

    const handleViewportResize = (): void => {
      const active = document.activeElement;
      if (isCenterableFormField(active) && container.contains(active)) {
        scheduleCenter(active);
      }
    };

    container.addEventListener('focusin', handleFocusIn);
    const vv = globalThis.visualViewport;
    vv?.addEventListener('resize', handleViewportResize);

    return () => {
      clearPending();
      container.removeEventListener('focusin', handleFocusIn);
      vv?.removeEventListener('resize', handleViewportResize);
    };
  }, [containerRef, enabled]);
}
