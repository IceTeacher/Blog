import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  IMMUTABLE_HEADER_SOURCES,
  NON_IMMUTABLE_HEADER_SOURCES,
  type EdgeoneEndpointProbe,
  type EdgeoneHeaderRule,
  assertEdgeoneHeaders,
  assertEdgeoneRoutes,
  diagnoseEdgeoneDeployFailure,
  edgeoneChildEnv,
  findLeakedEnv,
} from "../../scripts/edgeone.ts";

interface EdgeoneConfigFile {
  $schema?: string;
  installCommand?: string;
  buildCommand?: string;
  outputDirectory?: string;
  headers?: EdgeoneHeaderRule[];
  [key: string]: unknown;
}

const repoEdgeoneConfig = JSON.parse(
  readFileSync(new URL("../../edgeone.json", import.meta.url), "utf8"),
) as EdgeoneConfigFile;

const sampleGeneratedRoutes = {
  version: 3,
  routes: [{ handle: "filesystem" }, { src: "/.*", dest: "/404.html", "server-name": "file", status: 404 }],
  conf: {
    headers: repoEdgeoneConfig.headers ?? [],
    redirects: [],
    caches: [],
  },
};

describe("EdgeOne 打包环境隔离与路由缓存头契约", () => {
  test("子进程仅保留工具链所需变量，剥离部署令牌等敏感凭据", () => {
    const env = edgeoneChildEnv({
      PATH: "/usr/bin",
      HOME: "/home/runner",
      TMPDIR: "/tmp/ci",
      EDGEONE_API_TOKEN: "eo-secret-token-value",
      GITHUB_TOKEN: "ghs_secret_token_value",
      PUBLIC_TWIKOO_VERSION: "2.0.20",
    });

    expect(env).toEqual({
      PATH: "/usr/bin",
      HOME: "/home/runner",
      TMPDIR: "/tmp/ci",
      CI: "true",
    });
    expect(edgeoneChildEnv({})).toEqual({ PATH: "", HOME: "", CI: "true" });
  });

  test("环境泄漏扫描仅报告变量名而不回显敏感值，并忽略短值与白名单值", () => {
    const parent = {
      PATH: "/usr/bin:/bin",
      EDGEONE_API_TOKEN: "eo-secret-1234567890",
      SHORT_FLAG: "true",
      EMPTY: "",
    };
    const allowed = edgeoneChildEnv(parent);

    expect(
      findLeakedEnv(`const env = {"PATH":"/usr/bin:/bin","TOKEN":"eo-secret-1234567890"};`, parent, allowed),
    ).toEqual(["EDGEONE_API_TOKEN"]);
    expect(findLeakedEnv(`const env = {"PATH":"/usr/bin:/bin","CI":"true"};`, parent, allowed)).toEqual([]);
  });

  test("仓库 edgeone.json 严格遵守 Schema 且区分指纹 immutable 与易变静态资源缓存", () => {
    expect(repoEdgeoneConfig.installCommand).toBe("true");
    expect(repoEdgeoneConfig.buildCommand).toBe("true");
    expect(repoEdgeoneConfig.outputDirectory).toBe("dist");
    expect("devCommand" in repoEdgeoneConfig).toBe(false);
    expect(() => assertEdgeoneHeaders(repoEdgeoneConfig.headers)).not.toThrow();
  });

  test("assertEdgeoneHeaders 拦截缺失 immutable 的指纹资源以及误配 immutable 的易变资源", () => {
    expect(() => assertEdgeoneHeaders([])).toThrow(/headers/);

    const missingImmutable = (repoEdgeoneConfig.headers ?? []).map((rule) =>
      rule.source === IMMUTABLE_HEADER_SOURCES[0]
        ? { ...rule, headers: [{ key: "Cache-Control", value: "public, max-age=3600" }] }
        : rule,
    );
    expect(() => assertEdgeoneHeaders(missingImmutable)).toThrow(/immutable/);

    const wrongImmutableOnMutable = (repoEdgeoneConfig.headers ?? []).map((rule) =>
      rule.source === NON_IMMUTABLE_HEADER_SOURCES[0]
        ? { ...rule, headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] }
        : rule,
    );
    expect(() => assertEdgeoneHeaders(wrongImmutableOnMutable)).toThrow(/禁止配置 immutable/);
  });

  test("assertEdgeoneRoutes 校验 filesystem、404.html 状态码路由与内嵌缓存头", () => {
    expect(() => assertEdgeoneRoutes(sampleGeneratedRoutes)).not.toThrow();
    expect(() => assertEdgeoneRoutes(null)).toThrow(/routes\.json/);

    expect(() =>
      assertEdgeoneRoutes({
        ...sampleGeneratedRoutes,
        routes: [{ src: "/.*", dest: "/404.html", "server-name": "file", status: 404 }],
      }),
    ).toThrow(/filesystem/);

    expect(() =>
      assertEdgeoneRoutes({
        ...sampleGeneratedRoutes,
        routes: [{ handle: "filesystem" }, { src: "/.*", dest: "/404.html", "server-name": "file", status: 200 }],
      }),
    ).toThrow(/404/);
  });

  test("diagnoseEdgeoneDeployFailure 应区分中国站 522 回源超时与双端正常时的令牌失效", () => {
    const timeoutProbes: EdgeoneEndpointProbe[] = [
      {
        region: "china",
        url: "https://pages-api.cloud.tencent.com/v1",
        status: 522,
        elapsedMs: 6120,
        logUuid: "17535031055191082336",
      },
      {
        region: "global",
        url: "https://pages-api.edgeone.ai/v1",
        status: 200,
        elapsedMs: 180,
      },
    ];
    const timeoutReport = diagnoseEdgeoneDeployFailure(
      timeoutProbes,
      "check and set region failed: AxiosError: Request failed with status code 522\nInvalid EDGEONE_PAGES_API_TOKEN",
    ).join("\n");
    expect(timeoutReport).toContain("HTTP 522");
    expect(timeoutReport).toContain("eo-log-uuid=17535031055191082336");
    expect(timeoutReport).toContain("连带误导报错");
    expect(timeoutReport).toContain("EDGEONE_HTTPS_PROXY");

    const okProbes: EdgeoneEndpointProbe[] = [
      { region: "china", url: "https://pages-api.cloud.tencent.com/v1", status: 200, elapsedMs: 190 },
      { region: "global", url: "https://pages-api.edgeone.ai/v1", status: 200, elapsedMs: 240 },
    ];
    const tokenReport = diagnoseEdgeoneDeployFailure(
      okProbes,
      "Deployment failed: Invalid EDGEONE_PAGES_API_TOKEN",
    ).join("\n");
    expect(tokenReport).toContain("均连通正常");
    expect(tokenReport).toContain("EDGEONE_API_TOKEN");

    const networkErrorProbes: EdgeoneEndpointProbe[] = [
      {
        region: "china",
        url: "https://pages-api.cloud.tencent.com/v1",
        status: null,
        elapsedMs: 10000,
        error: "TimeoutError",
      },
      { region: "global", url: "https://pages-api.edgeone.ai/v1", status: 200, elapsedMs: 210 },
    ];
    expect(diagnoseEdgeoneDeployFailure(networkErrorProbes, "").join("\n")).toContain(
      "无法正常连通 EdgeOne 中国站 API",
    );
  });
});
