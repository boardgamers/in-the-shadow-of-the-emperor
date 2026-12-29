import type { TutorialController, TutorialLaunchOptions } from '@boardgamers/protocol/tutorial';
import { t } from '../i18n.js';

export function mountLocalizedTutorialGuide<State, Move>(
  target: HTMLElement,
  controller: TutorialController<State, Move>,
  { nextChapter }: Pick<TutorialLaunchOptions, 'nextChapter'> = {}
): () => void {
  const doc = target.ownerDocument;
  const panel = doc.createElement('section');
  panel.className = 'bgs-tutorial-guide';
  panel.setAttribute('aria-label', t('tutorial.ui.ariaLabel'));

  const heading = doc.createElement('div');
  heading.className = 'bgs-tutorial-heading';

  const title = doc.createElement('strong');
  title.setAttribute('aria-live', 'polite');

  const body = doc.createElement('div');
  body.className = 'bgs-tutorial-body';

  const text = doc.createElement('p');
  text.className = 'bgs-tutorial-text';

  const hint = doc.createElement('p');
  hint.className = 'bgs-tutorial-hint';
  hint.hidden = true;

  const error = doc.createElement('p');
  error.className = 'bgs-tutorial-error';
  error.setAttribute('role', 'alert');
  error.hidden = true;

  const feedback = doc.createElement('p');
  feedback.className = 'bgs-tutorial-feedback';
  feedback.setAttribute('role', 'status');
  feedback.setAttribute('aria-atomic', 'true');
  feedback.hidden = true;

  const saving = doc.createElement('small');
  saving.className = 'bgs-tutorial-saving';

  const controls = doc.createElement('div');
  controls.className = 'bgs-tutorial-controls';

  function makeButton(label: string, action: () => void): HTMLButtonElement {
    const node = doc.createElement('button');
    node.type = 'button';
    node.textContent = label;
    node.addEventListener('click', action);
    return node;
  }

  let navigationVisible = false;
  function setNavigationVisible(visible: boolean): void {
    nextLesson.hidden = !visible;
    if (visible !== navigationVisible) {
      navigationVisible = visible;
      nextChapter?.onVisibilityChange?.(visible);
    }
  }

  const collapse = makeButton(t('tutorial.ui.hide'), () => {
    body.hidden = !body.hidden;
    collapse.textContent = body.hidden ? t('tutorial.ui.show') : t('tutorial.ui.hide');
    collapse.setAttribute('aria-expanded', String(!body.hidden));
    setNavigationVisible(controller.snapshot.completed && !!nextChapter && !body.hidden);
  });
  collapse.className = 'bgs-tutorial-collapse';
  collapse.setAttribute('aria-expanded', 'true');
  heading.append(title, collapse);

  function makeTransport(label: string, path: string, action: () => void): HTMLButtonElement {
    const node = makeButton('', action);
    node.className = 'bgs-tutorial-transport';
    node.setAttribute('aria-label', label);
    node.title = label;
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('aria-hidden', 'true');
    const shape = doc.createElementNS(svg.namespaceURI, 'path');
    shape.setAttribute('d', path);
    shape.setAttribute('fill', 'none');
    shape.setAttribute('stroke', 'currentColor');
    shape.setAttribute('stroke-width', '2');
    shape.setAttribute('stroke-linecap', 'round');
    shape.setAttribute('stroke-linejoin', 'round');
    svg.append(shape);
    node.append(svg);
    return node;
  }

  const restart = makeTransport(t('tutorial.ui.backToStart'), 'M5 5v14M19 5L9 12l10 7z', () => {
    void controller.restart();
  });
  const previous = makeTransport(t('tutorial.ui.previousStep'), 'M15 5l-7 7 7 7', () => {
    void controller.previousStep();
  });
  const retry = makeTransport(t('tutorial.ui.replayStep'), 'M4 10a8 8 0 1 1 1 8M4 4v6h6', () => {
    void controller.restartStep();
  });
  const next = makeTransport(t('tutorial.ui.continue'), 'M9 5l10 7-10 7z', () => {
    void controller.continue();
  });
  next.className = 'bgs-tutorial-transport bgs-tutorial-continue';
  const nextLabel = doc.createElement('span');
  nextLabel.textContent = t('tutorial.ui.continue');
  next.append(nextLabel);

  const nextLesson = makeTransport(t('tutorial.ui.nextChapter'), 'M19 5v14M5 5l10 7-10 7z', () => {
    if (!nextLesson.hidden && !nextLesson.disabled) {
      nextChapter?.open();
    }
  });
  nextLesson.className = 'bgs-tutorial-next-chapter';
  nextLesson.append(doc.createTextNode(t('tutorial.ui.nextChapter')));
  nextLesson.title = nextChapter
    ? t('tutorial.ui.nextChapterTitle', { title: nextChapter.title })
    : t('tutorial.ui.nextChapter');
  nextLesson.hidden = true;

  const showHint = makeButton(t('tutorial.ui.hint'), () => {
    hint.hidden = !hint.hidden;
    showHint.setAttribute('aria-expanded', String(!hint.hidden));
  });
  showHint.setAttribute('aria-expanded', 'false');

  let highlighted: Element[] = [];
  let accents: Animation[] = [];
  function clearAccents(): void {
    for (const animation of accents) {
      animation.cancel();
    }
    accents = [];
  }

  let frame = 0;
  const showTarget = makeButton(t('tutorial.ui.showArea'), () => {
    const node = highlighted[0];
    const view = doc.defaultView;
    if (!node || !view) return;
    const reducedMotion = view.matchMedia('(prefers-reduced-motion: reduce)').matches;
    clearAccents();
    for (const area of highlighted) {
      const style = view.getComputedStyle(area);
      const normal = { outlineWidth: style.outlineWidth, outlineOffset: style.outlineOffset };
      const accent = { outlineWidth: '5px', outlineOffset: '6px' };
      if (typeof area.animate === 'function') {
        accents.push(
          area.animate(
            reducedMotion ? [accent, accent] : [normal, accent, normal, accent, normal],
            { duration: 1100, easing: 'ease-in-out' }
          )
        );
      }
    }
    // Scroll only inside this document so we never jump the BGS host page outside the iframe.
    for (let parent = node.parentElement; parent && parent !== doc.body; parent = parent.parentElement) {
      const style = view.getComputedStyle(parent);
      const rect = node.getBoundingClientRect();
      const bounds = parent.getBoundingClientRect();
      if (/auto|scroll/.test(style.overflowX) && parent.scrollWidth > parent.clientWidth) {
        parent.scrollLeft += rect.left + rect.width / 2 - bounds.left - bounds.width / 2;
      }
      if (/auto|scroll/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight) {
        parent.scrollTop += rect.top + rect.height / 2 - bounds.top - bounds.height / 2;
      }
    }
    const rect = node.getBoundingClientRect();
    const margin = Number.parseFloat(view.getComputedStyle(node).scrollMarginTop) || 0;
    view.scrollBy({
      top: rect.top - Math.max(margin, (view.innerHeight - rect.height) / 2),
      behavior: reducedMotion ? 'instant' : 'smooth'
    });
  });

  const playback = doc.createElement('div');
  playback.className = 'bgs-tutorial-playback';
  playback.setAttribute('role', 'group');
  playback.setAttribute('aria-label', t('tutorial.ui.navigation'));
  playback.append(restart, previous, retry, next, nextLesson);

  const help = doc.createElement('div');
  help.className = 'bgs-tutorial-help';
  help.append(showTarget, showHint);

  controls.append(playback, help);
  body.append(text, hint, error, controls, saving);
  panel.append(feedback, heading, body);
  target.append(panel);

  let lastStep = -1;
  const unsubscribe = controller.subscribe((snapshot) => {
    title.textContent = snapshot.completed
      ? t('tutorial.ui.chapterComplete')
      : `${snapshot.step + 1}/${snapshot.total} · ${snapshot.title}`;

    text.textContent =
      snapshot.text || (snapshot.completed ? t('tutorial.ui.completedFallback') : '');
    hint.textContent = snapshot.hint;
    error.textContent = snapshot.error;
    error.hidden = !snapshot.error;
    feedback.textContent = snapshot.feedback;
    feedback.hidden = !snapshot.feedback;
    saving.textContent = snapshot.saved
      ? t('tutorial.ui.saved')
      : t('tutorial.ui.notSaved');

    next.disabled = snapshot.busy || !snapshot.canContinue;
    next.hidden = !snapshot.canContinue || (snapshot.completed && !!nextChapter);
    next.title = snapshot.canContinue
      ? t('tutorial.ui.continue')
      : snapshot.completed
        ? t('tutorial.ui.chapterComplete')
        : t('tutorial.ui.completeStepFirst');

    previous.disabled = snapshot.busy || snapshot.step === 0;
    nextLesson.disabled = snapshot.busy;
    showHint.hidden = !snapshot.hint;
    showTarget.hidden = !snapshot.target;
    retry.disabled = snapshot.busy || snapshot.completed;
    restart.disabled = snapshot.busy;

    if (lastStep !== snapshot.step) {
      hint.hidden = true;
      showHint.setAttribute('aria-expanded', 'false');
      body.hidden = false;
      collapse.textContent = t('tutorial.ui.hide');
      collapse.setAttribute('aria-expanded', 'true');
      lastStep = snapshot.step;
    }

    if (snapshot.error && body.hidden) {
      body.hidden = false;
      collapse.textContent = t('tutorial.ui.hide');
      collapse.setAttribute('aria-expanded', 'true');
    }

    setNavigationVisible(snapshot.completed && !!nextChapter && !body.hidden);

    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      clearAccents();
      for (const node of highlighted) {
        node.classList.remove('bgs-tutorial-highlight');
      }
      highlighted = Array.from(doc.querySelectorAll('[data-tutorial]')).filter((node) => {
        const rect = node.getBoundingClientRect();
        return (
          node.getAttribute('data-tutorial') === snapshot.target &&
          rect.width > 0 &&
          rect.height > 0
        );
      });
      for (const node of highlighted) {
        node.classList.add('bgs-tutorial-highlight');
      }
      showTarget.disabled = highlighted.length === 0;
    });
  });

  return () => {
    unsubscribe();
    cancelAnimationFrame(frame);
    clearAccents();
    for (const node of highlighted) {
      node.classList.remove('bgs-tutorial-highlight');
    }
    panel.remove();
    setNavigationVisible(false);
  };
}
