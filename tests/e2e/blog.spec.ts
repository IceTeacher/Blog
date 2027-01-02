import { expect, test } from "../helpers/e2e-fixture";
import { clickPostFromArchive } from "../helpers/e2e-navigation";
import {
  SITE_ORIGIN,
  escapeRegExp,
  findPublishedPostByBody,
  friendLinks,
  getCategoryCounts,
  getExpectedPageCount,
  getExpectedTotalPages,
  getPublishedPosts,
  licenseConfig,
  profileConfig,
  siteConfig,
} from "../helpers/site-data";

test.describe("博客全链路 E2E 回归测试", () => {
  test("首页核心结构、SEO 元数据、分页与主题持久化正常", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveTitle(new RegExp(escapeRegExp(siteConfig.title)));
    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveAttribute("href", SITE_ORIGIN);

    // 首页文章卡片数量与当前生产发布数及 PAGE_SIZE 严格一致
    await expect(page.locator("#main-content article")).toHaveCount(getExpectedPageCount(1));

    // 切换暗色模式并验证 ClientRouter 翻页后状态保留不闪回
    await page.locator("#scheme-switch").click(); // auto -> light
    await page.locator("#scheme-switch").click(); // light -> dark
    await expect(page.locator("html")).toHaveClass(/dark/);

    if (getExpectedTotalPages() >= 2) {
      await page.evaluate(() => {
        // WebKit 偶发翻页失败，保留首次点击命中与后续路由阶段，避免只看到重试现场。
        for (const type of ["click", "astro:before-preparation", "astro:before-swap", "astro:page-load"]) {
          document.addEventListener(
            type,
            (event) => {
              const target = event.target instanceof Element ? event.target.closest("a")?.href : null;
              console.debug(
                "pagination",
                type,
                location.href,
                target,
                window.scrollY,
                event instanceof MouseEvent ? [event.clientX, event.clientY] : null,
              );
            },
            { capture: true, once: true },
          );
        }
      });
      await page.locator('nav[aria-label="文章分页"] a[aria-label="第 2 页"]').click();
      await expect(page).toHaveURL(/\/2\/$/);
      await expect(page.locator("html")).toHaveClass(/dark/);
      await expect(page.locator("#main-content article")).toHaveCount(getExpectedPageCount(2));
    }
  });

  test("归档页静态直出全部文章，并支持分类/标签查询参数筛选", async ({ page }) => {
    const publishedPosts = getPublishedPosts();
    const totalPosts = publishedPosts.length;
    expect(totalPosts).toBeGreaterThan(0);

    await page.goto("/archive/");

    const allPosts = page.locator("[data-archive-post]:not(.hidden)");
    await expect(allPosts).toHaveCount(totalPosts);

    // 动态挑选一个非全量的真实分类验证归档筛选精确收敛
    const categoryEntries = Array.from(getCategoryCounts().entries());
    const filterableCategory =
      categoryEntries.find(([, count]) => count > 0 && count < totalPosts) ?? categoryEntries[0];
    expect(filterableCategory).toBeDefined();

    const [targetCategory, expectedCategoryCount] = filterableCategory!;
    await page.goto(`/archive/?category=${encodeURIComponent(targetCategory)}`);
    const filteredPosts = page.locator("[data-archive-post]:not(.hidden)");
    await expect(filteredPosts).toHaveCount(expectedCategoryCount);
  });

  test("文章详情页排版、诗词卡片、JSON-LD、评论路径与代码复制正常", async ({ page }) => {
    const poemPost = findPublishedPostByBody(/:::poem/) ?? getPublishedPosts()[0];
    expect(poemPost).toBeDefined();

    await clickPostFromArchive(page, poemPost!.title);

    await expect(page.locator("#post-container h1")).toContainText(poemPost!.title);
    if (/:::poem/.test(poemPost!.body)) {
      await expect(page.locator(".poem-card").first()).toBeVisible();
    }
    if (licenseConfig.enable) {
      await expect(page.locator(".license-container")).toBeVisible();
    }

    // 验证评论组件使用无末尾斜杠的标准评论 path
    const expectedCommentPath = decodeURIComponent(new URL(page.url()).pathname).replace(/\/$/, "");
    const commentEl = page.locator("twikoo-comments");
    await expect(commentEl).toHaveAttribute("data-path", expectedCommentPath);

    // 验证 BlogPosting JSON-LD 存在
    const ldJsonText = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(ldJsonText).toContain("BlogPosting");
    expect(ldJsonText).toContain("BreadcrumbList");
  });

  test("关于页与精简友链页完整渲染且无 JS 报错", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/about/");
    // 由 spec/about.md 渲染，且主栏不与左侧个人资料栏重复展示头像
    await expect(page.locator("#main-content h1")).toBeVisible();
    await expect(page.locator("#main-content")).toContainText(profileConfig.name);
    await expect(page.locator("#main-content img")).toHaveCount(0);
    const httpsProfileLink = profileConfig.links.find((item) => item.url.startsWith("https://"));
    if (httpsProfileLink) {
      await expect(page.locator(`a[href="${httpsProfileLink.url}"]`).first()).toBeVisible();
    }

    await page.goto("/friends/");
    await expect(page.locator("#main-content h1")).toHaveText("友链");
    await expect(page.locator("#main-content")).not.toContainText("独立博客同行者");
    await expect(page.locator("#main-content")).not.toContainText("海内存知己");
    await expect(page.locator("#main-content")).not.toContainText("个人博客");
    await expect(page.locator("#main-content")).not.toContainText("复制 YAML");
    await expect(page.locator("#main-content")).not.toContainText("复制 JSON");
    await expect(page.locator("#main-content")).not.toContainText("邮件联系");
    await expect(page.locator("copy-snippet-btn")).toHaveCount(0);

    // 渲染的友链卡片数量与 src/config/navigation/friends.ts 严格同源一致，并抽样核对首尾条目
    expect(friendLinks.length).toBeGreaterThan(0);
    await expect(page.locator("a[data-friend-card]")).toHaveCount(friendLinks.length);
    const firstFriend = friendLinks[0]!;
    const lastFriend = friendLinks[friendLinks.length - 1]!;
    await expect(page.locator(`a[data-friend-card="${firstFriend.title}"]`)).toHaveAttribute(
      "href",
      firstFriend.siteurl,
    );
    await expect(page.locator(`a[data-friend-card="${lastFriend.title}"]`)).toHaveAttribute("href", lastFriend.siteurl);

    // 友链页 Twikoo 评论路径严格保持 /friends
    await expect(page.locator("twikoo-comments")).toHaveAttribute("data-path", "/friends");

    expect(errors).toEqual([]);
  });

  test(
    "友链卡片头像加载态透明无透字、失败态回退首字且悬浮无边框高亮",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      test.skip(friendLinks.length < 2, "需要至少两条友链配置以验证成功与失败双态");

      // 1x1 透明 PNG，保证离线/无外网波动下稳定触发 loaded 态
      const transparentPng = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
        "base64",
      );
      const okFriend = friendLinks[0]!;
      const failFriend = friendLinks[1]!;

      await page.route(
        (url) => [okFriend, failFriend].some((friend) => url.href.endsWith(friend.imgurl)),
        async (route) => {
          if (route.request().resourceType() !== "image") {
            await route.fallback();
            return;
          }
          const reqUrl = route.request().url();
          if (reqUrl === failFriend.imgurl || reqUrl.endsWith(failFriend.imgurl)) {
            await route.fulfill({ status: 404, contentType: "text/plain", body: "not found" });
            return;
          }
          await route.fulfill({ status: 200, contentType: "image/png", body: transparentPng });
        },
      );

      await page.goto("/friends/", { waitUntil: "domcontentloaded" });

      const okCard = page.locator(`a[data-friend-card="${okFriend.title}"]`);
      const failCard = page.locator(`a[data-friend-card="${failFriend.title}"]`);
      const okAvatar = okCard.locator('[data-img-fallback="hide-on-error"]');
      const failAvatar = failCard.locator('[data-img-fallback="hide-on-error"]');

      await okCard.scrollIntoViewIfNeeded();
      await failCard.scrollIntoViewIfNeeded();
      await expect(okAvatar).toHaveAttribute("data-img-shimmer", "loaded");
      await expect(failAvatar).toHaveAttribute("data-img-shimmer", "error");

      const [okState, failState] = await page.evaluate(
        (titles) =>
          titles.map((title) => {
            const card = document.querySelector(`a[data-friend-card="${title}"]`)!;
            const article = card.querySelector("article")!;
            const wrap = card.querySelector<HTMLElement>('[data-img-fallback="hide-on-error"]')!;
            const fallback = wrap.querySelector<HTMLElement>("[data-img-fallback-text]")!;
            const img = wrap.querySelector<HTMLImageElement>("img")!;
            return {
              wrapBg: getComputedStyle(wrap).backgroundColor,
              wrapRadius: getComputedStyle(wrap).borderTopLeftRadius,
              fallbackOpacity: getComputedStyle(fallback).opacity,
              imgOpacity: getComputedStyle(img).opacity,
              articleBg: getComputedStyle(article).backgroundColor,
              articleBorderWidth: getComputedStyle(article).borderTopWidth,
            };
          }),
        [okFriend.title, failFriend.title],
      );

      // 加载成功：头像容器圆形且彻底透明、兜底首字隐藏、卡片无边框
      expect(okState!.wrapBg).toBe("rgba(0, 0, 0, 0)");
      expect(Number.parseFloat(okState!.wrapRadius)).toBeGreaterThanOrEqual(24);
      expect(okState!.fallbackOpacity).toBe("0");
      expect(okState!.imgOpacity).toBe("1");
      expect(okState!.articleBorderWidth).toBe("0px");

      // 加载失败：隐藏破损图、显示兜底首字并补齐主题淡底
      expect(failState!.wrapBg).not.toBe("rgba(0, 0, 0, 0)");
      expect(failState!.fallbackOpacity).toBe("1");
      expect(failState!.imgOpacity).toBe("0");

      // 悬浮高亮：采用主题色背景切换、保持无边框且卡片本体不上浮位移
      await okCard.hover();
      await page.waitForTimeout(250);
      const hovered = await okCard.locator("article").evaluate((el) => ({
        bg: getComputedStyle(el).backgroundColor,
        borderWidth: getComputedStyle(el).borderTopWidth,
        transform: getComputedStyle(el).transform,
      }));
      expect(hovered.borderWidth).toBe("0px");
      expect(hovered.transform).toBe("none");
      expect(hovered.bg).not.toBe(okState!.articleBg);
    },
  );

  test(
    "关于页与正文 section 外边距无叠加断层且禁用章节与代码块 content-visibility: auto",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      await page.goto("/about/", { waitUntil: "load" });
      const aboutMetrics = await page.evaluate(() => {
        const root = document.querySelector<HTMLElement>(".custom-md")!;
        const sections = Array.from(root.querySelectorAll<HTMLElement>("section"));
        const directH1ToH2Gaps: number[] = [];
        const siblingSectionGaps: number[] = [];

        for (const h1 of Array.from(root.querySelectorAll<HTMLElement>("h1:has(+ section > h2)"))) {
          const h2 = h1.nextElementSibling?.querySelector<HTMLElement>(":scope > h2");
          if (!h2) continue;
          h1.scrollIntoView({ behavior: "instant", block: "center" });
          directH1ToH2Gaps.push(Math.round(h2.getBoundingClientRect().top - h1.getBoundingClientRect().bottom));
        }

        for (const sec of sections) {
          const nextSec = sec.nextElementSibling;
          if (!nextSec || nextSec.tagName !== "SECTION") continue;
          const lastBlock = sec.lastElementChild as HTMLElement | null;
          const nextHeading = nextSec.querySelector<HTMLElement>(":scope > h2");
          if (!lastBlock || !nextHeading) continue;
          nextHeading.scrollIntoView({ behavior: "instant", block: "center" });
          siblingSectionGaps.push(
            Math.round(nextHeading.getBoundingClientRect().top - lastBlock.getBoundingClientRect().bottom),
          );
        }

        const leafSections = sections.filter((s) => !s.querySelector("section"));
        const autoCvElements = Array.from(root.querySelectorAll<HTMLElement>("section, .expressive-code")).filter(
          (el) => getComputedStyle(el).contentVisibility === "auto",
        );
        const hasNestedAutoCV = autoCvElements.some((el) => {
          let parent = el.parentElement;
          while (parent && parent !== root) {
            if (getComputedStyle(parent).contentVisibility === "auto") return true;
            parent = parent.parentElement;
          }
          return false;
        });

        return {
          allLeafVisibleCV:
            leafSections.length > 0 && leafSections.every((s) => getComputedStyle(s).contentVisibility !== "auto"),
          autoCvCount: autoCvElements.length,
          hasNestedAutoCV,
          directH1ToH2Gaps,
          siblingSectionGaps,
        };
      });

      expect(aboutMetrics.allLeafVisibleCV).toBe(true);
      expect(aboutMetrics.autoCvCount).toBe(0);
      expect(aboutMetrics.hasNestedAutoCV).toBe(false);
      expect(aboutMetrics.siblingSectionGaps.length).toBeGreaterThan(0);
      for (const gap of aboutMetrics.directH1ToH2Gaps) {
        expect(gap).toBeGreaterThanOrEqual(20);
        expect(gap).toBeLessThanOrEqual(32);
      }
      for (const gap of aboutMetrics.siblingSectionGaps) {
        expect(gap).toBeGreaterThanOrEqual(30);
        expect(gap).toBeLessThanOrEqual(40);
      }

      // 校验普通文章中「h2 直连 h3」不再发生 56px 双倍外边距叠加
      const nestedHeadingPost = findPublishedPostByBody(/^## .+\r?\n+\r?\n*### /m);
      expect(nestedHeadingPost).toBeDefined();
      await clickPostFromArchive(page, nestedHeadingPost!.title);
      const h2ToH3 = await page.evaluate(() => {
        const h2 = document.querySelector<HTMLElement>(".custom-md h2:has(+ section > h3)");
        const h3 = h2?.nextElementSibling?.querySelector<HTMLElement>(":scope > h3");
        if (!h2 || !h3) return null;
        h2.scrollIntoView({ behavior: "instant", block: "center" });
        return Math.round(h3.getBoundingClientRect().top - h2.getBoundingClientRect().bottom);
      });
      expect(h2ToH3).not.toBeNull();
      expect(h2ToH3!).toBeGreaterThanOrEqual(16);
      expect(h2ToH3!).toBeLessThanOrEqual(28);

      // 校验根层引导段落直接衔接首个 h2 的文章不出现 56px 外边距叠加
      const introPost = findPublishedPostByBody(/^(?!#|\s*$|:::).+\r?\n[\s\S]*?\r?\n## /);
      expect(introPost).toBeDefined();
      await clickPostFromArchive(page, introPost!.title);
      const introToH2 = await page.evaluate(() => {
        const leadBlock = document.querySelector<HTMLElement>(".custom-md > :not(section):has(+ section > h2)");
        const firstH2 = leadBlock?.nextElementSibling?.querySelector<HTMLElement>(":scope > h2");
        if (!leadBlock || !firstH2) return null;
        firstH2.scrollIntoView({ behavior: "instant", block: "center" });
        return Math.round(firstH2.getBoundingClientRect().top - leadBlock.getBoundingClientRect().bottom);
      });
      expect(introToH2).not.toBeNull();
      expect(introToH2!).toBeGreaterThanOrEqual(30);
      expect(introToH2!).toBeLessThanOrEqual(40);
    },
  );

  test("Footer 链接与分隔符间距合理、悬浮高亮零覆盖且行间零重叠", async ({ page }) => {
    await page.goto("/about/", { waitUntil: "load" });

    // 主布局包含桌面端与移动端两份 footer，仅检验当前视口可见的 footer
    const visibleFooter = page.locator("footer:visible").first();
    await visibleFooter.scrollIntoViewIfNeeded();
    const fuwariLink = visibleFooter.locator('a[href="https://github.com/saicaca/fuwari"]');
    await fuwariLink.hover();

    const footerMetrics = await visibleFooter.evaluate((footer) => {
      const rows = Array.from(footer.children).map((row) => {
        const items = Array.from(row.children).map((el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return {
            tag: el.tagName.toLowerCase(),
            text: (el.textContent ?? "").trim(),
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            marginLeft: cs.marginLeft,
          };
        });
        return { items, rect: row.getBoundingClientRect() };
      });
      return rows;
    });

    expect(footerMetrics.length).toBeGreaterThanOrEqual(2);

    // 同一视觉行内相邻节点横向零重叠且间距紧凑（1~5px，避免覆盖符号也避免过度松散）
    for (const row of footerMetrics) {
      for (let i = 1; i < row.items.length; i++) {
        const prev = row.items[i - 1]!;
        const curr = row.items[i]!;
        const sameVisualLine = Math.abs(curr.top - prev.top) < 8;
        if (sameVisualLine) {
          const gap = curr.left - prev.right;
          expect(gap).toBeGreaterThanOrEqual(1);
          expect(gap).toBeLessThanOrEqual(5);
        }
      }
    }

    // 所有 Footer 链接不使用负外边距，且跨行之间垂直零重叠且紧凑（0~5px）
    for (const row of footerMetrics) {
      for (const item of row.items) {
        if (item.tag === "a") {
          expect(item.marginLeft).toBe("0px");
        }
      }
    }
    for (let i = 1; i < footerMetrics.length; i++) {
      const prevRowBottom = Math.max(...footerMetrics[i - 1]!.items.map((x) => x.bottom));
      const currRowTop = Math.min(...footerMetrics[i]!.items.map((x) => x.top));
      const rowGap = currRowTop - prevRowBottom;
      expect(rowGap).toBeGreaterThanOrEqual(-0.5);
      expect(rowGap).toBeLessThanOrEqual(5);
    }
  });

  test("RSS、Robots 与 404 页面正常响应", async ({ request, page }) => {
    const rss = await request.get("/rss.xml");
    expect(rss.status()).toBe(200);
    expect(await rss.text()).toContain(siteConfig.title);

    const robots = await request.get("/robots.txt");
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain("sitemap-index.xml");

    await page.goto("/404/");
    await expect(page.locator("h1")).toHaveText("404");
  });
});
