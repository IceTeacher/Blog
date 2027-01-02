import { expect, test } from "../helpers/e2e-fixture";
import { resolvePostHrefFromArchive } from "../helpers/e2e-navigation";
import { findPublishedPostByBody } from "../helpers/site-data";

/**
 * 解析 Markdown 正文中的 H2/H3 结构（忽略围栏代码块），判断文章后半段是否存在含 ≥2 个 H3 子节的父 H2
 */
function hasMultiChildH2InSecondHalf(body: string): boolean {
  const headings: Array<{ depth: 2 | 3 }> = [];
  let inFence = false;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/^(?:`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^##\s+/.test(line)) headings.push({ depth: 2 });
    else if (/^###\s+/.test(line)) headings.push({ depth: 3 });
  }
  if (headings.length < 8) return false;
  const halfStart = Math.floor(headings.length / 2);
  let h3CountInCurrentH2 = 0;
  for (let i = 0; i < headings.length; i++) {
    if (headings[i]!.depth === 2) {
      h3CountInCurrentH2 = 0;
    } else {
      h3CountInCurrentH2 += 1;
      if (i >= halfStart && h3CountInCurrentH2 >= 2) return true;
    }
  }
  return false;
}

test.describe("2XL 桌面宽屏文章目录高亮与视口联动回归", () => {
  test("深层嵌套章节滚屏时，目录高亮框随视口移动而非从首项拉长至当前标题", { tag: ["@desktop"] }, async ({ page }) => {
    const nestedPost = findPublishedPostByBody(/^## /m, (post) => hasMultiChildH2InSecondHalf(post.body));
    expect(nestedPost, "应至少存在一篇后半段包含多 H3 嵌套章节的已发布文章").toBeDefined();

    await page.setViewportSize({ width: 1600, height: 900 });
    const postHref = await resolvePostHrefFromArchive(page, nestedPost!.title);
    await page.goto(postHref, { waitUntil: "load" });

    // 先滚入首个章节（避开顶部 Banner 与封面图占位，使 #toc-wrapper 显示并让首节进入视口）
    await page.evaluate(() => {
      const firstEntry = document.querySelector<HTMLAnchorElement>("table-of-contents a[href^='#']");
      const firstId = firstEntry ? decodeURIComponent(firstEntry.hash.substring(1)) : "";
      document.getElementById(firstId)?.scrollIntoView({ behavior: "instant", block: "start" });
    });

    // 等待入场动画结束后 <table-of-contents> 完成初始化并渲染高亮指示框
    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const indicator = document.querySelector<HTMLElement>("table-of-contents #active-indicator");
          return indicator ? Number.parseFloat(indicator.style.height || "0") : 0;
        });
      })
      .toBeGreaterThan(0);

    const initialTop = await page.evaluate(() => {
      const indicator = document.querySelector<HTMLElement>("table-of-contents #active-indicator");
      return indicator ? Number.parseFloat(indicator.style.top || "0") : 0;
    });
    expect(initialTop).toBeLessThanOrEqual(4);

    // 动态定位一个位于中后段、嵌套在含多子节 H2 内且自身不是该 H2 首个子节的深层 H3
    // （确保其前序兄弟 H3 会滚出视口，从而严格验证父级 H2 不会跨越前序兄弟拉长高亮条）
    const target = await page.evaluate(() => {
      const entries = Array.from(document.querySelectorAll<HTMLAnchorElement>("table-of-contents a[href^='#']"));
      for (let i = entries.length - 2; i >= Math.floor(entries.length / 2); i--) {
        const id = decodeURIComponent(entries[i]!.hash.substring(1));
        const heading = document.getElementById(id);
        const ownSection = heading?.parentElement;
        if (heading?.tagName === "H3" && ownSection?.tagName === "SECTION") {
          const parentSection = ownSection.parentElement;
          const siblingSections = parentSection
            ? Array.from(parentSection.children).filter((el) => el.tagName === "SECTION")
            : [];
          const siblingIndex = siblingSections.indexOf(ownSection);
          if (siblingSections.length >= 2 && siblingIndex >= 1) {
            return { idx: i, id, total: entries.length };
          }
        }
      }
      return null;
    });
    expect(target, "文章应包含可用于验证嵌套高亮的深层 H3 子章节").not.toBeNull();

    // 滚动到目标深层 H3（跨章节跳转时等待双帧确认视口稳定）
    await page.evaluate(async (id) => {
      const el = document.getElementById(id);
      if (!el) return;
      for (let attempt = 0; attempt < 10; attempt++) {
        el.scrollIntoView({ behavior: "instant", block: "start" });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const top = el.getBoundingClientRect().top;
        if (top >= -20 && top <= window.innerHeight * 0.4) break;
      }
    }, target!.id);

    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const entries = Array.from(document.querySelectorAll<HTMLAnchorElement>("table-of-contents a[href^='#']"));
          return entries.map((el, i) => (el.classList.contains("visible") ? i : -1)).filter((i) => i >= 0);
        });
      })
      .toContain(target!.idx);

    const deepState = await page.evaluate(() => {
      const toc = document.querySelector<HTMLElement>("table-of-contents")!;
      const indicator = toc.querySelector<HTMLElement>("#active-indicator")!;
      const entries = Array.from(toc.querySelectorAll<HTMLAnchorElement>("a[href^='#']"));
      const visibleIndices = entries.map((el, i) => (el.classList.contains("visible") ? i : -1)).filter((i) => i >= 0);
      const firstVisible = entries[visibleIndices[0]!]!;
      const lastVisible = entries[visibleIndices[visibleIndices.length - 1]!]!;
      const tocRect = toc.getBoundingClientRect();
      return {
        visibleIndices,
        indicatorTop: Number.parseFloat(indicator.style.top || "0"),
        indicatorHeight: Number.parseFloat(indicator.style.height || "0"),
        expectedTop: firstVisible.getBoundingClientRect().top - tocRect.top,
        expectedHeight: lastVisible.getBoundingClientRect().bottom - firstVisible.getBoundingClientRect().top,
      };
    });

    // 1. 首项不得被错误拉入高亮
    expect(deepState.visibleIndices).not.toContain(0);
    // 2. 高亮下标必须严格连续（无祖先跨越未激活子节的空洞）
    for (let k = 1; k < deepState.visibleIndices.length; k++) {
      expect(deepState.visibleIndices[k]).toBe(deepState.visibleIndices[k - 1]! + 1);
    }
    // 3. 高亮指示框已随视口显著下移且尺寸与激活项几何包络一致
    expect(deepState.indicatorTop).toBeGreaterThan(100);
    expect(Math.abs(deepState.indicatorTop - deepState.expectedTop)).toBeLessThanOrEqual(2);
    expect(Math.abs(deepState.indicatorHeight - deepState.expectedHeight)).toBeLessThanOrEqual(2);

    // 滚回首个章节后，指示框应同步回落至首段章节附近
    await page.evaluate(async () => {
      const firstEntry = document.querySelector<HTMLAnchorElement>("table-of-contents a[href^='#']");
      const firstId = firstEntry ? decodeURIComponent(firstEntry.hash.substring(1)) : "";
      const el = document.getElementById(firstId);
      if (!el) return;
      for (let attempt = 0; attempt < 10; attempt++) {
        el.scrollIntoView({ behavior: "instant", block: "start" });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const top = el.getBoundingClientRect().top;
        if (top >= -20 && top <= window.innerHeight * 0.4) break;
      }
    });
    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const indicator = document.querySelector<HTMLElement>("table-of-contents #active-indicator");
          return indicator ? Number.parseFloat(indicator.style.top || "9999") : 9999;
        });
      })
      .toBeLessThanOrEqual(4);
  });

  test("冷启动首次点击目录跳转远端嵌套子章节应精准落位", { tag: ["@desktop"] }, async ({ page }) => {
    const nestedPost = findPublishedPostByBody(/^## /m, (post) => hasMultiChildH2InSecondHalf(post.body));
    expect(nestedPost, "应至少存在一篇后半段包含多 H3 嵌套章节的已发布文章").toBeDefined();

    await page.setViewportSize({ width: 1600, height: 900 });
    const postHref = await resolvePostHrefFromArchive(page, nestedPost!.title);
    await page.goto(postHref, { waitUntil: "load" });

    // 仅滚入首个章节以激活 TOC，确保下方深层章节从未被滚动访问过
    await page.evaluate(() => {
      const firstEntry = document.querySelector<HTMLAnchorElement>("table-of-contents a[href^='#']");
      const firstId = firstEntry ? decodeURIComponent(firstEntry.hash.substring(1)) : "";
      document.getElementById(firstId)?.scrollIntoView({ behavior: "instant", block: "start" });
    });

    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const indicator = document.querySelector<HTMLElement>("table-of-contents #active-indicator");
          return indicator ? Number.parseFloat(indicator.style.height || "0") : 0;
        });
      })
      .toBeGreaterThan(0);

    const target = await page.evaluate(() => {
      const entries = Array.from(document.querySelectorAll<HTMLAnchorElement>("table-of-contents a[href^='#']"));
      for (let i = entries.length - 2; i >= Math.floor(entries.length / 2); i--) {
        const id = decodeURIComponent(entries[i]!.hash.substring(1));
        const heading = document.getElementById(id);
        const ownSection = heading?.parentElement;
        if (heading?.tagName === "H3" && ownSection?.tagName === "SECTION") {
          const parentSection = ownSection.parentElement;
          const siblingSections = parentSection
            ? Array.from(parentSection.children).filter((el) => el.tagName === "SECTION")
            : [];
          if (siblingSections.length >= 2 && siblingSections.indexOf(ownSection) >= 1) {
            return { idx: i, id, href: entries[i]!.getAttribute("href")! };
          }
        }
      }
      return null;
    });
    expect(target, "文章应包含可用于验证首次点击跳转的深层 H3 子章节").not.toBeNull();

    // Why: 真实用户点击目录链接时，上方章节若存在未锁尺寸的媒体或 content-visibility 占位估算偏差，
    // 浏览器会按占位高度滚动后再被上方展开顶出上千像素，因此必须断言首次 click 即精准落位。
    await page.locator(`table-of-contents a[href="${target!.href}"]`).click();

    await expect
      .poll(async () => {
        return page.evaluate((id) => {
          const el = document.getElementById(id);
          return el ? el.getBoundingClientRect().top : Number.POSITIVE_INFINITY;
        }, target!.id);
      })
      .toBeLessThanOrEqual(120);

    const landedTop = await page.evaluate((id) => {
      const el = document.getElementById(id);
      return el ? el.getBoundingClientRect().top : Number.POSITIVE_INFINITY;
    }, target!.id);

    expect(landedTop).toBeGreaterThanOrEqual(-40);
    expect(landedTop).toBeLessThanOrEqual(120);
    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const entries = Array.from(document.querySelectorAll<HTMLAnchorElement>("table-of-contents a[href^='#']"));
          return entries.map((a, i) => (a.classList.contains("visible") ? i : -1)).filter((i) => i >= 0);
        });
      })
      .toContain(target!.idx);
  });
});

test.describe("冷启动目录跳转与媒体防偏移真实网络回归", () => {
  test(
    "真实网络冷启动直达含视频与画廊长文深层锚点及点击目录跳转均零错位",
    { tag: ["@chromium"] },
    async ({ page, request }, testInfo) => {
      // Why: 该用例在无缓存真实网络下连续解码全部外链图片与 5 条 1080P MP4，若 4~6 个浏览器项目同秒并发拉流会触发 EdgeOne 单 IP 限流（HTTP 567）；
      // 固定在桌面端（1600×900）与移动端（390×844）双 Chromium 视口下执行真实网络校验，其余跨内核布局与代码块回归保持全内核覆盖。
      test.setTimeout(45_000);

      const mediaPost = findPublishedPostByBody(/^::video\b/m, (post) => /^:::gallery\b/m.test(post.body));
      test.skip(!mediaPost, "当前仓库无同时包含 ::video 与 :::gallery 的已发布文章");

      const isMobile = testInfo.project.name.startsWith("mobile-");
      if (!isMobile) {
        await page.setViewportSize({ width: 1600, height: 900 });
      }

      // 仅通过本地静态归档与 HTML 抓取解析目标深层 H3（不污染浏览器对正文图片/视频的冷启动缓存）
      const postHref = await resolvePostHrefFromArchive(page, mediaPost!.title);
      const postHtml = await (await request.get(postHref)).text();
      const galleryIdx = postHtml.indexOf("md-gallery");
      const videoIdx = postHtml.indexOf("md-video");
      const afterMediaStart = Math.max(galleryIdx, videoIdx);
      expect(afterMediaStart, "目标文章 HTML 应同时包含 md-gallery 与 md-video").toBeGreaterThan(-1);

      const targetHeadingMatch = postHtml.slice(afterMediaStart).match(/<h3\b[^>]*\bid="([^"]+)"/i);
      expect(targetHeadingMatch?.[1], "视频与画廊之后应存在可用于验证的深层 H3 锚点").toBeTruthy();
      const targetId = targetHeadingMatch![1]!;

      // 1. 真实网络无缓存直达 #hash 锚点
      await page.goto(`${postHref}#${encodeURIComponent(targetId)}`, { waitUntil: "load" });
      await page.waitForFunction((id) => Boolean(document.getElementById(id)), targetId);
      // 等待冷启动 .onload-animation（fade-in-up 的 translateY(2rem)->0）收口，隔离入场位移与媒体 CLS
      await page.waitForFunction(
        () =>
          !document
            .getAnimations()
            .some((a) => (a as CSSAnimation).animationName === "fade-in-up" && a.playState === "running"),
      );

      const beforeMedia = await page.evaluate((id) => {
        const targetEl = document.getElementById(id)!;
        const targetRect = targetEl.getBoundingClientRect();
        const targetDocTop = targetRect.top + window.scrollY;
        const aboveMedia = Array.from(document.querySelectorAll<HTMLElement>(".custom-md img, .custom-md video"))
          .map((el, index) => {
            const rect = el.getBoundingClientRect();
            return {
              index,
              tag: el.tagName.toLowerCase(),
              docTop: rect.top + window.scrollY,
              width: Math.round(rect.width),
              height: Math.round(rect.height),
              isGalleryImg: el.classList.contains("md-gallery-img"),
              hasMaxHeight: /max-height\s*:/i.test(el.getAttribute("style") || ""),
            };
          })
          .filter((item) => item.docTop < targetDocTop);

        return {
          targetTop: Math.round(targetRect.top),
          targetDocTop: Math.round(targetDocTop),
          aboveMedia,
        };
      }, targetId);

      // 直达锚点首帧即精准落位，且目标上方所有图片与视频在解码前均已有确定几何高度（零 0x0 塌陷）
      expect(Math.abs(beforeMedia.targetTop), "冷启动直达深层锚点首帧不得大幅错位").toBeLessThanOrEqual(40);
      expect(beforeMedia.aboveMedia.some((m) => m.tag === "img")).toBe(true);
      expect(beforeMedia.aboveMedia.some((m) => m.tag === "video")).toBe(true);
      for (const item of beforeMedia.aboveMedia) {
        expect(item.height, `锚点上方 ${item.tag}#${item.index} 应在解码前锁定正高度`).toBeGreaterThan(80);
        if (!isMobile && item.isGalleryImg && item.hasMaxHeight) {
          // 限高画廊图片按准确原图比例收口，不被拉伸至整栏宽
          expect(item.width, `桌面端限高画廊图 #${item.index} 应保持精确比例宽度`).toBeLessThanOrEqual(245);
        }
      }

      // 2. 逐个滚入上方图片与视频并停留至其完成真实网络解码 / 元数据加载，再核对目标锚点坐标零漂移
      const mediaStatus = await page.evaluate(async (count) => {
        const nodes = Array.from(document.querySelectorAll<HTMLElement>(".custom-md img, .custom-md video")).slice(
          0,
          count,
        );
        const probe = document.createElement("video");
        const supportsMp4 = probe.canPlayType('video/mp4; codecs="avc1.42E01E"') !== "";
        const failures: string[] = [];
        for (let i = 0; i < nodes.length; i++) {
          const el = nodes[i]!;
          el.scrollIntoView({ behavior: "instant", block: "center" });
          const deadline = Date.now() + 8000;
          if (el.tagName === "IMG") {
            const img = el as HTMLImageElement;
            while (!(img.complete && img.naturalWidth > 0) && Date.now() < deadline) {
              await new Promise((r) => setTimeout(r, 80));
            }
            if (!(img.complete && img.naturalWidth > 0)) {
              failures.push(`img#${i}(${img.src}): complete=${img.complete}, nw=${img.naturalWidth}`);
            }
          } else if (supportsMp4) {
            const video = el as HTMLVideoElement;
            while (video.readyState < 1 && Date.now() < deadline) {
              await new Promise((r) => setTimeout(r, 80));
            }
            if (video.readyState < 1) {
              failures.push(
                `video#${i}(${video.currentSrc || video.src}): rs=${video.readyState}, ns=${video.networkState}`,
              );
            }
          }
        }
        return { failures };
      }, beforeMedia.aboveMedia.length);

      expect(mediaStatus.failures, "锚点上方全部真实外链图片与视频均应成功解码或加载元数据").toEqual([]);

      const afterMedia = await page.evaluate(
        ({ id, count }) => {
          const targetEl = document.getElementById(id)!;
          const targetDocTop = targetEl.getBoundingClientRect().top + window.scrollY;
          const heights = Array.from(document.querySelectorAll<HTMLElement>(".custom-md img, .custom-md video"))
            .slice(0, count)
            .map((el) => Math.round(el.getBoundingClientRect().height));
          return { targetDocTop: Math.round(targetDocTop), heights };
        },
        { id: targetId, count: beforeMedia.aboveMedia.length },
      );

      expect(
        Math.abs(afterMedia.targetDocTop - beforeMedia.targetDocTop),
        "上方真实外链图片、视频与卡片完成加载后，深层锚点文档纵坐标漂移不得超过 4px",
      ).toBeLessThanOrEqual(4);
      for (let i = 0; i < beforeMedia.aboveMedia.length; i++) {
        expect(
          Math.abs(afterMedia.heights[i]! - beforeMedia.aboveMedia[i]!.height),
          `锚点上方媒体 #${i}（${beforeMedia.aboveMedia[i]!.tag}）加载前后高度变化不得超过 1.5px`,
        ).toBeLessThanOrEqual(1.5);
      }

      // 3. 桌面宽屏额外验证：页面顶部点击右侧 TOC 跳转同一深层锚点精准落位且高亮
      if (!isMobile) {
        await page.evaluate(() => {
          const firstEntry = document.querySelector<HTMLAnchorElement>("table-of-contents a[href^='#']");
          const firstId = firstEntry ? decodeURIComponent(firstEntry.hash.substring(1)) : "";
          document.getElementById(firstId)?.scrollIntoView({ behavior: "instant", block: "start" });
        });

        await expect
          .poll(() =>
            page.evaluate(() => {
              const indicator = document.querySelector<HTMLElement>("table-of-contents #active-indicator");
              return indicator ? Number.parseFloat(indicator.style.height || "0") : 0;
            }),
          )
          .toBeGreaterThan(0);

        const tocTargetHref = await page.evaluate((id) => {
          const entries = Array.from(document.querySelectorAll<HTMLAnchorElement>("table-of-contents a[href^='#']"));
          const found = entries.find((a) => decodeURIComponent(a.hash.substring(1)) === id);
          return found?.getAttribute("href") ?? null;
        }, targetId);
        expect(tocTargetHref).toBeTruthy();

        await page.locator(`table-of-contents a[href="${tocTargetHref}"]`).click();
        await expect
          .poll(() =>
            page.evaluate((id) => {
              const el = document.getElementById(id);
              return el ? Math.abs(el.getBoundingClientRect().top) : Number.POSITIVE_INFINITY;
            }, targetId),
          )
          .toBeLessThanOrEqual(120);
      }
    },
  );

  test("含父章节内代码块的博文禁用 expressive-code content-visibility 且滚屏零高度漂移", async ({ page }) => {
    const parentCodePost = findPublishedPostByBody(/^## [^\r\n]+\r?\n(?:(?!^## )[\s\S])*?```[\s\S]*?\r?\n### /m);
    test.skip(!parentCodePost, "当前仓库无父章节直接包含代码块的已发布文章");

    const postHref = await resolvePostHrefFromArchive(page, parentCodePost!.title);
    await page.goto(postHref, { waitUntil: "load" });
    // 等待冷启动 .onload-animation（fade-in-up）收口，避免入场位移被误计入代码块滚屏漂移
    await page.waitForFunction(
      () =>
        !document
          .getAnimations()
          .some((a) => (a as CSSAnimation).animationName === "fade-in-up" && a.playState === "running"),
    );

    const before = await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>(".custom-md")!;
      const autoCvCount = Array.from(root.querySelectorAll<HTMLElement>("section, .expressive-code")).filter(
        (el) => getComputedStyle(el).contentVisibility === "auto",
      ).length;
      const headings = Array.from(root.querySelectorAll<HTMLElement>("h2, h3"));
      const lastHeading = headings[headings.length - 1];
      return {
        autoCvCount,
        codeCount: root.querySelectorAll(".expressive-code").length,
        lastHeadingDocTop: lastHeading ? Math.round(lastHeading.getBoundingClientRect().top + window.scrollY) : 0,
      };
    });

    expect(before.codeCount).toBeGreaterThan(0);
    expect(before.autoCvCount, "正文 section 与 .expressive-code 均不得残留 content-visibility: auto").toBe(0);

    await page.evaluate(async () => {
      for (const el of Array.from(document.querySelectorAll<HTMLElement>(".custom-md .expressive-code"))) {
        el.scrollIntoView({ behavior: "instant", block: "center" });
        await new Promise((r) => requestAnimationFrame(r));
      }
    });

    const afterDocTop = await page.evaluate(() => {
      const headings = Array.from(document.querySelectorAll<HTMLElement>(".custom-md h2, .custom-md h3"));
      const lastHeading = headings[headings.length - 1];
      return lastHeading ? Math.round(lastHeading.getBoundingClientRect().top + window.scrollY) : 0;
    });

    expect(
      Math.abs(afterDocTop - before.lastHeadingDocTop),
      "遍历全部代码块后，文末标题文档纵坐标漂移不得超过 2px",
    ).toBeLessThanOrEqual(2);
  });
});
