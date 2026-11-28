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

  it('detects mobile keyboard open/close on iOS visualViewport shrink and Android innerHeight shrink, while ignoring desktop', () => {
    const vvListeners = new Set<() => void>();
    const mockVV = {
      width: 390,
      height: 844,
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
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('closed');

      // 1. iOS Safari model: window.innerHeight stays 844 while visualViewport shrinks to 480
      act(() => {
        mockVV.height = 480;
        for (const cb of vvListeners) cb();
      });
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('open');

      // Keyboard closes -> returns to closed
      act(() => {
        mockVV.height = 844;
        for (const cb of vvListeners) cb();
      });
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('closed');

      // 2. Android Chrome model: both window.innerHeight and visualViewport shrink from 844 to 480
      act(() => {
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

      // 3. Desktop viewport (1280px wide) ignores height shrink
      act(() => {
        Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 1280 });
        Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: 900 });
        mockVV.width = 1280;
        mockVV.height = 900;
        globalThis.dispatchEvent(new Event('resize'));
      });
      act(() => {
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
        (mockVV as { scale?: number }).scale = 1;
        globalThis.dispatchEvent(new Event('resize'));
      });
      act(() => {
        mockVV.width = 339;
        mockVV.height = 734;
        (mockVV as { scale?: number }).scale = 1.15;
        for (const cb of vvListeners) cb();
      });
      expect(screen.getByTestId('keyboard-state')).toHaveTextContent('closed');
    } finally {
      Object.defineProperty(globalThis, 'visualViewport', { configurable: true, value: origVV });
      Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: origInnerW });
      Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: origInnerH });
    }
  });

  it('computes visualViewport bottom offset accurately across Safari toolbar shifts and zoom levels', () => {
    expect(computeVisualViewportBottomOffset(844, null)).toBe(0);
    expect(
      computeVisualViewportBottomOffset(844, { height: 844, offsetTop: 0 }),
    ).toBe(0);
    expect(
      computeVisualViewportBottomOffset(844, { height: 800, offsetTop: 10 }),
    ).toBe(34);
    // Ignores negative / sub-pixel deltas cleanly
    expect(
      computeVisualViewportBottomOffset(844, { height: 843.5, offsetTop: 0 }),
    ).toBe(0);
    expect(
      computeVisualViewportBottomOffset(844, { height: 860, offsetTop: 0 }),
    ).toBe(0);
  });
});
