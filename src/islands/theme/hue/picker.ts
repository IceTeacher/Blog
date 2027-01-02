import { applyHueToDocument, clampHue, getDefaultHue, getStoredHue, setHue } from "@utils/browser/preferences";

/**
 * 主题色相调节群岛（原生 Web Component，实时同步 `--hue` 并持久化至 localStorage）
 *
 * Why: 连续拖动滑块时通过 `html.hue-dragging` 瞬时关闭全站 CSS transition 并将 `localStorage` 落盘
 * 延迟至拖动结束（`change`/`pointerup` 或 150ms 防抖），彻底消除 200ms+ 样式重算长任务与掉帧。
 */
export class HuePickerElement extends HTMLElement {
  private abortController: AbortController | null = null;
  private dragEndTimer: number | null = null;
  private persistTimer: number | null = null;
  private pendingHue: number | null = null;

  private clearTimers(): void {
    if (this.dragEndTimer !== null) {
      window.clearTimeout(this.dragEndTimer);
      this.dragEndTimer = null;
    }
    if (this.persistTimer !== null) {
      window.clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
  }

  private endDragging(): void {
    if (this.dragEndTimer !== null) {
      window.clearTimeout(this.dragEndTimer);
      this.dragEndTimer = null;
    }
    document.documentElement.classList.remove("hue-dragging");
  }

  private flushPersist(): void {
    if (this.persistTimer !== null) {
      window.clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (this.pendingHue !== null) {
      const value = this.pendingHue;
      this.pendingHue = null;
      setHue(value);
    }
  }

  connectedCallback(): void {
    this.abortController?.abort();
    this.abortController = new AbortController();
    const { signal } = this.abortController;

    const slider = this.querySelector<HTMLInputElement>("#colorSlider");
    const valueDisplay = this.querySelector<HTMLElement>("#hueValue");
    const resetBtn = this.querySelector<HTMLButtonElement>("[data-reset-hue]");
    const defaultHue = Number.parseInt(this.dataset.defaultHue ?? "", 10) || getDefaultHue();

    const syncHueUI = (hue: number) => {
      if (slider) slider.value = String(hue);
      if (valueDisplay) valueDisplay.textContent = String(hue);
      if (resetBtn) {
        const isDefault = hue === defaultHue;
        resetBtn.classList.toggle("opacity-0", isDefault);
        resetBtn.classList.toggle("pointer-events-none", isDefault);
      }
    };

    syncHueUI(getStoredHue());

    const beginDragging = () => {
      document.documentElement.classList.add("hue-dragging");
      if (this.dragEndTimer !== null) window.clearTimeout(this.dragEndTimer);
      this.dragEndTimer = window.setTimeout(() => this.endDragging(), 140);
    };

    slider?.addEventListener("pointerdown", beginDragging, { signal, passive: true });
    slider?.addEventListener("touchstart", beginDragging, { signal, passive: true });

    slider?.addEventListener(
      "input",
      () => {
        beginDragging();
        const next = clampHue(Number.parseInt(slider.value, 10));
        applyHueToDocument(next);
        syncHueUI(next);
        this.pendingHue = next;
        if (this.persistTimer !== null) window.clearTimeout(this.persistTimer);
        this.persistTimer = window.setTimeout(() => this.flushPersist(), 150);
      },
      { signal },
    );

    const commitDrag = () => {
      this.flushPersist();
      this.endDragging();
    };
    slider?.addEventListener("change", commitDrag, { signal });
    slider?.addEventListener("pointerup", commitDrag, { signal, passive: true });
    slider?.addEventListener("pointercancel", commitDrag, { signal, passive: true });

    resetBtn?.addEventListener(
      "click",
      () => {
        this.pendingHue = null;
        this.clearTimers();
        this.endDragging();
        const next = setHue(defaultHue);
        syncHueUI(next);
      },
      { signal },
    );
  }

  disconnectedCallback(): void {
    this.flushPersist();
    this.clearTimers();
    this.endDragging();
    this.abortController?.abort();
    this.abortController = null;
  }
}

export function registerHuePicker(): void {
  if (typeof customElements !== "undefined" && !customElements.get("hue-picker")) {
    customElements.define("hue-picker", HuePickerElement);
  }
}

registerHuePicker();
