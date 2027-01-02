import type { LightDarkMode } from "@config/types";
import { AUTO_MODE, DARK_MODE, LIGHT_MODE } from "@config/theme";
import { getStoredTheme, setTheme } from "@utils/browser/preferences";

const MODE_SEQUENCE: LightDarkMode[] = [LIGHT_MODE, DARK_MODE, AUTO_MODE];

/**
 * 亮/暗/跟随系统主题切换群岛（原生 Web Component）
 */
export class ThemeToggleElement extends HTMLElement {
  private mode: LightDarkMode = AUTO_MODE;
  private abortController: AbortController | null = null;

  connectedCallback(): void {
    this.abortController?.abort();
    this.abortController = new AbortController();
    const { signal } = this.abortController;

    this.mode = getStoredTheme();
    this.syncUI();

    const switchBtn = this.querySelector<HTMLButtonElement>("#scheme-switch");
    const panel = this.querySelector<HTMLElement>("#light-dark-panel");

    switchBtn?.addEventListener("click", () => this.cycleMode(), { signal });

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
          if (next) this.selectMode(next);
        },
        { signal },
      );
    });
  }

  disconnectedCallback(): void {
    this.abortController?.abort();
    this.abortController = null;
  }

  /** 顺序切换亮色 -> 暗色 -> 跟随系统（供按需懒加载委托直接调用，零合成事件冒泡副作用） */
  public cycleMode(): void {
    const nextIdx = (MODE_SEQUENCE.indexOf(this.mode) + 1) % MODE_SEQUENCE.length;
    this.applyMode(MODE_SEQUENCE[nextIdx] ?? AUTO_MODE);
  }

  /** 显式选择指定主题模式（供按需懒加载委托直接调用） */
  public selectMode(next: LightDarkMode): void {
    if (MODE_SEQUENCE.includes(next)) {
      this.applyMode(next);
    }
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
