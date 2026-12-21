/**
 * 日期格式化公共工具函数
 *
 * Why: 日期格式化在文章卡片、元数据、归档时间轴、JSON-LD、许可证等 5+ 处复用，
 * 遵循 Rule of Three 统一沉淀至本模块，避免各组件自行拼接时区不一致的字符串。
 */

/**
 * 将 Date 格式化为 YYYY-MM-DD（UTC/本地日期安全拼接）
 */
export function formatDateToYYYYMMDD(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * 将 Date 格式化为 MM-DD（用于归档时间轴左侧）
 */
export function formatDateToMMDD(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}-${day}`;
}

/**
 * 将 Date 格式化为 ISO 8601 字符串（用于 Schema.org JSON-LD 与 OpenGraph）
 */
export function formatDateToISO(date: Date): string {
  return date.toISOString();
}
