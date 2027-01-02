/** 每页展示的文章数，供分页和测试同源使用。 */
export const PAGE_SIZE = 8;

/** 文章详情页是否显示目录及其最大标题层级。 */
export const tocConfig = {
  enable: true,
  depth: 3,
} as const satisfies { enable: boolean; depth: 1 | 2 | 3 };
