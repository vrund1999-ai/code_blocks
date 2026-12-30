// Fits the toolbar on one line (UX-17). How much room its words need depends on
// fonts, the account's email and what there is to say, so rather than guess from
// the window's width, this measures: words are dropped a step at a time until
// the last button is inside. Each step is a set of rules in styles.css.

import { useLayoutEffect, useRef } from 'react';

const STEPS = 6;

export function useFitToolbar() {
  const ref = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const bar = ref.current!;
    const fits = () =>
      bar.lastElementChild!.getBoundingClientRect().right <=
      bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight) + 0.5;
    const fit = () => {
      const steps: number[] = [];
      bar.dataset.compact = '';
      // On a phone the toolbar wraps instead, with every step taken (styles.css).
      if (window.matchMedia('(max-width: 767px)').matches) {
        bar.dataset.compact = Array.from({ length: STEPS }, (_, i) => i + 1).join(' ');
        return;
      }
      while (steps.length < STEPS && !fits()) {
        steps.push(steps.length + 1);
        bar.dataset.compact = steps.join(' ');
      }
    };
    fit();
    // A step can change the bar's height, which mustn't happen while the observer
    // is still reporting sizes, so this waits for the next frame.
    let frame = 0;
    const resized = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    resized.observe(bar);
    // Words come and go: a problem message, the account, a badge on a button.
    // Attributes aren't watched, so `fit` doesn't set itself off.
    const changed = new MutationObserver(fit);
    changed.observe(bar, { childList: true, subtree: true, characterData: true });
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      changed.disconnect();
    };
  }, []);

  return ref;
}
