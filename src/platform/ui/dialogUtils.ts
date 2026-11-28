/**
 * @module platform/ui/dialogUtils
 * Progressive-enhancement light-dismiss and mobile visualViewport helper for native
 * `<dialog closedby="any">` modals, preventing accidental backdrop dismissal during
 * touch scrolling or drags and keeping modal height adapted to mobile on-screen keyboards.
 */
import { useEffect, type RefObject } from 'react';

/**
 * Maximum pointer travel (in CSS pixels) between `pointerdown` and `pointerup`
 * still considered a deliberate backdrop tap rather than a scroll or drag gesture.
 */
const MAX_TAP_MOVEMENT_PX = 10;

function isPointerOutsideDialog(event: PointerEvent, dialog: HTMLDialogElement): boolean {
  const rect = dialog.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

/**
 * Synchronizes a React `open` boolean with a native `<dialog>` element via `showModal()`,
 * cleans `returnValue` on close, syncs `--dd-visual-vh` from `window.visualViewport`
 * for mobile keyboard resilience, and attaches a drag-safe `closedby="any"` tap fallback.
 * @param {RefObject<HTMLDialogElement | null>} dialogRef - Ref to the native `<dialog>`.
 * @param {boolean} open - Controlled visibility flag.
 * @param {() => void} onClose - Callback invoked when the modal closes.
 * @param {boolean} [allowLightDismiss] - Whether outside-tap light dismiss is active.
 * @returns {void}
 */
export function useNativeModalDialog(
  dialogRef: RefObject<HTMLDialogElement | null>,
  open: boolean,
  onClose: () => void,
  allowLightDismiss: boolean = true,
): void {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    } else if (!open && dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [dialogRef, open]);

  // Keep modal max-height synced with the visible mobile viewport when the on-screen keyboard opens
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;

    const visualViewport = globalThis.visualViewport;
    if (!visualViewport) return;

    const syncVisualViewportHeight = (): void => {
      if (Number.isFinite(visualViewport.height) && visualViewport.height > 0) {
        dialog.style.setProperty('--dd-visual-vh', `${Math.round(visualViewport.height)}px`);
      }
    };

    syncVisualViewportHeight();
    visualViewport.addEventListener('resize', syncVisualViewportHeight);

    return () => {
      visualViewport.removeEventListener('resize', syncVisualViewportHeight);
      dialog.style.removeProperty('--dd-visual-vh');
    };
  }, [dialogRef, open]);

  // Prevent accidental multi-touch pinch zoom inside open modal dialogs on mobile browsers
  // (single-finger vertical scrolling with touches.length === 1 is never intercepted).
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;

    const handleMultiTouchMove = (event: TouchEvent): void => {
      if (event.touches.length > 1) {
        event.preventDefault();
      }
    };
    const handleSafariGestureStart = (event: Event): void => {
      event.preventDefault();
    };

    dialog.addEventListener('touchmove', handleMultiTouchMove, { passive: false });
    dialog.addEventListener('gesturestart', handleSafariGestureStart);

    return () => {
      dialog.removeEventListener('touchmove', handleMultiTouchMove);
      dialog.removeEventListener('gesturestart', handleSafariGestureStart);
    };
  }, [dialogRef, open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = (): void => {
      dialog.returnValue = '';
      onClose();
    };

    dialog.addEventListener('close', handleClose);

    // Fallback for browsers without native <dialog closedby="any"> (e.g., Safari).
    // Only dismiss on a stationary backdrop tap where BOTH pointerdown and pointerup
    // share the same primary pointerId directly on <dialog> outside its bounding box
    // and move <= MAX_TAP_MOVEMENT_PX, so touch-scroll drags near dialog edges or
    // interactions inside form controls/sliders/selects never cause accidental dismissal.
    let activePointerId: number | null = null;
    let downX = 0;
    let downY = 0;
    let movedBeyondTapThreshold = false;

    const resetGesture = (): void => {
      activePointerId = null;
      movedBeyondTapThreshold = false;
    };

    const handlePointerDown = (event: PointerEvent): void => {
      if (!allowLightDismiss || !event.isPrimary) {
        resetGesture();
        return;
      }
      if (event.target === dialog && isPointerOutsideDialog(event, dialog)) {
        activePointerId = event.pointerId;
        downX = event.clientX;
        downY = event.clientY;
        movedBeyondTapThreshold = false;
      } else {
        resetGesture();
      }
    };

    const handlePointerMove = (event: PointerEvent): void => {
      if (activePointerId === null || event.pointerId !== activePointerId) return;
      if (Math.hypot(event.clientX - downX, event.clientY - downY) > MAX_TAP_MOVEMENT_PX) {
        movedBeyondTapThreshold = true;
      }
    };

    const handlePointerUp = (event: PointerEvent): void => {
      if (
        !allowLightDismiss ||
        !event.isPrimary ||
        activePointerId === null ||
        event.pointerId !== activePointerId
      ) {
        resetGesture();
        return;
      }

      const travelDistance = Math.hypot(event.clientX - downX, event.clientY - downY);
      const isGenuineBackdropTap =
        !movedBeyondTapThreshold &&
        travelDistance <= MAX_TAP_MOVEMENT_PX &&
        event.target === dialog &&
        isPointerOutsideDialog(event, dialog);

      resetGesture();

      if (isGenuineBackdropTap && dialog.open) {
        dialog.close();
      }
    };

    const needsClosedByFallback = !('closedBy' in HTMLDialogElement.prototype);
    if (needsClosedByFallback && allowLightDismiss) {
      dialog.addEventListener('pointerdown', handlePointerDown);
      dialog.addEventListener('pointermove', handlePointerMove, { passive: true });
      dialog.addEventListener('pointerup', handlePointerUp);
      dialog.addEventListener('pointercancel', resetGesture);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      if (needsClosedByFallback && allowLightDismiss) {
        dialog.removeEventListener('pointerdown', handlePointerDown);
        dialog.removeEventListener('pointermove', handlePointerMove);
        dialog.removeEventListener('pointerup', handlePointerUp);
        dialog.removeEventListener('pointercancel', resetGesture);
      }
    };
  }, [dialogRef, onClose, allowLightDismiss]);
}
