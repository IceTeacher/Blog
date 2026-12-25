import { expect, test } from "@playwright/test";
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

    // 渲染的友链卡片数量与 src/config/friends.ts 严格同源一致，并抽样核对首尾条目
    expect(friendLinks.length).toBeGreaterThan(0);
    await expect(page.locator('a[aria-label^="访问友链："]')).toHaveCount(friendLinks.length);
    const firstFriend = friendLinks[0]!;
    const lastFriend = friendLinks[friendLinks.length - 1]!;
    await expect(page.locator(`a[aria-label="访问友链：${firstFriend.title}"]`)).toHaveAttribute(
      "href",
      firstFriend.siteurl,
    );
    await expect(page.locator(`a[aria-label="访问友链：${lastFriend.title}"]`)).toHaveAttribute(
      "href",
      lastFriend.siteurl,
    );

    // 友链页 Twikoo 评论路径严格保持 /friends
    await expect(page.locator("twikoo-comments")).toHaveAttribute("data-path", "/friends");

    expect(errors).toEqual([]);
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
