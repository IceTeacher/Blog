/** 只控制当前文章的封面与正文图片，允许同一对象的不同缩略参数。 */
export function imageTargets(posts: { image: string; body: string }[], coversOnly = false) {
  const targets = new Set<string>();
  for (const post of posts) {
    for (const value of [post.image, ...(coversOnly ? [] : (post.body.match(/https?:\/\/[^\s"')<>]+/g) ?? []))]) {
      if (/^https?:/.test(value)) targets.add(new URL(value).href.split("?")[0]!);
    }
  }
  return (url: URL) => targets.has(url.origin + url.pathname);
}
