// Keeps the browser's history in step with a published app's screens, so the
// Back button (or a phone's back gesture) returns to the screen before (RT-7).
// The app stays in charge of what's shown; each browser entry holds the screen
// and the screens before it.

export interface Screens {
  screenId: string;
  history: string[];
}

/** The parts of `window.history` used here. */
export interface BrowserHistory {
  pushState(state: unknown, unused: string): void;
  replaceState(state: unknown, unused: string): void;
  back(): void;
}

const isScreens = (state: unknown): state is { cbScreens: Screens } =>
  typeof (state as { cbScreens?: Screens } | null)?.cbScreens?.screenId === 'string';

export function followScreens(browser: BrowserHistory) {
  /** Steps back that *Go back* blocks asked for and the browser hasn't made yet. */
  let owed = 0;
  /** Screens opened while stepping back, to add once it's done. */
  let waiting: Screens[] = [];
  /** What the app shows now. */
  let current: Screens | null = null;

  const entry = (screens: Screens) => ({ cbScreens: screens });

  return {
    start(screens: Screens) {
      owed = 0;
      waiting = [];
      current = screens;
      browser.replaceState(entry(screens), '');
    },
    opened(screens: Screens) {
      current = screens;
      if (owed) waiting.push(screens);
      else browser.pushState(entry(screens), '');
    },
    wentBack(screens: Screens) {
      current = screens;
      // Not added to the browser yet, so there's nothing there to step back over.
      if (waiting.length) waiting.pop();
      // One step at a time: browsers can merge steps asked for together.
      else if (++owed === 1) browser.back();
    },
    /**
     * For each `popstate`. Returns the screens to show when the person moved
     * through the history, or null when there's nothing to change.
     */
    popped(state: unknown): Screens | null {
      if (owed) {
        if (--owed) browser.back();
        else {
          // The entry stepped back to may be older than what's shown.
          const [first, ...rest] = waiting;
          if (first) for (const screens of [first, ...rest]) browser.pushState(entry(screens), '');
          else if (current) browser.replaceState(entry(current), '');
          waiting = [];
        }
        return null;
      }
      if (!isScreens(state)) return null;
      current = state.cbScreens;
      return current;
    },
  };
}
