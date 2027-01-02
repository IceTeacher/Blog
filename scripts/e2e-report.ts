import { stripVTControlCharacters } from "node:util";
import fs from "node:fs";
import path from "node:path";
import type { Reporter, Suite, FullConfig, FullResult } from "@playwright/test/reporter";
interface Event {
  kind: string;
  url: string;
  type: string;
  bytes: number;
  ms: number;
}
function escape(value: string) {
  return stripVTControlCharacters(value)
    .replaceAll(/[|<>\r\n]/g, " ")
    .slice(0, 260);
}
/** 按逻辑用例归类，保留首次失败证据和每次重试的下载量。 */
export function report(suite: Suite, result: FullResult) {
  const tests = suite.allTests();
  const counts = new Map<string, number>();
  const urls = new Map<string, number>();
  const details: string[] = [];
  const slow: { name: string; duration: number }[] = [];
  let mediaBytes = 0;
  const byType = new Map<string, number>();
  const byTest = new Map<string, number>();
  let total = 0,
    retry = 0,
    missing = 0;
  const lines = [
    `## Playwright · ${result.status} · ${tests.length} tests · ${(result.duration / 1000).toFixed(1)}s`,
    "| Project | Passed | Flaky | Failed | Skipped | Worker s |",
    "|---|---:|---:|---:|---:|---:|",
  ];
  for (const project of suite.suites) {
    const rows = project.allTests();
    if (!rows.length) continue;
    const by = (status: string) => rows.filter((t) => t.outcome() === status).length;
    const duration = rows.flatMap((t) => t.results).reduce((n, r) => n + r.duration, 0);
    lines.push(
      `| ${project.title} | ${by("expected")} | ${by("flaky")} | ${by("unexpected")} | ${by("skipped")} | ${(duration / 1000).toFixed(1)} |`,
    );
  }
  for (const test of tests) {
    const name = escape(test.parent.project()?.name + " · " + test.title);
    slow.push({ name, duration: test.results.reduce((n, r) => n + r.duration, 0) });
    if (test.outcome() !== "expected") {
      const msg =
        test.results.find((r) => r.error)?.error?.message ?? test.annotations.map((a) => a.description).join(" ");
      const file = path.relative(process.cwd(), test.location.file);
      const link = process.env.GITHUB_REPOSITORY
        ? `[${file}:${test.location.line}](https://github.com/${process.env.GITHUB_REPOSITORY}/blob/${process.env.GITHUB_SHA}/${file}#L${test.location.line})`
        : file;
      details.push(
        `- **${test.outcome()}** ${name} · retry ${Math.max(0, test.results.length - 1)} · ${link} · ${escape(msg)}`,
      );
    }
    for (const r of test.results) {
      const data = r.attachments.find((a) => a.name === "network")?.body;
      if (!data) {
        if (r.status !== "skipped" && !test.tags?.includes("@request-only")) missing++;
        continue;
      }
      const events: Event[] = JSON.parse(data.toString()).events;
      for (const e of events) {
        counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
        total += e.bytes;
        if (e.url.startsWith("resource.rainafter.cn/")) mediaBytes += e.bytes;
        byTest.set(name, (byTest.get(name) ?? 0) + e.bytes);
        byType.set(e.type, (byType.get(e.type) ?? 0) + e.bytes);
        if (r.retry) retry += e.bytes;
        if (e.bytes) urls.set(e.url, (urls.get(e.url) ?? 0) + e.bytes);
      }
    }
  }
  const hits = counts.get("hit") ?? 0;
  const cache = hits + (counts.get("miss") ?? 0) + (counts.get("validated") ?? 0) + (counts.get("expired") ?? 0);
  lines.push(
    ...details,
    "",
    "### Network · " + (process.env.E2E_LIVE === "1" ? "live" : "cached"),
    `Recorded response bodies: **${total} B** · resource.rainafter.cn ${mediaBytes} B · retries ${retry} B · cache ${hits}/${cache} · missing attempts ${missing}`,
    "",
    Array.from(counts, ([key, n]) => key + " " + n).join(" · "),
    "",
    Array.from(byType, ([key, n]) => key + " " + n + " B").join(" · "),
    "",
    "#### Largest responses by path",
    ...Array.from(urls)
      .toSorted((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([url, n]) => "- " + escape(url) + " · " + n + " B"),
    "",
    "#### Highest transfer by test",
    ...Array.from(byTest)
      .toSorted((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, n]) => "- " + name + " · " + n + " B"),
    "",
    "### Slowest tests",
    ...slow
      .toSorted((a, b) => b.duration - a.duration)
      .slice(0, 5)
      .map((r) => "- " + r.name + " · " + r.duration + " ms"),
  );
  return lines.join("\n") + "\n";
}
/** 终端保留 list，另存 Markdown 供本地和 Actions 共用。 */
export default class Summary implements Reporter {
  private dir = "test-results";
  private suite!: Suite;
  onBegin(_config: FullConfig, suite: Suite) {
    this.suite = suite;
    this.dir = _config.projects[0]?.outputDir ?? this.dir;
  }
  onEnd(result: FullResult) {
    if (!this.suite) return;
    const body = report(this.suite, result);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(path.join(this.dir, "summary.md"), body);
    console.log(body);
  }
}
