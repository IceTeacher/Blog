/** 重用尚在加载中的模块，网络错误后允许在下次交互重试。 */
function lazyControl(name: string, load: () => Promise<unknown>) {
  let pending: Promise<boolean> | undefined;
  return () => {
    if (customElements.get(name)) return Promise.resolve(true);
    return (pending ??= load().then(
      () => true,
      () => {
        pending = undefined;
        return false;
      },
    ));
  };
}
/** 首次操作色相滑块时注册组件。 */
export const ensureHuePicker = lazyControl("hue-picker", () => import("@islands/theme/hue/picker"));
/** 首次操作主题菜单时注册组件。 */
export const ensureThemeToggle = lazyControl("theme-toggle", () => import("@islands/theme/mode/toggle"));
/** 聚焦搜索框后再加载搜索组件。 */
export const ensureSiteSearch = lazyControl("site-search", () => import("@islands/search/ui/element"));
