import type { LightDarkMode } from "@config/types";
import { AUTO_MODE, DARK_MODE, LIGHT_MODE } from "@constants/layout";
import { applyThemeToDocument, getStoredTheme, setTheme } from "@utils/setting-utils";

const MODE_SEQUENCE: LightDarkMode[] = [LIGHT_MODE, DARK_MODE, AUTO_MODE];

/**
 * 亮/暗/跟随系统主题切换群岛（原生 Web Component）
 */
export class ThemeToggleElement extends HTMLElement {
  private mode: LightDarkMode = AUTO_MODE;
  private mediaQuery: MediaQueryList | null = null;
  private abortController: AbortController | null = null;

  connectedCallback(): void {
    this.abortController?.abort();
    this.abortController = new AbortController();
    const { signal } = this.abortController;

    this.mode = getStoredTheme();
    this.syncUI();

    this.mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    this.mediaQuery.addEventListener(
      "change",
      () => {
        if (this.mode === AUTO_MODE) {
          applyThemeToDocument(this.mode);
        }
      },
      { signal },
    );

    const switchBtn = this.querySelector<HTMLButtonElement>("#scheme-switch");
    const panel = this.querySelector<HTMLElement>("#light-dark-panel");

    switchBtn?.addEventListener(
      "click",
      () => {
        const nextIdx = (MODE_SEQUENCE.indexOf(this.mode) + 1) % MODE_SEQUENCE.length;
        this.applyMode(MODE_SEQUENCE[nextIdx] ?? AUTO_MODE);
      },
      { signal },
    );

    switchBtn?.addEventListener("mouseenter", () => panel?.classList.remove("float-panel-closed"), {
      signal,
    });

    this.addEventListener("mouseleave", () => panel?.classList.add("float-panel-closed"), {
      signal,
    });

    this.querySelectorAll<HTMLButtonElement>("[data-theme-option]").forEach((btn) => {
      btn.addEventListener(
        "click",
        () => {
          const next = btn.dataset.themeOption as LightDarkMode | undefined;
          if (next) this.applyMode(next);
        },
        { signal },
      );
    });
  }

  disconnectedCallback(): void {
    this.abortController?.abort();
    this.abortController = null;
  }

  private applyMode(next: LightDarkMode): void {
    this.mode = next;
    setTheme(next);
    this.syncUI();
  }

  private syncUI(): void {
    this.querySelectorAll<HTMLElement>("[data-theme-icon]").forEach((iconEl) => {
      const isMatch = iconEl.dataset.themeIcon === this.mode;
      iconEl.classList.toggle("opacity-0", !isMatch);
    });

    this.querySelectorAll<HTMLButtonElement>("[data-theme-option]").forEach((btn) => {
      const isMatch = btn.dataset.themeOption === this.mode;
      btn.classList.toggle("current-theme-btn", isMatch);
      btn.setAttribute("aria-checked", String(isMatch));
    });
  }
}

export function registerThemeToggle(): void {
  if (typeof customElements !== "undefined" && !customElements.get("theme-toggle")) {
    customElements.define("theme-toggle", ThemeToggleElement);
  }
}

registerThemeToggle();
