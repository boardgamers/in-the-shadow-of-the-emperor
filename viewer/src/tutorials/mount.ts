import { createTutorial, type TutorialMount } from '@boardgamers/protocol/tutorial';
import { stripSecret } from '../../../engine/src/index.js';
import { mountGameUI } from '../game-ui.js';
import { applyLocaleAttributes, loadLocale } from '../i18n.js';
import { createChapterOptions } from './chapters.js';
import { mountLocalizedTutorialGuide } from './guide.js';
import { isTutorialChapterId } from './metadata.js';

function resolveSafeStorage(): Storage | undefined {
  try {
    const storage = window.localStorage;
    const probeKey = 'bgs:tutorial:probe';
    storage.setItem(probeKey, '1');
    storage.removeItem(probeKey);
    return storage;
  } catch {
    return undefined;
  }
}

function detectInitialDarkTheme(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    const themeParam = params.get('theme');
    if (themeParam === 'light') return false;
    if (themeParam === 'dark' || params.get('dark') === '1') return true;
    if (document.documentElement.classList.contains('dark')) return true;
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
  } catch {
    // Fallback to dark theme
  }
  return true;
}

export const mountTutorial: TutorialMount = async (target, options) => {
  if (!isTutorialChapterId(options.chapter)) {
    throw new Error(`Unknown tutorial chapter: ${options.chapter}`);
  }

  await loadLocale(options.locale);

  const storage = resolveSafeStorage();
  const chapterOptions = createChapterOptions(options.chapter);
  const controller = await createTutorial({
    ...chapterOptions,
    storage,
    onProgress: options.onProgress
  });

  let disposed = false;

  const ui = mountGameUI({
    target,
    animateAging: false,
    tutorialMode: true,
    onMove: (playerMove) => {
      if (disposed) return;
      void controller.play(playerMove).then((accepted) => {
        if (disposed) return;
        if (!accepted) {
          // Re-render current state so automatic board targeting / prompts are restored cleanly
          ui.render();
          const alertEl = ui.tutorialSlot.querySelector<HTMLElement>('[role="alert"]:not([hidden])');
          if (alertEl && typeof alertEl.scrollIntoView === 'function') {
            // Only scroll if inside a small viewport where the alert is off-screen
            const rect = alertEl.getBoundingClientRect();
            if (rect.top < 0 || rect.bottom > window.innerHeight) {
              window.scrollBy({ top: rect.top - 16, behavior: 'smooth' });
            }
          }
        }
      });
    }
  });

  applyLocaleAttributes(ui.appEl);
  ui.onTheme({ dark: detectInitialDarkTheme() });
  ui.onPlayer({ index: 0 });

  // Follow BGS host theme messages without reloading the iframe
  let hostThemeControlled = false;
  const onHostMessage = (event: MessageEvent) => {
    if (
      event.source === window.parent &&
      event.data &&
      typeof event.data === 'object' &&
      (event.data as { type?: unknown }).type === 'theme' &&
      typeof (event.data as { dark?: unknown }).dark === 'boolean'
    ) {
      hostThemeControlled = true;
      ui.onTheme({ dark: (event.data as { dark: boolean }).dark });
    }
  };
  window.addEventListener('message', onHostMessage);

  const colorSchemeMedia =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
  const onSchemeChange = (event: MediaQueryListEvent) => {
    if (!hostThemeControlled) {
      ui.onTheme({ dark: event.matches });
    }
  };
  colorSchemeMedia?.addEventListener?.('change', onSchemeChange);

  const removeGuide = mountLocalizedTutorialGuide(ui.tutorialSlot, controller, {
    nextChapter: options.nextChapter
  });

  const unsubscribe = controller.subscribe((snapshot) => {
    if (disposed) return;
    ui.appEl.dataset.tutorialStep = String(snapshot.step);
    ui.appEl.dataset.tutorialCompleted = String(snapshot.completed);
    const readOnly = snapshot.busy || snapshot.completed || snapshot.canContinue;
    ui.setTutorialReadOnly(readOnly);
    ui.onState(stripSecret(snapshot.state, 0));
  });

  return () => {
    disposed = true;
    window.removeEventListener('message', onHostMessage);
    colorSchemeMedia?.removeEventListener?.('change', onSchemeChange);
    unsubscribe();
    removeGuide();
    controller.destroy();
    ui.destroy();
  };
};
