import { getDefaultHue, getStoredHue, setHue } from "@utils/setting-utils";

/**
 * 主题色相调节群岛（原生 Web Component，实时同步 `--hue` 并持久化至 localStorage）
 */
export class HuePickerElement extends HTMLElement {
  private abortController: AbortController | null = null;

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

    slider?.addEventListener(
      "input",
      () => {
        const next = setHue(Number.parseInt(slider.value, 10));
        syncHueUI(next);
      },
      { signal },
    );

    resetBtn?.addEventListener(
      "click",
      () => {
        const next = setHue(defaultHue);
        syncHueUI(next);
      },
      { signal },
    );
  }

  disconnectedCallback(): void {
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
