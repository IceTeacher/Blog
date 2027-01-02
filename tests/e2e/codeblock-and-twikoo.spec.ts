import { expect, test } from "../helpers/e2e-fixture";
import { REALISTIC_TWIKOO_20_SCRIPT } from "../helpers/twikoo-mock";

import { clickPostFromArchive } from "../helpers/e2e-navigation";
import { findPublishedPostByBody } from "../helpers/site-data";

test.describe("评论区与代码块样式及代码复制自证回归", () => {
  test("Twikoo 2.0 按钮不右溢、无 #409eff 泄漏且管理操作与标签遵循动态色相", async ({ page }) => {
    await page.route("**/twikoo.min.js", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript; charset=utf-8",
        body: REALISTIC_TWIKOO_20_SCRIPT,
      });
    });

    await page.goto("/friends/", { waitUntil: "load" });
    await page.evaluate(() => {
      document.documentElement.classList.add("dark");
      document.querySelector("twikoo-comments")?.scrollIntoView({ behavior: "instant" });
    });
    await page.waitForSelector(".twikoo .tk-comment", { timeout: 10_000 });

    // 1. 校验 .tk-row.actions 与发送按钮零溢出（桌面与移动端均适用）
    const layout = await page.evaluate(() => {
      const section = document.querySelector<HTMLElement>('section[aria-label="评论区"]')!;
      const twikoo = document.querySelector<HTMLElement>(".twikoo")!;
      const row = document.querySelector<HTMLElement>(".twikoo .tk-row.actions")!;
      const send = document.querySelector<HTMLElement>(".twikoo .tk-send")!;
      const pre = document.querySelector<HTMLElement>(".twikoo .tk-content pre")!;
      return {
        sectionRight: section.getBoundingClientRect().right,
        twikooRight: twikoo.getBoundingClientRect().right,
        rowRight: row.getBoundingClientRect().right,
        sendRight: send.getBoundingClientRect().right,
        rowMarginLeft: getComputedStyle(row).marginLeft,
        preRadius: getComputedStyle(pre).borderRadius,
      };
    });

    expect(layout.rowMarginLeft).toBe("0px");
    expect(layout.rowRight).toBeLessThanOrEqual(layout.twikooRight + 1);
    expect(layout.sendRight).toBeLessThanOrEqual(layout.sectionRight);
    expect(Number.parseFloat(layout.preRadius)).toBeGreaterThanOrEqual(10);

    // 2. 校验预览按钮、文字按钮、排序按钮与搜索输入均无 Twikoo 硬编码 #409eff / #66b1ff 泄漏
    await page.locator(".twikoo .tk-preview").hover();
    const previewHoverColor = await page.evaluate(
      () => getComputedStyle(document.querySelector(".twikoo .tk-preview")!).color,
    );
    expect(previewHoverColor).not.toBe("rgb(64, 158, 255)");

    await page.locator(".twikoo .tk-reset-btn").hover();
    const textBtnHoverColor = await page.evaluate(
      () => getComputedStyle(document.querySelector(".twikoo .tk-reset-btn")!).color,
    );
    expect(textBtnHoverColor).not.toBe("rgb(102, 177, 255)");
    expect(textBtnHoverColor).not.toBe("rgb(64, 158, 255)");

    await page.locator(".twikoo .tk-sort-item").nth(1).focus();
    const sortFocusColor = await page.evaluate(
      () => getComputedStyle(document.querySelectorAll(".twikoo .tk-sort-item")[1]!).color,
    );
    expect(sortFocusColor).not.toBe("rgb(64, 158, 255)");

    await page.locator(".twikoo .tk-comments-search input").focus();
    const searchFocusBorder = await page.evaluate(
      () => getComputedStyle(document.querySelector(".twikoo .tk-comments-search input")!).borderTopColor,
    );
    expect(searchFocusBorder).not.toBe("rgb(64, 158, 255)");

    // 2.5 校验评论标签几何全等（博主/置顶/审中高度一致、同字数宽度一致、垂直对齐一致）与 OwO 暗色适配
    const tagAndOwoMetrics = await page.evaluate(() => {
      const green = document.querySelector<HTMLElement>(".twikoo .tk-tag-green")!;
      const red = document.querySelector<HTMLElement>(".twikoo .tk-tag-red")!;
      const yellow = document.querySelector<HTMLElement>(".twikoo .tk-tag-yellow")!;
      const owoBody = document.querySelector<HTMLElement>(".twikoo .OwO .OwO-body")!;
      const prepend = document.querySelector<HTMLElement>(".twikoo .tk-meta-input .tk-input-group__prepend")!;
      const metaInput = document.querySelector<HTMLElement>(".twikoo .tk-meta-input .tk-input__inner")!;
      const rg = green.getBoundingClientRect();
      const rr = red.getBoundingClientRect();
      const ry = yellow.getBoundingClientRect();
      const greenCS = getComputedStyle(green);
      const redCS = getComputedStyle(red);
      const yellowCS = getComputedStyle(yellow);
      const avatars = Array.from(document.querySelectorAll<HTMLElement>(".twikoo .tk-avatar")).map((el) => {
        const cs = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return { radius: Number.parseFloat(cs.borderTopLeftRadius), halfW: rect.width / 2, overflow: cs.overflow };
      });
      return {
        greenH: rg.height,
        redH: rr.height,
        yellowH: ry.height,
        greenW: rg.width,
        redW: rr.width,
        yellowW: ry.width,
        greenTop: rg.top,
        redTop: rr.top,
        greenBorder: `${greenCS.borderTopWidth} ${greenCS.borderTopStyle}`,
        redBorder: `${redCS.borderTopWidth} ${redCS.borderTopStyle}`,
        yellowBorder: `${yellowCS.borderTopWidth} ${yellowCS.borderTopStyle}`,
        avatars,
        owoBg: getComputedStyle(owoBody).backgroundColor,
        prependH: prepend.getBoundingClientRect().height,
        metaInputH: metaInput.getBoundingClientRect().height,
      };
    });

    expect(Math.abs(tagAndOwoMetrics.greenH - tagAndOwoMetrics.redH)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(tagAndOwoMetrics.greenH - tagAndOwoMetrics.yellowH)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(tagAndOwoMetrics.greenW - tagAndOwoMetrics.redW)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(tagAndOwoMetrics.greenW - tagAndOwoMetrics.yellowW)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(tagAndOwoMetrics.greenTop - tagAndOwoMetrics.redTop)).toBeLessThanOrEqual(1);
    expect(tagAndOwoMetrics.greenBorder).toBe("0px none");
    expect(tagAndOwoMetrics.redBorder).toBe("0px none");
    expect(tagAndOwoMetrics.yellowBorder).toBe("0px none");
    expect(tagAndOwoMetrics.avatars.length).toBeGreaterThanOrEqual(3);
    for (const av of tagAndOwoMetrics.avatars) {
      expect(av.radius).toBeGreaterThanOrEqual(av.halfW);
      expect(av.overflow).toBe("hidden");
    }
    expect(tagAndOwoMetrics.owoBg).not.toBe("rgb(255, 255, 255)");
    expect(Math.abs(tagAndOwoMetrics.prependH - tagAndOwoMetrics.metaInputH)).toBeLessThanOrEqual(0.5);

    // 3. 校验管理员操作区（隐藏 / 取消置顶 / 删除）排版、按钮/标签对称居中与动态 --hue 联动
    await page.locator(".twikoo .tk-comment").first().hover();
    const beforeHue = await page.evaluate(() => {
      const actions = document.querySelector<HTMLElement>(".twikoo .tk-actions")!;
      const btns = Array.from(actions.querySelectorAll("button"));
      const r0 = btns[0].getBoundingClientRect();
      const r1 = btns[1].getBoundingClientRect();
      const sortActive = document.querySelector<HTMLElement>(".twikoo .tk-sort-item.__active")!;
      const greenTag = document.querySelector<HTMLElement>(".twikoo .tk-tag-green")!;
      const redTag = document.querySelector<HTMLElement>(".twikoo .tk-tag-red")!;
      const previewBtn = document.querySelector<HTMLElement>(".twikoo .tk-preview")!;
      const previewLabel = previewBtn.querySelector<HTMLElement>(".tk-button__label")!;
      const previewRect = previewBtn.getBoundingClientRect();
      const labelRect = previewLabel.getBoundingClientRect();
      const actionBtnCS = getComputedStyle(btns[1]);
      return {
        actionsDisplay: getComputedStyle(actions).display,
        gapPx: Math.round(r1.left - r0.right),
        btnColor: getComputedStyle(btns[0]).color,
        sortColor: getComputedStyle(sortActive).color,
        greenColor: getComputedStyle(greenTag).color,
        redColor: getComputedStyle(redTag).color,
        previewDisplay: getComputedStyle(previewBtn).display,
        previewDx: Math.abs(labelRect.left + labelRect.width / 2 - (previewRect.left + previewRect.width / 2)),
        previewDy: Math.abs(labelRect.top + labelRect.height / 2 - (previewRect.top + previewRect.height / 2)),
        actionPadDiff: Math.abs(
          Number.parseFloat(actionBtnCS.paddingLeft) - Number.parseFloat(actionBtnCS.paddingRight),
        ),
        actionPadTopDiff: Math.abs(
          Number.parseFloat(actionBtnCS.paddingTop) - Number.parseFloat(actionBtnCS.paddingBottom),
        ),
        actionHeightDiffFromTag: Math.abs(r1.height - greenTag.getBoundingClientRect().height),
      };
    });

    // Flex 子项会将 inline-flex 块化为 flex，二者均证明横向弹性排布生效
    expect(beforeHue.actionsDisplay).toMatch(/flex/);
    expect(beforeHue.gapPx).toBeGreaterThanOrEqual(4);
    expect(beforeHue.btnColor).not.toBe("rgb(64, 158, 255)");
    expect(beforeHue.sortColor).not.toBe("rgb(64, 158, 255)");
    expect(beforeHue.redColor).not.toBe(beforeHue.greenColor);
    expect(beforeHue.previewDisplay).toMatch(/flex/);
    expect(beforeHue.previewDx).toBeLessThanOrEqual(1);
    expect(beforeHue.previewDy).toBeLessThanOrEqual(1);
    expect(beforeHue.actionPadDiff).toBeLessThanOrEqual(0.5);
    expect(beforeHue.actionPadTopDiff).toBeLessThanOrEqual(0.5);
    expect(beforeHue.actionHeightDiffFromTag).toBeLessThanOrEqual(1);

    // 切换 --hue 后，管理员操作按钮与排序高亮色应同步变化
    const afterHue = await page.evaluate(() => {
      document.documentElement.style.setProperty("--hue", "140");
      return {
        btnColor: getComputedStyle(document.querySelector(".twikoo .tk-actions button")!).color,
        sortColor: getComputedStyle(document.querySelector(".twikoo .tk-sort-item.__active")!).color,
      };
    });
    expect(afterHue.btnColor).not.toBe(beforeHue.btnColor);
    expect(afterHue.sortColor).not.toBe(beforeHue.sortColor);
  });

  test(
    "Twikoo 亮色模式下按钮阶梯、工具图标降噪、代码块标签与管理面板输入值清晰可读",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      await page.route("**/twikoo.min.js", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/javascript; charset=utf-8",
          body: REALISTIC_TWIKOO_20_SCRIPT,
        });
      });

      await page.goto("/friends/", { waitUntil: "load" });
      await page.evaluate(() => {
        document.documentElement.classList.remove("dark");
        document.querySelector("twikoo-comments")?.scrollIntoView({ behavior: "instant" });
      });
      await page.waitForSelector(".twikoo .tk-admin .tk-input__inner", { timeout: 10_000 });

      const lightMetrics = await page.evaluate(() => {
        const preview = document.querySelector<HTMLElement>(".twikoo .tk-preview")!;
        const send = document.querySelector<HTMLButtonElement>(".twikoo .tk-send")!;
        const toolIcon = document.querySelector<HTMLElement>(".twikoo [data-test-tool-icon]")!;
        const sortActive = document.querySelector<HTMLElement>(".twikoo .tk-sort-item.__active")!;
        const [yamlRgb, adminInputRgb, adminTextareaRgb] = [
          ".twikoo div.code-toolbar > .toolbar > .toolbar-item > span",
          ".twikoo .tk-admin input.tk-input__inner",
          ".twikoo .tk-admin textarea.tk-input__inner",
        ].map((sel) =>
          (getComputedStyle(document.querySelector<HTMLElement>(sel)!).color.match(/[\d.]+/g) ?? [])
            .slice(0, 3)
            .map(Number),
        );

        const disabledSendBg = getComputedStyle(send).backgroundColor;
        send.disabled = false;
        send.classList.remove("is-disabled");
        const enabledSendBg = getComputedStyle(send).backgroundColor;

        const yamlEl = document.querySelector<HTMLElement>(
          ".twikoo div.code-toolbar > .toolbar > .toolbar-item > span",
        )!;
        const yamlCS = getComputedStyle(yamlEl);

        return {
          previewBg: getComputedStyle(preview).backgroundColor,
          disabledSendBg,
          enabledSendBg,
          toolIconColor: getComputedStyle(toolIcon).color,
          sortActiveColor: getComputedStyle(sortActive).color,
          yamlRgb: yamlRgb!,
          yamlBg: yamlCS.backgroundColor,
          yamlBorderWidth: yamlCS.borderTopWidth,
          adminInputRgb: adminInputRgb!,
          adminTextareaRgb: adminTextareaRgb!,
        };
      });

      // 主次按钮阶梯：发送禁用态与可用态明显分层，且可用态与次要预览按钮区分
      expect(lightMetrics.enabledSendBg).not.toBe(lightMetrics.disabledSendBg);
      expect(lightMetrics.enabledSendBg).not.toBe(lightMetrics.previewBg);

      // 工具栏图标静止态保持中性色，不与排序高亮项争抢焦点
      expect(lightMetrics.toolIconColor).not.toBe(lightMetrics.sortActiveColor);

      // 亮色博客下：代码块 YAML 标签纯文字无底色无边框，管理面板深色覆层输入框值保持高对比浅色
      expect(lightMetrics.yamlBg).toBe("rgba(0, 0, 0, 0)");
      expect(lightMetrics.yamlBorderWidth).toBe("0px");
      for (const channel of lightMetrics.yamlRgb) {
        expect(channel).toBeGreaterThanOrEqual(180);
      }
      for (const channel of lightMetrics.adminInputRgb) {
        expect(channel).toBeGreaterThanOrEqual(200);
      }
      for (const channel of lightMetrics.adminTextareaRgb) {
        expect(channel).toBeGreaterThanOrEqual(200);
      }
    },
  );

  test("代码块复制按钮定位精确、无假横向溢出，且经 ClientRouter 切页后可真实复制代码", async ({
    page,
    context,
    browserName,
  }, testInfo) => {
    if (browserName === "chromium") {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    }

    // 从归档页通过真实站内链接经 ClientRouter 切入含多种代码块（普通 + has-title）的真实文章
    const sample = findPublishedPostByBody(/^```[^\n]*\btitle=/m, ({ body }) => {
      const blocks = Array.from(body.matchAll(/^```([^\n]*)\n([\s\S]*?)^```\s*$/gm));
      const first = blocks[0]?.[2]?.trim() ?? "";
      return (
        blocks.length >= 4 &&
        first.length > 20 &&
        first.split("\n").every((line) => line.length <= 34) &&
        blocks.slice(0, 4).some((block) => block[1]?.includes("title="))
      );
    });
    expect(sample, "需要含短代码、带标题代码及至少四个代码块的已发布文章").toBeDefined();
    await clickPostFromArchive(page, sample!.title);
    await page.waitForSelector(".expressive-code .copy-btn", {
      state: "attached",
      timeout: 10_000,
    });

    const isMobile = testInfo.project.name.startsWith("mobile-");
    const expectedBtnPx = isMobile ? "28px" : "32px";

    // 1. 逐一滚入视口并校验前 4 个代码块（含普通块与 has-title 文件名块）的几何与计算样式
    const metrics = await page.evaluate(() => {
      return Array.from(document.querySelectorAll<HTMLElement>(".expressive-code .frame"))
        .slice(0, 4)
        .map((frame) => {
          frame.scrollIntoView({ behavior: "instant", block: "center" });
          const pre = frame.querySelector<HTMLElement>("pre")!;
          const header = frame.querySelector<HTMLElement>(".header");
          const btn = frame.querySelector<HTMLButtonElement>(".copy-btn")!;
          const svg = btn.querySelector<SVGSVGElement>("svg.copy-icon")!;
          const frameRect = frame.getBoundingClientRect();
          const btnRect = btn.getBoundingClientRect();
          const svgRect = svg.getBoundingClientRect();
          const headerRect = header ? header.getBoundingClientRect() : null;
          const btnCS = getComputedStyle(btn);
          const expectedCode = Array.from(pre.querySelectorAll("code .code:not(summary *)"))
            .map((el) => el.textContent ?? "")
            .map((text) => (text === "\n" ? "" : text))
            .join("\n");
          return {
            hasTitle: frame.classList.contains("has-title"),
            isTerminal: frame.classList.contains("is-terminal"),
            position: btnCS.position,
            width: btnCS.width,
            height: btnCS.height,
            opacity: btnCS.opacity,
            borderStyle: btnCS.borderStyle,
            frameLeft: frameRect.left,
            frameRight: frameRect.right,
            frameWidth: frameRect.width,
            btnLeft: btnRect.left,
            btnRight: btnRect.right,
            btnTop: btnRect.top,
            headerBottom: headerRect && headerRect.height > 0 ? headerRect.bottom : null,
            svgCenterDx: Math.abs(svgRect.left + svgRect.width / 2 - (btnRect.left + btnRect.width / 2)),
            svgCenterDy: Math.abs(svgRect.top + svgRect.height / 2 - (btnRect.top + btnRect.height / 2)),
            preClientW: pre.clientWidth,
            preScrollW: pre.scrollWidth,
            expectedCode,
          };
        });
    });

    expect(metrics.length).toBe(4);
    for (const m of metrics) {
      expect(m.position).toBe("absolute");
      expect(m.width).toBe(expectedBtnPx);
      expect(m.height).toBe(expectedBtnPx);
      expect(m.borderStyle).toBe("none");
      expect(m.btnRight).toBeLessThanOrEqual(m.frameRight);
      expect(m.btnLeft).toBeGreaterThan(m.frameLeft + m.frameWidth * 0.65);
      expect(m.svgCenterDx).toBeLessThanOrEqual(1.5);
      expect(m.svgCenterDy).toBeLessThanOrEqual(1.5);
      if (m.hasTitle || m.isTerminal) {
        expect(m.headerBottom).not.toBeNull();
        expect(m.btnTop).toBeGreaterThanOrEqual(m.headerBottom!);
      }
      if (isMobile) {
        expect(m.opacity).toBe("1");
      }
    }
    // 首块为短代码（非超宽行），不应出现修复前的 16px 假横向溢出
    expect(metrics[0].preScrollW).toBeLessThanOrEqual(metrics[0].preClientW + 1);

    // 1.5 校验代码块顶栏令牌（--codeblock-topbar-bg -> --ec-frm-*）在暗色与亮色双模态下均正确求值且具备完整圆角
    const headerThemeCheck = await page.evaluate(() => {
      const titledFrame = document.querySelector<HTMLElement>(".expressive-code .frame.has-title");
      if (!titledFrame) return null;
      titledFrame.scrollIntoView({ behavior: "instant", block: "center" });
      const ecRoot = titledFrame.closest<HTMLElement>(".expressive-code")!;
      const header = titledFrame.querySelector<HTMLElement>(".header")!;
      const pre = titledFrame.querySelector<HTMLElement>("pre")!;
      const readState = () => {
        const ecCS = getComputedStyle(ecRoot);
        const headerCS = getComputedStyle(header);
        const preCS = getComputedStyle(pre);
        return {
          edTabBarBg: ecCS.getPropertyValue("--ec-frm-edTabBarBg").trim(),
          edTabBarBrdBtmCol: ecCS.getPropertyValue("--ec-frm-edTabBarBrdBtmCol").trim(),
          trmTtbBg: ecCS.getPropertyValue("--ec-frm-trmTtbBg").trim(),
          headerBgImage: headerCS.backgroundImage,
          headerTopLeftRadius: Number.parseFloat(headerCS.borderTopLeftRadius),
          preBottomLeftRadius: Number.parseFloat(preCS.borderBottomLeftRadius),
        };
      };
      const wasDark = document.documentElement.classList.contains("dark");
      document.documentElement.classList.add("dark");
      const dark = readState();
      document.documentElement.classList.remove("dark");
      const light = readState();
      if (wasDark) {
        document.documentElement.classList.add("dark");
      }
      return { dark, light };
    });

    expect(headerThemeCheck).not.toBeNull();
    for (const mode of [headerThemeCheck!.dark, headerThemeCheck!.light]) {
      expect(mode.edTabBarBg).not.toBe("");
      expect(mode.edTabBarBrdBtmCol).not.toBe("");
      expect(mode.trmTtbBg).not.toBe("");
      expect(mode.headerBgImage).toContain("linear-gradient");
      expect(mode.headerTopLeftRadius).toBeGreaterThanOrEqual(10);
      expect(mode.preBottomLeftRadius).toBeGreaterThanOrEqual(10);
    }
    expect(headerThemeCheck!.dark.headerBgImage).not.toBe(headerThemeCheck!.light.headerBgImage);

    // 2. 真实点击复制并验证剪贴板内容、成功态高亮与 1 秒自动复位
    // Why: 前文批量遍历前 4 个代码块后首块已滚出视口，居中滚动并在双帧后二次对齐以确保各内核视口坐标稳定。
    const firstFrame = page.locator(".expressive-code .frame").first();
    const firstBtn = firstFrame.locator(".copy-btn");
    await firstFrame.evaluate(async (el) => {
      el.scrollIntoView({ behavior: "instant", block: "center" });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      el.scrollIntoView({ behavior: "instant", block: "center" });
    });
    if (!isMobile) {
      await firstFrame.hover();
    }
    await expect(firstBtn).toHaveCSS("opacity", "1");
    const bgBeforeClick = await firstBtn.evaluate((el) => getComputedStyle(el).backgroundColor);

    await firstBtn.click();
    await expect(firstBtn).toHaveClass(/success/);
    await expect(firstBtn).toHaveAttribute("aria-label", "已复制");
    await expect(firstBtn.locator("svg.success-icon")).toHaveCSS("opacity", "1");

    const bgAfterClick = await firstBtn.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bgAfterClick).not.toBe(bgBeforeClick);

    if (browserName === "chromium") {
      const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
      expect(clipboardText).toBe(metrics[0].expectedCode);
      expect(clipboardText.length).toBeGreaterThan(20);
    }

    // 1 秒后成功态应自动恢复
    await expect(firstBtn).not.toHaveClass(/success/);
    await expect(firstBtn).toHaveAttribute("aria-label", "复制代码");
  });
});
