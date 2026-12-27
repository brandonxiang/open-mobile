import '@testing-library/jest-dom';
import { setLocale } from '@/i18n';

// Server-side suites run in the `node` environment: skip the DOM shims there.
if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = () => ({
    matches: false,
    media: '',
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  });
}

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

if (!globalThis.IntersectionObserver) {
  const MockIntersectionObserver = class {
    readonly root = null;
    readonly rootMargin = '';
    readonly thresholds = [];

    constructor(_callback: IntersectionObserverCallback, _options?: IntersectionObserverInit) {}

    disconnect() {}
    observe(_target: Element) {}
    takeRecords() {
      return [];
    }
    unobserve(_target: Element) {}
  };

  globalThis.IntersectionObserver =
    MockIntersectionObserver as unknown as typeof IntersectionObserver;
}

// Tests assert the original Chinese UI copy unless they switch locales explicitly.
setLocale('zh', { persist: false });
