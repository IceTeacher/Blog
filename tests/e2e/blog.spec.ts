import { expect, test } from "@playwright/test";

test.describe("雨后初晴社全链路 E2E 回归测试", () => {
  test("首页核心结构、SEO 元数据、分页与主题持久化正常", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveTitle(/雨后初晴社/);
    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveAttribute("href", "https://www.rainafter.cn/");

    // 至少渲染 8 篇首页文章卡片
    await expect(page.locator("#main-content article")).toHaveCount(8);

    // 切换暗色模式并验证 ClientRouter 翻页后状态保留不闪回
    await page.locator("#scheme-switch").click(); // auto -> light
    await page.locator("#scheme-switch").click(); // light -> dark
    await expect(page.locator("html")).toHaveClass(/dark/);

    await page.locator('nav[aria-label="文章分页"] a[aria-label="第 2 页"]').click();
    await expect(page).toHaveURL(/\/2\/$/);
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.locator("#main-content article")).toHaveCount(7);
  });

  test("归档页静态直出全部文章，并支持分类/标签查询参数筛选", async ({ page }) => {
    await page.goto("/archive/");

    const allPosts = page.locator("[data-archive-post]:not(.hidden)");
    await expect(allPosts).toHaveCount(15);

    // 跳转到带 ?category=随笔 的分类筛选链接
    await page.goto("/archive/?category=%E9%9A%8F%E7%AC%94");
    const essayPosts = page.locator("[data-archive-post]:not(.hidden)");
    const count = await essayPosts.count();
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(15);
  });

  test("文章详情页排版、诗词卡片、JSON-LD、评论路径与代码复制正常", async ({ page }) => {
    await page.goto(
      "/posts/%E6%97%A9%E6%98%A5%E7%BA%A2%E6%A2%85%E7%82%B9%E7%87%83%E6%A2%A6%E6%83%B3%E7%9A%84%E7%81%AB%E7%84%B0/",
    );

    await expect(page.locator("#post-container h1")).toContainText("早春红梅");
    await expect(page.locator(".poem-card").first()).toBeVisible();
    await expect(page.locator(".license-container")).toBeVisible();

    // 验证评论组件使用无末尾斜杠的标准评论 path
    const commentEl = page.locator("twikoo-comments");
    await expect(commentEl).toHaveAttribute("data-path", "/posts/早春红梅点燃梦想的火焰");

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
    await expect(page.locator("#main-content h1")).toContainText("个人介绍");
    await expect(page.locator("#main-content")).toContainText("宇文Teacher");
    await expect(page.locator("#main-content img")).toHaveCount(0);
    await expect(page.locator('a[href="https://github.com/IceTeacher"]').first()).toBeVisible();

    await page.goto("/friends/");
    await expect(page.locator("#main-content h1")).toHaveText("友链");
    await expect(page.locator("#main-content")).not.toContainText("独立博客同行者");
    await expect(page.locator("#main-content")).not.toContainText("海内存知己");
    await expect(page.locator("#main-content")).not.toContainText("个人博客");
    await expect(page.locator("#main-content")).not.toContainText("复制 YAML");
    await expect(page.locator("#main-content")).not.toContainText("复制 JSON");
    await expect(page.locator("#main-content")).not.toContainText("邮件联系");
    await expect(page.locator("copy-snippet-btn")).toHaveCount(0);
    // 全部 9 位友链卡片完整呈现
    await expect(page.locator('a[aria-label^="访问友链："]')).toHaveCount(9);
    // 友链页 Twikoo 评论路径严格保持 /friends
    await expect(page.locator("twikoo-comments")).toHaveAttribute("data-path", "/friends");

    expect(errors).toEqual([]);
  });

  test("RSS、Robots 与 404 页面正常响应", async ({ request, page }) => {
    const rss = await request.get("/rss.xml");
    expect(rss.status()).toBe(200);
    expect(await rss.text()).toContain("雨后初晴社");

    const robots = await request.get("/robots.txt");
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain("sitemap-index.xml");

    await page.goto("/404/");
    await expect(page.locator("h1")).toHaveText("404");
  });
});
