import { resolveActiveHeadingRange } from "@utils/content/toc";
import { describe, expect, it } from "vitest";

describe("resolveActiveHeadingRange 目录激活区间解析", () => {
  it("含常驻外层 H1 与嵌套 H2 时，仅返回最底部连续激活段，不把祖先拉入区间", () => {
    // 模拟：0=H1(恒相交), 1..2=已滚出H2, 3=父H2(仍相交), 4..5=已滚出H3, 6..7=当前视口H3, 8=未进入H2
    const active = [true, false, false, true, false, false, true, true, false];
    expect(resolveActiveHeadingRange(active)).toEqual({ min: 6, max: 7 });
  });

  it("仅阅读长 H2 下最后一个 H3 时，跳过已滚出兄弟节，不覆盖中间非激活项", () => {
    // 0=H2(仍相交), 1=H3-1(已滚出), 2=H3-2(已滚出), 3=H3-3(视口内)
    expect(resolveActiveHeadingRange([true, false, false, true])).toEqual({ min: 3, max: 3 });
  });

  it("位于文章顶部连续可见时，正确保留从 0 开始的连续区间", () => {
    expect(resolveActiveHeadingRange([true, true, false, false])).toEqual({ min: 0, max: 1 });
  });

  it("仅首节导语相交时，返回单元素区间 [0, 0]", () => {
    expect(resolveActiveHeadingRange([true, false, false])).toEqual({ min: 0, max: 0 });
  });

  it("空数组或全部未相交时返回 null 交由底端兜底处理", () => {
    expect(resolveActiveHeadingRange([])).toBeNull();
    expect(resolveActiveHeadingRange([false, false, false])).toBeNull();
  });
});
