import { expect, test } from "@playwright/test";
import { abortExternalRequests } from "../helpers/e2e-navigation";

const CODE_POST_PATH = encodeURI("/posts/为你的fuwari博客添加自定义渲染节点/");

/**
 * 模拟 twikoo@2.0.20 真实内置样式冲突规则的测试桩：
 * 包含 `.tk-row.actions { margin-left: 3.5rem }`、6 类选择器按钮悬停 `#409eff`、
 * `.tk-actions` 管理员操作栏、`.tk-sort-item` 与 `.tk-tag-red` 等真实规则。
 */
const REALISTIC_TWIKOO_20_SCRIPT = `
(() => {
  const style = document.createElement("style");
  style.setAttribute("data-twikoo", "");
  style.textContent = [
    ".twikoo .tk-row { flex-direction: row; flex: 1; justify-content: space-between; display: flex; }",
    ".twikoo .tk-col { flex-direction: column; flex: 1; display: flex; }",
    ".twikoo .tk-meta-input { display: flex; margin-bottom: .5rem; }",
    ".twikoo .tk-input textarea { min-height: 66px; width: 100%; }",
    ".twikoo .tk-row.actions { justify-content: flex-end; align-items: center; margin-top: 1rem; margin-bottom: 1rem; margin-left: 3.5rem; position: relative; }",
    ".twikoo .tk-row-actions-start { flex: 1; align-items: center; display: flex; }",
    ".twikoo .tk-button { color: currentColor; cursor: pointer; white-space: nowrap; background-color: #90939910; border: 1px solid #9093994f; border-radius: 4px; padding: 9px 15px; font-size: .75rem; line-height: 1; display: inline-block; }",
    ".twikoo .tk-button:not(.tk-button--primary):not(.tk-button--text):not(.is-disabled):active,.twikoo .tk-button:not(.tk-button--primary):not(.tk-button--text):not(.is-disabled):focus,.twikoo .tk-button:not(.tk-button--primary):not(.tk-button--text):not(.is-disabled):hover { color: #409eff; background-color: #409eff10; border-color: #409eff80; }",
    ".twikoo .tk-button--primary { color: #fff; background: #409eff; border-color: #409eff; }",
    ".twikoo .tk-button--primary.is-disabled,.twikoo .tk-button--primary.is-disabled:hover { color: #ffffffa1; background-color: #409eff80; border-color: #0000; }",
    ".twikoo .tk-button--text { color: #409eff; background: 0 0; border-color: #0000; }",
    ".twikoo .tk-button--text:not(.is-disabled):hover,.twikoo .tk-button--text:not(.is-disabled):focus { color: #66b1ff; background: 0 0; }",
    ".twikoo .tk-input__inner { box-sizing: border-box; border: 1px solid #9093994f; border-radius: 4px; height: 32px; }",
    ".twikoo .tk-input__inner:focus { border-color: #409eff; }",
    ".twikoo .tk-input-group__prepend { box-sizing: border-box; display: inline-flex; align-items: center; height: 32px; border: 1px solid #9093994f; }",
    ".twikoo .tk-button + .tk-button { margin-left: .5rem; }",
    ".twikoo .tk-comment { display: flex; flex-direction: row; margin-top: 1rem; }",
    ".twikoo .tk-main { flex: 1; width: 0; }",
    ".twikoo .tk-meta { flex-wrap: wrap; align-items: baseline; gap: .25em; display: flex; }",
    ".twikoo .tk-actions { margin-left: 1em; display: none; }",
    ".twikoo .tk-comment:hover .tk-actions { display: inline; }",
    ".twikoo .tk-actions button { appearance: none; color: #409eff; cursor: pointer; background: 0 0; border: none; margin: 0; padding: 0; display: inline; }",
    ".twikoo .tk-actions button + button { margin-left: .25em; }",
    ".twikoo .tk-tag { background-color: #f2f6fc; padding: 0 .5em; font-size: .75em; display: inline-block; }",
    ".twikoo .tk-tag-green { color: #67c23a; background-color: #67c23a21; border: 1px solid #67c23a80; border-radius: 2px; }",
    ".twikoo .tk-tag-red { color: #f56c6c; background-color: #f56c6c21; border: 1px solid #f56c6c80; border-radius: 2px; }",
    ".twikoo .tk-tag-yellow { color: #e6a23c; background-color: #e6a23c21; border: 1px solid #e6a23c80; border-radius: 2px; }",
    ".twikoo .tk-sort-item { cursor: pointer; color: #409eff99; background: 0 0; border: 0; padding: 0; font-size: .75rem; }",
    ".twikoo .tk-sort-item.__active,.twikoo .tk-sort-item:focus { color: #409eff; }",
    ".twikoo .tk-content pre { max-width: 100%; overflow-x: auto; }",
    ".twikoo div.code-toolbar { position: relative; }",
    ".twikoo div.code-toolbar > .toolbar { position: absolute; top: 4px; right: 4px; display: flex; }",
    ".twikoo div.code-toolbar > .toolbar > .toolbar-item > span { border-radius: .3em; padding: 2px 4px; }",
    ".twikoo .tk-admin { color: #fff; background-color: #000000d9; }",
    ".OwO .OwO-body { color: #4a4a4a; background-color: #fff; border: 1px solid #9093994f; }",
    ".night .OwO .OwO-body { color: #fff; background-color: #4a4a4a; }",
  ].join("\\n");
  document.head.appendChild(style);

  window.twikoo = {
    async init({ el, path }) {
      const mount = typeof el === "string" ? document.querySelector(el) : el;
      if (!mount) return;
      mount.innerHTML = \`
        <div class="twikoo" data-mock-path="\${path}">
          <div class="tk-comments">
            <div class="tk-submit">
              <div class="tk-row">
                <div class="tk-avatar" style="width:40px;height:40px;"></div>
                <div class="tk-col">
                  <div class="tk-meta-input">
                    <div class="tk-input"><span class="tk-input-group__prepend">昵称</span><input class="tk-input__inner" placeholder="昵称" /></div>
                    <div class="tk-input"><span class="tk-input-group__prepend">邮箱</span><input class="tk-input__inner" placeholder="邮箱" /></div>
                    <div class="tk-input"><span class="tk-input-group__prepend">网址</span><input class="tk-input__inner" placeholder="网址" /></div>
                  </div>
                  <div class="tk-input"><textarea placeholder="发表评论"></textarea></div>
                </div>
              </div>
              <div class="tk-row actions">
                <div class="tk-row-actions-start">
                  <div class="OwO OwO-open">
                    <div class="OwO-body"><span>😀</span></div>
                  </div>
                </div>
                <button type="button" class="tk-button tk-preview tk-button--small">预览</button>
                <button type="button" class="tk-button tk-send tk-button--primary tk-button--small is-disabled" disabled>发送</button>
              </div>
            </div>
            <div class="tk-comments-search">
              <div class="tk-input"><input class="tk-input__inner" placeholder="搜索评论" /></div>
              <button type="button" class="tk-button tk-button--primary tk-search-btn">搜索</button>
              <button type="button" class="tk-button tk-button--text tk-reset-btn">重置</button>
            </div>
            <div class="tk-comments-container">
              <div class="tk-comments-title">
                <span class="tk-comments-count">5 条评论</span>
                <div class="tk-comments-sort">
                  <button type="button" class="tk-sort-item __active">最新</button>
                  <button type="button" class="tk-sort-item">最早</button>
                </div>
                <span class="tk-icon __comments" data-test-tool-icon><svg viewBox="0 0 24 24" width="16" height="16"><circle cx="12" cy="12" r="8"/></svg></span>
              </div>
              <div class="tk-comment tk-master">
                <div class="tk-main">
                  <div class="tk-row">
                    <div class="tk-meta">
                      <strong>IceTeacher</strong>
                      <span class="tk-tag tk-tag-green">博主</span>
                      <span class="tk-tag tk-tag-red">置顶</span>
                      <span class="tk-tag tk-tag-yellow">审中</span>
                      <small class="tk-time"><time>2025-03-09</time></small>
                      <small class="tk-actions">
                        <button type="button">隐藏</button>
                        <button type="button">取消置顶</button>
                        <button type="button">删除</button>
                      </small>
                    </div>
                  </div>
                  <div class="tk-content">
                    <div class="code-toolbar">
                      <pre><code>title: '雨后初晴社'</code></pre>
                      <div class="toolbar"><div class="toolbar-item"><span>YAML</span></div></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div class="tk-admin-container">
              <div class="tk-admin">
                <div class="tk-panel">
                  <div class="tk-admin-config">
                    <div class="tk-input"><input class="tk-input__inner" value="雨后初晴社" /></div>
                    <div class="tk-input"><textarea class="tk-input__inner">备注内容</textarea></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      \`;
    },
  };
})();
`;

test.describe("评论区与代码块样式及代码复制自证回归", () => {
  test("Twikoo 2.0 按钮不右溢、无 #409eff 泄漏且管理操作与标签遵循动态色相", async ({ page }) => {
    await abortExternalRequests(page);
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
      return {
        greenH: rg.height,
        redH: rr.height,
        yellowH: ry.height,
        greenW: rg.width,
        redW: rr.width,
        yellowW: ry.width,
        greenTop: rg.top,
        redTop: rr.top,
        greenBorderW: getComputedStyle(green).borderTopWidth,
        redBorderW: getComputedStyle(red).borderTopWidth,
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
    expect(tagAndOwoMetrics.greenBorderW).toBe("1px");
    expect(tagAndOwoMetrics.redBorderW).toBe("1px");
    expect(tagAndOwoMetrics.owoBg).not.toBe("rgb(255, 255, 255)");
    expect(Math.abs(tagAndOwoMetrics.prependH - tagAndOwoMetrics.metaInputH)).toBeLessThanOrEqual(0.5);

    // 3. 校验管理员操作区（隐藏 / 取消置顶 / 删除）排版、主题色与动态 --hue 联动
    await page.locator(".twikoo .tk-comment").first().hover();
    const beforeHue = await page.evaluate(() => {
      const actions = document.querySelector<HTMLElement>(".twikoo .tk-actions")!;
      const btns = Array.from(actions.querySelectorAll("button"));
      const r0 = btns[0].getBoundingClientRect();
      const r1 = btns[1].getBoundingClientRect();
      const sortActive = document.querySelector<HTMLElement>(".twikoo .tk-sort-item.__active")!;
      const greenTag = document.querySelector<HTMLElement>(".twikoo .tk-tag-green")!;
      const redTag = document.querySelector<HTMLElement>(".twikoo .tk-tag-red")!;
      return {
        actionsDisplay: getComputedStyle(actions).display,
        gapPx: Math.round(r1.left - r0.right),
        btnColor: getComputedStyle(btns[0]).color,
        sortColor: getComputedStyle(sortActive).color,
        greenColor: getComputedStyle(greenTag).color,
        redColor: getComputedStyle(redTag).color,
      };
    });

    // Flex 子项会将 inline-flex 块化为 flex，二者均证明横向弹性排布生效
    expect(beforeHue.actionsDisplay).toMatch(/flex/);
    expect(beforeHue.gapPx).toBeGreaterThanOrEqual(4);
    expect(beforeHue.btnColor).not.toBe("rgb(64, 158, 255)");
    expect(beforeHue.sortColor).not.toBe("rgb(64, 158, 255)");
    expect(beforeHue.redColor).not.toBe(beforeHue.greenColor);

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

  test("Twikoo 亮色模式下按钮阶梯、工具图标降噪、代码块标签与管理面板输入值清晰可读", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "桌面端亮色模式 Twikoo 配色与管理面板回归");

    await abortExternalRequests(page);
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

      const yamlEl = document.querySelector<HTMLElement>(".twikoo div.code-toolbar > .toolbar > .toolbar-item > span")!;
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
  });

  test("代码块复制按钮定位精确、无假横向溢出，且经 ClientRouter 切页后可真实复制代码", async ({
    page,
    context,
  }, testInfo) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await abortExternalRequests(page);

    // 从归档页通过真实站内链接经 ClientRouter 切入含多种代码块（普通 + has-title）的真实文章
    await page.goto("/archive/", { waitUntil: "networkidle" });
    await page.locator("a[data-archive-post]", { hasText: "自定义渲染节点" }).first().click();
    await page.waitForURL(`**${CODE_POST_PATH}`);
    // Why: 正文各 <section> 启用了 content-visibility: auto，未滚入视口前需按 attached 等待
    await page.waitForSelector(".expressive-code .copy-btn", {
      state: "attached",
      timeout: 10_000,
    });

    const isMobile = testInfo.project.name === "mobile-chromium";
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

    // 2. 真实点击复制并验证剪贴板内容、成功态高亮与 1 秒自动复位
    const firstFrame = page.locator(".expressive-code .frame").first();
    const firstBtn = firstFrame.locator(".copy-btn");
    await firstFrame.scrollIntoViewIfNeeded();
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

    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toBe(metrics[0].expectedCode);
    expect(clipboardText.length).toBeGreaterThan(20);

    // 1 秒后成功态应自动恢复
    await page.waitForTimeout(1150);
    await expect(firstBtn).not.toHaveClass(/success/);
    await expect(firstBtn).toHaveAttribute("aria-label", "复制代码");
  });
});
