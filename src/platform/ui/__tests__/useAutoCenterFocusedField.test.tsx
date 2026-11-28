/**
 * @module platform/ui/__tests__/useAutoCenterFocusedField.test
 * Unit tests verifying mobile keyboard focus auto-centering on `focusin` and
 * `window.visualViewport` resize events, including scroll container math and
 * `scrollIntoView` fallback behavior.
 */
import { useRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  centerElementInScrollContainer,
  isCenterableFormField,
  useAutoCenterFocusedField,
} from '../useAutoCenterFocusedField';

function TestScrollForm({ enabled = true }: { enabled?: boolean }): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null);
  useAutoCenterFocusedField(containerRef, enabled);

  return (
    <div ref={containerRef} data-testid="scroll-container" style={{ overflowY: 'auto' }}>
      <input type="text" aria-label="First name" />
      <input type="range" aria-label="Rating slider" />
      <textarea aria-label="Highlights & Memories" />
    </div>
  );
}

describe('useAutoCenterFocusedField', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('classifies text inputs, textareas, and selects as centerable while ignoring range/checkbox/disabled fields', () => {
    const textInput = document.createElement('input');
    textInput.type = 'text';
    const rangeInput = document.createElement('input');
    rangeInput.type = 'range';
    const disabledInput = document.createElement('input');
    disabledInput.disabled = true;
    const textarea = document.createElement('textarea');
    const select = document.createElement('select');
    const button = document.createElement('button');

    expect(isCenterableFormField(textInput)).toBe(true);
    expect(isCenterableFormField(textarea)).toBe(true);
    expect(isCenterableFormField(select)).toBe(true);
    expect(isCenterableFormField(rangeInput)).toBe(false);
    expect(isCenterableFormField(disabledInput)).toBe(false);
    expect(isCenterableFormField(button)).toBe(false);
    expect(isCenterableFormField(null)).toBe(false);
  });

  it('calculates centered scroll offset using visualViewport height when scrollable container overflows', () => {
    vi.stubGlobal('visualViewport', { height: 420, offsetTop: 0 });

    const container = document.createElement('div');
    const textarea = document.createElement('textarea');
    container.appendChild(textarea);

    Object.defineProperty(container, 'scrollHeight', { value: 1600, configurable: true });
    Object.defineProperty(container, 'clientHeight', { value: 380, configurable: true });
    container.scrollTop = 100;

    const scrollToSpy = vi.fn();
    container.scrollTo = scrollToSpy;

    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
      top: 40,
      bottom: 420,
      left: 0,
      right: 390,
      width: 390,
      height: 380,
      x: 0,
      y: 40,
      toJSON: () => ({}),
    });

    vi.spyOn(textarea, 'getBoundingClientRect').mockReturnValue({
      top: 500,
      bottom: 580,
      left: 16,
      right: 374,
      width: 358,
      height: 80,
      x: 16,
      y: 500,
      toJSON: () => ({}),
    });

    centerElementInScrollContainer(textarea, container);

    // visibleHeight = 420 - 40 = 380 -> targetCenterY = 40 + 190 = 230
    // fieldCenterY = 540 -> deltaY = +310 -> nextTop = 100 + 310 = 410
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 410, behavior: 'smooth' });
  });

  it('centers focused textarea after debounce on focusin and re-centers on visualViewport resize', () => {
    vi.useFakeTimers();
    const vvListeners = new Set<() => void>();
    vi.stubGlobal('visualViewport', {
      height: 460,
      offsetTop: 0,
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === 'resize') vvListeners.add(cb);
      }),
      removeEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === 'resize') vvListeners.delete(cb);
      }),
    });

    render(<TestScrollForm enabled />);
    const textarea = screen.getByLabelText('Highlights & Memories') as HTMLTextAreaElement;
    const rangeSlider = screen.getByLabelText('Rating slider') as HTMLInputElement;
    const scrollIntoViewSpy = vi.fn();
    textarea.scrollIntoView = scrollIntoViewSpy;
    rangeSlider.scrollIntoView = vi.fn();

    // Focusing a range slider must NOT trigger centering
    rangeSlider.focus();
    fireEvent.focusIn(rangeSlider);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(rangeSlider.scrollIntoView).not.toHaveBeenCalled();

    // Focusing a textarea debounces then smoothly centers it
    textarea.focus();
    fireEvent.focusIn(textarea);
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(scrollIntoViewSpy).toHaveBeenCalledTimes(1);
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'center',
      inline: 'nearest',
    });

    // Subsequent visualViewport resize while textarea stays focused re-centers it
    act(() => {
      for (const listener of vvListeners) listener();
      vi.advanceTimersByTime(250);
    });
    expect(scrollIntoViewSpy).toHaveBeenCalledTimes(2);
  });
});
