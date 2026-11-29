/**
 * @module platform/ui/__tests__/useMobileKeyboardOpen.test
 * Unit tests verifying `useMobileKeyboardOpen` and `isEditableKeyboardElement` across
 * iOS Safari (`visualViewport` shrink only), Android Chrome (both `innerHeight` and
 * `visualViewport` shrink), desktop viewports, and editable vs non-editable inputs.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isEditableKeyboardElement, useMobileKeyboardOpen } from '../useMobileKeyboardOpen';
import { computeVisualViewportBottomOffset } from '../useVisualViewportBottomOffset';

function KeyboardProbe(): React.JSX.Element {
  const open = useMobileKeyboardOpen();
  return (
    <div>
      <span data-testid="keyboard-state">{open ? 'open' : 'closed'}</span>
      <input aria-label="Text field" type="text" />
      <input aria-label="Range slider" type="range" />
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useMobileKeyboardOpen', () => {
  it('identifies editable text controls vs non-keyboard controls accurately', () => {
    const textInput = document.createElement('input');
    textInput.type = 'text';
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    const textarea = document.createElement('textarea');
    const rangeInput = document.createElement('input');
    rangeInput.type = 'range';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    const button = document.createElement('button');

    expect(isEditableKeyboardElement(textInput)).toBe(true);
    expect(isEditableKeyboardElement(searchInput)).toBe(true);
    expect(isEditableKeyboardElement(textarea)).toBe(true);
    expect(isEditableKeyboardElement(rangeInput)).toBe(false);
    expect(isEditableKeyboardElement(checkbox)).toBe(false);
    expect(isEditableKeyboardElement(button)).toBe(false);
    expect(isEditableKeyboardElement(null)).toBe(false);
  });

  it('detects mobile keyboard open/close only when an editable input is focused and viewport shrinks substantially, ignoring toolbar shifts and desktop', () => {
    const vvListeners = new Set<() => void>();
    const mockVV = {
      width: 390,
      height: 844,
      scale: 1,
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === 'resize') vvListeners.add(cb);
      }),
      removeEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === 'resize') vvListeners.delete(cb);
      }),
    };

    const origVV = globalThis.visualViewport;
    const origInnerW = globalThis.innerWidth;
    const origInnerH = globalThis.innerHeight;

    Object.defineProperty(globalThis, 'visualViewport', { configurable: true, value: mockVV });
    Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: 844 });

    try {
      render(<KeyboardProbe />);
      const textInput = screen.getByLabelText('Text field');
      const rangeInput = screen.getByLabelText('Range slider');
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('closed');

      // 0. Safari toolbar expand/collapse during scroll or Map navigation WITHOUT an editable input focused
      // MUST NEVER report keyboard open, even for a large height shift
      act(() => {
        mockVV.height = 680;
        for (const cb of vvListeners) cb();
      });
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('closed');

      // Non-text control focused + height shrink must ALSO stay closed
      act(() => {
        rangeInput.focus();
        mockVV.height = 480;
        for (const cb of vvListeners) cb();
      });
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('closed');

      // Small toolbar shift (~100px < 140px) even while a text input is focused stays closed
      act(() => {
        textInput.focus();
        mockVV.height = 744;
        for (const cb of vvListeners) cb();
      });
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('closed');

      // 1. iOS Safari model: editable text input focused + visualViewport shrinks 844 -> 480
      act(() => {
        textInput.focus();
        mockVV.height = 480;
        for (const cb of vvListeners) cb();
      });
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('open');

      // Blurring the input immediately restores floating chrome even before viewport finishes animating
      act(() => {
        textInput.blur();
      });
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('closed');

      // Keyboard closes -> returns to closed
      act(() => {
        textInput.focus();
        mockVV.height = 844;
        for (const cb of vvListeners) cb();
      });
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('closed');

      // 2. Android Chrome model: editable input focused + both window.innerHeight and visualViewport shrink 844 -> 480
      act(() => {
        textInput.focus();
        Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: 480 });
        mockVV.height = 480;
        globalThis.dispatchEvent(new Event('resize'));
      });
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('open');

      // Keyboard closes -> restores cleanly
      act(() => {
        Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: 844 });
        mockVV.height = 844;
        globalThis.dispatchEvent(new Event('resize'));
      });
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('closed');

      // 3. Desktop viewport (1280px wide) ignores height shrink even with focused input
      act(() => {
        Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 1280 });
        Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: 900 });
        mockVV.width = 1280;
        mockVV.height = 900;
        globalThis.dispatchEvent(new Event('resize'));
      });
      act(() => {
        textInput.focus();
        Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: 520 });
        mockVV.height = 520;
        globalThis.dispatchEvent(new Event('resize'));
      });
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('closed');

      // 4. Mobile browser page/pinch zoom (scale > 1.0) shrinks visualViewport.height proportionally
      // without opening a keyboard — normalized height stays ~844 so dock/+ button stay visible
      act(() => {
        Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 390 });
        Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: 844 });
        mockVV.width = 390;
        mockVV.height = 844;
        mockVV.scale = 1;
        globalThis.dispatchEvent(new Event('resize'));
      });
      act(() => {
        textInput.focus();
        mockVV.width = 339;
        mockVV.height = 734;
        mockVV.scale = 1.15;
        for (const cb of vvListeners) cb();
      });
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('closed');
    } finally {
      Object.defineProperty(globalThis, 'visualViewport', { configurable: true, value: origVV });
      Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: origInnerW });
      Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: origInnerH });
    }
  });

  it('computes visualViewport bottom offset accurately and clamps extreme Safari spikes', () => {
    expect(computeVisualViewportBottomOffset(844, null)).toBe(0);
    expect(
      computeVisualViewportBottomOffset(844, { height: 844, offsetTop: 0 }),
    ).toBe(0);
    expect(
      computeVisualViewportBottomOffset(844, { height: 800, offsetTop: 10 }),
    ).toBe(34);
    expect(
      computeVisualViewportBottomOffset(844, { height: 500, offsetTop: 0 }),
    ).toBe(140);
    // Ignores negative / sub-pixel deltas cleanly
    expect(
      computeVisualViewportBottomOffset(844, { height: 843.5, offsetTop: 0 }),
    ).toBe(0);
    expect(
      computeVisualViewportBottomOffset(844, { height: 860, offsetTop: 0 }),
    ).toBe(0);
  });
});
