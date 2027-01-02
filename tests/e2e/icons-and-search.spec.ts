import { expect, test } from "../helpers/e2e-fixture";

test.describe("全站图标比例（1em）与搜索栏交互自证测试", () => {
  test("全站图标 SVG 均以 scale=1（1em）编译，渲染高度严格等于其字号而非 1.2x 膨胀", async ({ page }, testInfo) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem("theme")) {
        localStorage.setItem("theme", "dark");
      }
    });

    const routesToCheck = ["/", "/archive/", "/friends/", "/404/"];
    for (const route of routesToCheck) {
      await page.goto(route);
      // Firefox 在动画头像尚未解码时切页会报告截断，仅等待视口内动画头像，静态外站图独立降级。
      if (route === "/friends/") {
        await page.waitForFunction(() =>
          Array.from(document.querySelectorAll<HTMLImageElement>("[data-friend-card] img")).every((img) => {
            if (!/\.gif$/i.test(new URL(img.src).pathname) || img.getBoundingClientRect().top >= innerHeight)
              return true;
            const wrap = img.closest("[data-img-fallback]");
            return img.complete && (img.naturalWidth > 0 || wrap?.getAttribute("data-img-shimmer") === "error");
          }),
        );
      }

      const scaleViolations = await page.evaluate(() => {
        return Array.from(document.querySelectorAll("svg"))
          .map((svg) => ({
            width: svg.getAttribute("width"),
            height: svg.getAttribute("height"),
            className: svg.getAttribute("class") ?? "",
          }))
          .filter((item) => item.height === "1.2em" || item.width === "1.2em");
      });

      expect(scaleViolations, `${route} 不得存在未修正的 1.2em 图标`).toEqual([]);
    }

    // 回到首页实测截图所涉全部可见图标的真实像素比例，并记录首屏无交互时的第一方 JS 请求列表
    const homeInitialJs: string[] = [];
    const onResponse = (res: { url: () => string }) => {
      const resUrl = res.url();
      if (resUrl.includes("/_astro/") && resUrl.endsWith(".js")) {
        homeInitialJs.push(new URL(resUrl).pathname);
      }
    };
    page.on("response", onResponse);
    await page.goto("/", { waitUntil: "load" });
    page.off("response", onResponse);

    // 验证首屏无交互时不加载非必需交互群岛、过渡模块或意外泄漏的服务端配置 chunk
    for (const forbidden of [
      /\/_astro\/site\./,
      /\/_astro\/page\./,
      /\/_astro\/dom-utils\./,
      /\/_astro\/cover-transition\./,
      /\/_astro\/site-search\./,
      /\/_astro\/hue-picker\./,
      /\/_astro\/theme-toggle\./,
    ]) {
      expect(
        homeInitialJs.some((item) => forbidden.test(item)),
        `首屏不应加载 ${forbidden}`,
      ).toBe(false);
    }

    // 验证纯 CSS 零 JS 首屏主题图标状态：暗色冷启动下有且仅有 dark 图标计算透明度为 1
    const visibleThemeIcons = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>("#scheme-switch [data-theme-icon]"))
        .filter((el) => Number.parseFloat(getComputedStyle(el).opacity) > 0.5)
        .map((el) => el.dataset.themeIcon),
    );
    expect(visibleThemeIcons).toEqual(["dark"]);

    const isDesktop = testInfo.project.name.startsWith("desktop-");
    const selectors = isDesktop
      ? [
          { label: "导航栏 Home 图标", selector: '#navbar a[href="/"] svg' },
          { label: "搜索栏放大镜图标", selector: "#search-bar svg" },
          { label: "调色板图标", selector: "#display-settings-switch svg" },
          { label: "主题切换图标", selector: '#scheme-switch [data-theme-icon="dark"] svg' },
          { label: "Banner 版权图标", selector: "#banner-credit svg:first-of-type" },
          { label: "PostMeta 日历/分类/标签图标", selector: "#main-content .meta-icon svg" },
        ]
      : [
          { label: "导航栏 Home 图标", selector: '#navbar a[href="/"] svg' },
          { label: "移动端搜索图标", selector: "#search-switch svg" },
          { label: "调色板图标", selector: "#display-settings-switch svg" },
          { label: "主题切换图标", selector: '#scheme-switch [data-theme-icon="dark"] svg' },
          { label: "PostMeta 图标", selector: "#main-content .meta-icon svg" },
        ];

    for (const { label, selector } of selectors) {
      const metrics = await page
        .locator(selector)
        .first()
        .evaluate((svg) => {
          const rect = svg.getBoundingClientRect();
          const fontSize = parseFloat(getComputedStyle(svg).fontSize);
          return {
            heightAttr: svg.getAttribute("height"),
            fontSize,
            renderedH: Number(rect.height.toFixed(2)),
            ratio: Number((rect.height / fontSize).toFixed(3)),
          };
        });

      expect(metrics.heightAttr, `${label} height 属性应为 1em`).toBe("1em");
      expect(metrics.ratio, `${label} 实测高度/字号比应为 1.0`).toBeGreaterThanOrEqual(0.98);
      expect(metrics.ratio, `${label} 实测高度/字号比应为 1.0`).toBeLessThanOrEqual(1.02);
    }
  });

  test("亮/暗模式应正确同步 color-scheme，搜索框隐藏原生蓝色清除按钮并呈现主题一致的清除图标与矢量结果箭头", async ({
    page,
    browserName,
  }, testInfo) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem("theme")) {
        localStorage.setItem("theme", "dark");
      }
    });
    await page.goto("/");

    // 验证暗色模式与亮色模式下根元素 color-scheme 正确同步
    const darkScheme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    expect(darkScheme).toBe("dark");

    const isDesktop = testInfo.project.name.startsWith("desktop-");
    const inputSelector = isDesktop ? "[data-search-desktop]" : "[data-search-mobile]";
    const clearSelector = isDesktop ? '[data-search-clear="desktop"]' : '[data-search-clear="mobile"]';

    if (!isDesktop) {
      await page.locator("#search-switch").click();
    }

    const input = page.locator(inputSelector);
    const clearBtn = page.locator(clearSelector);

    await expect(clearBtn).toBeHidden();
    await input.fill("兰");
    await expect(clearBtn).toBeVisible();

    // Why: 仅 Blink/WebKit 解析 ::-webkit-search-cancel-button 伪元素，Firefox 会按规范忽略未知厂商伪元素规则
    if (browserName === "chromium" || browserName === "webkit") {
      const hasNativeCancelSuppressionRule = await page.evaluate(() => {
        const scanRules = (rules: CSSRuleList): boolean => {
          for (const rule of Array.from(rules)) {
            if (
              rule instanceof CSSStyleRule &&
              rule.selectorText.includes("-webkit-search-cancel-button") &&
              rule.style.display === "none" &&
              (rule.style.appearance === "none" || rule.style.getPropertyValue("-webkit-appearance") === "none")
            ) {
              return true;
            }
            if ("cssRules" in rule && scanRules((rule as CSSGroupingRule).cssRules)) {
              return true;
            }
          }
          return false;
        };
        return Array.from(document.styleSheets).some((sheet) => {
          try {
            return scanRules(sheet.cssRules);
          } catch {
            return false;
          }
        });
      });
      expect(hasNativeCancelSuppressionRule).toBe(true);
    }

    const searchBarSelector = isDesktop ? "#search-bar" : "#search-bar-inside";
    const searchBarPng = await page.locator(searchBarSelector).screenshot();
    const rightZoneMaxBlueBias = await page.evaluate(async (pngB64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${pngB64}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const startX = Math.max(0, canvas.width - 48);
      let maxBlueBias = 0;
      for (let y = 0; y < canvas.height; y++) {
        for (let x = startX; x < canvas.width; x++) {
          const i = (y * canvas.width + x) * 4;
          const bias = data[i + 2] - data[i];
          if (bias > maxBlueBias) maxBlueBias = bias;
        }
      }
      return maxBlueBias;
    }, searchBarPng.toString("base64"));
    expect(rightZoneMaxBlueBias, "搜索栏右侧清空按钮区域不得出现原生硬编码蓝色像素").toBeLessThanOrEqual(25);

    // 验证自定义清除按钮使用 1em 矢量图标且为中性透明白/黑（无蓝色通道偏色）
    const clearIconAudit = await clearBtn.evaluate((btn) => {
      const svg = btn.querySelector("svg");
      const rect = svg?.getBoundingClientRect();
      const cs = getComputedStyle(btn);
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = cs.color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return {
        hasSvg: Boolean(svg),
        svgHeightAttr: svg?.getAttribute("height"),
        svgRenderedH: rect ? Number(rect.height.toFixed(2)) : 0,
        svgFontSize: svg ? parseFloat(getComputedStyle(svg).fontSize) : 0,
        rgba: { r, g, b, a },
      };
    });
    expect(clearIconAudit.hasSvg).toBe(true);
    expect(clearIconAudit.svgHeightAttr).toBe("1em");
    expect(clearIconAudit.svgRenderedH / clearIconAudit.svgFontSize).toBeCloseTo(1, 1);
    // 深色模式下为 text-white/30（纯白半透明，R≈G≈B 且非低亮度蓝色）
    expect(Math.abs(clearIconAudit.rgba.r - clearIconAudit.rgba.b)).toBeLessThanOrEqual(5);
    expect(clearIconAudit.rgba.r).toBeGreaterThanOrEqual(240);

    // 验证搜索结果标题右侧为 fa6-solid:chevron-right 矢量 SVG（非裸 › 文本）
    const firstResult = page.locator("[data-search-results] a").first();
    await expect(firstResult).toBeVisible({ timeout: 8000 });
    const arrowAudit = await firstResult.evaluate((link) => {
      const titleDiv = link.querySelector("div");
      const svg = titleDiv?.querySelector("svg");
      const rect = svg?.getBoundingClientRect();
      const fontSize = svg ? parseFloat(getComputedStyle(svg).fontSize) : 0;
      return {
        hasRawGlyph: (titleDiv?.textContent ?? "").includes("›"),
        viewBox: svg?.getAttribute("viewBox"),
        heightAttr: svg?.getAttribute("height"),
        ratio: rect && fontSize ? Number((rect.height / fontSize).toFixed(2)) : 0,
      };
    });
    expect(arrowAudit.hasRawGlyph).toBe(false);
    expect(arrowAudit.viewBox).toBe("0 0 320 512");
    expect(arrowAudit.heightAttr).toBe("1em");
    expect(arrowAudit.ratio).toBeCloseTo(1, 1);

    // 点击清空按钮应重置输入、隐藏自身并清空结果
    await clearBtn.click();
    await expect(input).toHaveValue("");
    await expect(clearBtn).toBeHidden();
    await expect(page.locator("[data-search-results] a")).toHaveCount(0);
    if (isDesktop) {
      await expect(page.locator("#search-panel")).toHaveClass(/float-panel-closed/);
    }

    // 切换为亮色模式后 color-scheme 应切回 light
    await page.evaluate(() => {
      localStorage.setItem("theme", "light");
    });
    await page.reload();
    const lightScheme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    expect(lightScheme).toBe("light");
  });
});
