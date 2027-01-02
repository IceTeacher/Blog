import { it, expect } from "vitest";
import { report } from "../../scripts/e2e-report";
import { vitestSummary } from "../../scripts/vitest-summary";

const run = (retry: number) => ({
  retry,
  status: retry ? "passed" : "failed",
  error: retry ? undefined : { message: "首帧失败" },
  duration: 130,
  attachments: [
    {
      name: "network",
      body: Buffer.from(JSON.stringify({ events: [{ type: "media", url: "cdn.invalid/a", bytes: 10, kind: "miss" }] })),
    },
  ],
});
it("重试成功保留首次错误、重试流量、缺失附件和跳过原因", () => {
  const project = { name: "mobile" };
  const test = {
    title: "播放",
    outcome: () => "flaky",
    parent: { project: () => project },
    location: { file: "sample.ts", line: 1 },
    results: [run(0), run(1)],
  };
  const allTests = () => [
    test,
    { ...test, outcome: () => "skipped", annotations: [{ description: "无视频" }], results: [] },
    { ...test, outcome: () => "unexpected", results: [{ ...run(0), attachments: [] }] },
  ];
  const output = report(
    { allTests, suites: [{ title: "mobile", allTests }] } as unknown as Parameters<typeof report>[0],
    { status: "failed", duration: 1000 } as Parameters<typeof report>[1],
  );
  for (const value of ["| mobile | 0 | 1 | 1 | 1 |", "首帧失败", "无视频", "retries 10 B", "missing attempts 1"])
    expect(output).toContain(value);
});
it("组件失败时列出所属模块、用例和错误", () => {
  const md = vitestSummary(
    {
      numTotalTests: 1,
      numPassedTests: 0,
      numFailedTests: 1,
      numPendingTests: 0,
      testResults: [
        {
          name: "media.test.ts",
          assertionResults: [{ status: "failed", fullName: "图片解码", failureMessages: ["解码错误"] }],
        },
      ],
    },
    "Browser",
  );
  expect(md).toContain("| media | 0 | 1 | 0 |");
  expect(md).toContain("图片解码 · 解码错误");
});
