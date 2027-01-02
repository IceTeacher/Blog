import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

interface Results {
  testResults: {
    name: string;
    assertionResults: { status: string; fullName: string; duration?: number; failureMessages: string[] }[];
  }[];
  numTotalTests: number;
  numPassedTests: number;
  numFailedTests: number;
  numPendingTests: number;
}

/** 使用真实测试文件分组，失败时保留用例名与首条断言。 */
export function vitestSummary(data: Results, group: string) {
  const lines = [
    `## ${group} · ${data.numPassedTests}/${data.numTotalTests} passed · ${data.numFailedTests} failed · ${data.numPendingTests} skipped`,
    "| Module | Passed | Failed | Skipped | Test ms |",
    "|---|---:|---:|---:|---:|",
  ];
  const details: string[] = [];
  for (const file of data.testResults) {
    const rows = file.assertionResults;
    const passed = rows.filter((r) => r.status === "passed").length;
    const failed = rows.filter((r) => r.status === "failed").length;
    lines.push(
      `| ${path.basename(file.name, ".test.ts")} | ${passed} | ${failed} | ${rows.length - passed - failed} | ${Math.round(rows.reduce((n, r) => n + (r.duration ?? 0), 0))} |`,
    );
    for (const r of rows)
      if (r.status !== "passed")
        details.push(
          ("- " + r.status + " · " + r.fullName + " · " + r.failureMessages.join(" "))
            .replaceAll(/[<>\r\n]/g, " ")
            .slice(0, 350),
        );
  }
  return [...lines, ...details, ""].join("\n");
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const label = process.argv[2] ?? "Vitest";
  const file = ".vitest/results.json";
  const body = fs.existsSync(file)
    ? vitestSummary(JSON.parse(fs.readFileSync(file, "utf8")), label)
    : "## " + label + " · No results (not run or interrupted)\n";
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY!, body);
  if (!fs.existsSync(file)) process.exitCode = 1;
}
