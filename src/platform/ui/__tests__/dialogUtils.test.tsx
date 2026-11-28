/**
 * @module platform/ui/__tests__/dialogUtils.test
 * Unit tests verifying `useNativeModalDialog` backdrop light-dismiss safety:
 * stationary backdrop taps dismiss the modal, while touch-scroll drags near dialog edges,
 * drags starting inside form controls, and cancelled pointers never dismiss it, and
 * `window.visualViewport` resize updates `--dd-visual-vh` for mobile keyboard support.
 */
import { useRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useNativeModalDialog } from '../dialogUtils';

interface HarnessProps {
  open: boolean;
  onClose: () => void;
  allowLightDismiss?: boolean;
}

function DialogHarness({ open, onClose, allowLightDismiss = true }: HarnessProps): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null);
  useNativeModalDialog(ref, open, onClose, allowLightDismiss);
  return (
    <dialog ref={ref} data-testid="test-dialog">
      <div data-testid="inner-content">
        <input aria-label="Inner input" type="text" />
      </div>
    </dialog>
  );
}

function dispatchPointer(
  target: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  coords: { clientX: number; clientY: number; pointerId?: number; isPrimary?: boolean },
): void {
  const event = new MouseEvent(type, {
    bubbles: true,
    clientX: coords.clientX,
    clientY: coords.clientY,
  });
  Object.defineProperty(event, 'isPrimary', { value: coords.isPrimary ?? true });
  Object.defineProperty(event, 'pointerId', { value: coords.pointerId ?? 1 });
  fireEvent(target, event);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useNativeModalDialog', () => {
  it('closes on a genuine stationary backdrop tap but ignores edge touch-scroll drags, inner drags, and pointercancel', () => {
    const onClose = vi.fn();
    render(<DialogHarness open onClose={onClose} />);

    const dialog = screen.getByTestId('test-dialog') as HTMLDialogElement;
    const innerInput = screen.getByLabelText('Inner input');
    dialog.setAttribute('open', '');
    Object.defineProperty(dialog, 'open', { configurable: true, get: () => true });

    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({
      left: 16,
      top: 40,
      right: 374,
      bottom: 800,
      width: 358,
      height: 760,
      x: 16,
      y: 40,
      toJSON: () => ({}),
    });
    const closeSpy = vi.fn();
    dialog.close = closeSpy;

    // 1. Touch-scroll drag near the left backdrop gutter (45px vertical travel) must NOT dismiss
    dispatchPointer(dialog, 'pointerdown', { clientX: 6, clientY: 300, pointerId: 1 });
    dispatchPointer(dialog, 'pointermove', { clientX: 6, clientY: 255, pointerId: 1 });
    dispatchPointer(dialog, 'pointerup', { clientX: 6, clientY: 255, pointerId: 1 });
    expect(closeSpy).not.toHaveBeenCalled();

    // 2. Drag starting inside a form input and ending on the backdrop must NOT dismiss
    dispatchPointer(innerInput, 'pointerdown', { clientX: 100, clientY: 200, pointerId: 2 });
    dispatchPointer(dialog, 'pointerup', { clientX: 4, clientY: 20, pointerId: 2 });
    expect(closeSpy).not.toHaveBeenCalled();

    // 3. Cancelled touch gesture (browser handing off to native scroll) must NOT dismiss
    dispatchPointer(dialog, 'pointerdown', { clientX: 4, clientY: 120, pointerId: 3 });
    dispatchPointer(dialog, 'pointercancel', { clientX: 4, clientY: 120, pointerId: 3 });
    dispatchPointer(dialog, 'pointerup', { clientX: 4, clientY: 120, pointerId: 3 });
    expect(closeSpy).not.toHaveBeenCalled();

    // 4. Genuine stationary tap on the backdrop (<= 10px travel) DOES dismiss
    dispatchPointer(dialog, 'pointerdown', { clientX: 4, clientY: 20, pointerId: 4 });
    dispatchPointer(dialog, 'pointerup', { clientX: 7, clientY: 23, pointerId: 4 });
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('syncs --dd-visual-vh from window.visualViewport resize events and cleans up on close', () => {
    const listeners = new Set<() => void>();
    const mockVisualViewport = {
      height: 844,
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === 'resize') listeners.add(cb);
      }),
      removeEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === 'resize') listeners.delete(cb);
      }),
    };
    const originalVisualViewport = globalThis.visualViewport;
    Object.defineProperty(globalThis, 'visualViewport', {
      configurable: true,
      value: mockVisualViewport,
    });

    try {
      const { rerender } = render(<DialogHarness open onClose={vi.fn()} />);
      const dialog = screen.getByTestId('test-dialog') as HTMLDialogElement;
      expect(dialog.style.getPropertyValue('--dd-visual-vh')).toBe('844px');

      // Simulate mobile soft keyboard opening (visible viewport shrinks to 460px)
      mockVisualViewport.height = 460;
      for (const cb of listeners) {
        cb();
      }
      expect(dialog.style.getPropertyValue('--dd-visual-vh')).toBe('460px');

      // Closing cleans up listener and custom property
      rerender(<DialogHarness open={false} onClose={vi.fn()} />);
      expect(dialog.style.getPropertyValue('--dd-visual-vh')).toBe('');
      expect(mockVisualViewport.removeEventListener).toHaveBeenCalled();
    } finally {
      Object.defineProperty(globalThis, 'visualViewport', {
        configurable: true,
        value: originalVisualViewport,
      });
    }
  });

  it('blocks multi-touch pinch zoom and Safari gesturestart while allowing single-finger vertical touch scrolling', () => {
    render(<DialogHarness open onClose={vi.fn()} />);
    const dialog = screen.getByTestId('test-dialog');

    // Single-finger touchmove (vertical scroll) must NOT be prevented
    const singleTouch = new Event('touchmove', { bubbles: true, cancelable: true });
    Object.defineProperty(singleTouch, 'touches', { value: [{ identifier: 1 }] });
    dialog.dispatchEvent(singleTouch);
    expect(singleTouch.defaultPrevented).toBe(false);

    // Multi-touch pinch gesture (2 touches) MUST be prevented
    const pinchTouch = new Event('touchmove', { bubbles: true, cancelable: true });
    Object.defineProperty(pinchTouch, 'touches', {
      value: [{ identifier: 1 }, { identifier: 2 }],
    });
    dialog.dispatchEvent(pinchTouch);
    expect(pinchTouch.defaultPrevented).toBe(true);

    // Safari gesturestart MUST be prevented
    const gestureEvent = new Event('gesturestart', { bubbles: true, cancelable: true });
    dialog.dispatchEvent(gestureEvent);
    expect(gestureEvent.defaultPrevented).toBe(true);
  });
});
