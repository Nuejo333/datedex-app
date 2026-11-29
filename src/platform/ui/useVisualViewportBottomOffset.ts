/**
 * @module platform/ui/useVisualViewportBottomOffset
 * Synchronizes `--dd-vv-bottom` CSS custom property from `window.visualViewport`
 * (`resize` and `scroll`) and `window.resize` so bottom-anchored floating controls
 * (bottom dock, floating `+` button, and map controls) remain aligned above the
 * visible bottom edge across Safari/mobile browser page zoom levels (`85%`, `100%`, `115%`+).
 */
import { useEffect } from 'react';

/**
 * Computes the non-negative pixel distance between the layout viewport bottom and
 * the active `visualViewport` bottom edge (e.g., during Safari page zoom or dynamic chrome shifts).
 * @param {number} innerHeight - `window.innerHeight` in CSS pixels.
 * @param {{ height: number; offsetTop: number } | null | undefined} visualViewport - Active `VisualViewport` metrics.
 * @returns {number} Clamped bottom offset in CSS pixels (`>= 0`).
 */
export function computeVisualViewportBottomOffset(
  innerHeight: number,
  visualViewport: { height: number; offsetTop: number } | null | undefined,
): number {
  if (
    !visualViewport ||
    !Number.isFinite(innerHeight) ||
    innerHeight <= 0 ||
    !Number.isFinite(visualViewport.height) ||
    visualViewport.height <= 0
  ) {
    return 0;
  }
  const offsetTop = Number.isFinite(visualViewport.offsetTop) ? visualViewport.offsetTop : 0;
  const rawBottomGap = innerHeight - (visualViewport.height + offsetTop);
  // Ignore tiny sub-pixel rounding jitter (< 1px) and clamp to a safe ceiling (<= 140px)
  // so transient Safari rubber-band overscroll or toolbar transitions never push the dock off-screen
  if (rawBottomGap <= 1) return 0;
  return Math.min(140, Math.round(rawBottomGap));
}

/**
 * React hook keeping `:root`'s `--dd-vv-bottom` custom property synchronized with
 * `window.visualViewport` `resize` and `scroll` events while the mobile keyboard is closed.
 * @param {boolean} isKeyboardOpen - When `true`, resets `--dd-vv-bottom` to `0px` because floating bars are hidden.
 * @returns {void}
 */
export function useVisualViewportBottomOffset(isKeyboardOpen: boolean): void {
  useEffect(() => {
    const root = document.documentElement;
    if (isKeyboardOpen) {
      root.style.setProperty('--dd-vv-bottom', '0px');
      return;
    }

    const syncOffset = (): void => {
      const vv = globalThis.visualViewport;
      const offsetPx = computeVisualViewportBottomOffset(globalThis.innerHeight || 0, vv);
      root.style.setProperty('--dd-vv-bottom', `${offsetPx}px`);
    };

    syncOffset();
    const vv = globalThis.visualViewport;
    vv?.addEventListener('resize', syncOffset);
    vv?.addEventListener('scroll', syncOffset);
    globalThis.addEventListener('resize', syncOffset);

    return () => {
      vv?.removeEventListener('resize', syncOffset);
      vv?.removeEventListener('scroll', syncOffset);
      globalThis.removeEventListener('resize', syncOffset);
    };
  }, [isKeyboardOpen]);
}
