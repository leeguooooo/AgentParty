// #137 供应链输入侧：release.yml 有一个 bun audit 步骤，且它不进 "full check" 的 needs（非阻断，
// 不能因为第三方新披露的 CVE 让历史 PR 突然变红）。Dependabot 已于 2026-10-31 停用（3968765c 删了
// .github/dependabot.yml），不再检查它。
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stripNestedZod, zodEntries } from "./dedupe-zod-lock";

const repoRoot = join(import.meta.dir, "..");
const releaseYml = readFileSync(join(repoRoot, ".github", "workflows", "release.yml"), "utf8");

describe("release.yml bun audit 步骤 (#137 供应链输入侧)", () => {
  test("release.yml 本身仍是合法 YAML（改动没有打断缩进/结构）", () => {
    expect(() => Bun.YAML.parse(releaseYml)).not.toThrow();
  });

  test("有 dependency-audit job 跑 bun audit", () => {
    expect(releaseYml).toContain("dependency-audit:");
    expect(releaseYml).toContain("bun audit");
  });

  test("dependency-audit 只在 PR 上跑（不在 main push / tag 上重复扫）", () => {
    expect(releaseYml).toMatch(/dependency-audit:[\s\S]*?if: github\.event_name == 'pull_request'/);
  });

  test("dependency-audit 非阻断：不进 required 门禁 \"full check\" 的 needs 列表", () => {
    const checkJobMatch = releaseYml.match(/\n  check:\n    name: full check\n    needs:\n([\s\S]*?)\n {4}if: always\(\)/);
    expect(checkJobMatch).not.toBeNull();
    const needsBlock = checkJobMatch?.[1] ?? "";
    expect(needsBlock).not.toContain("dependency-audit");
  });

  test('required 门禁 job 名字仍是 "full check"（改名会让分支保护的 required check 消失）', () => {
    expect(releaseYml).toContain("name: full check");
  });
});

// #1101 / #1112：zod 在 bun.lock 里必须只有一份，两份会让 cli 的 tsc 报 AnySchema 类型错误。
describe("bun.lock 里 zod 只有一份", () => {
  const lock = readFileSync(join(repoRoot, "bun.lock"), "utf8");
  const dupFixture = [
    '    "zod": ["zod@4.6.5", "", {}, "sha512-a"],',
    '    "@modelcontextprotocol/sdk/zod": ["zod@4.6.2", "", {}, "sha512-b"],',
    '    "zodiac": ["zodiac@1.0.0", "", {}, "sha512-c"],',
    "",
  ].join("\n");

  function assertSingleZod(text: string) {
    const entries = zodEntries(text);
    if (entries.length !== 1) {
      throw new Error(
        `bun.lock 里有 ${entries.length} 份 zod：${entries.map((e) => `${e.key}@${e.version}`).join(", ")}。` +
          "跑 `bun scripts/dedupe-zod-lock.ts && rm -rf node_modules && bun install` 去重。",
      );
    }
  }

  test("真实 bun.lock 只有一条 zod 条目", () => {
    assertSingleZod(lock);
  });

  test("变异自检：重复的 fixture 必须被判红，去重后变绿", () => {
    expect(() => assertSingleZod(dupFixture)).toThrow(/2 份 zod.*@modelcontextprotocol\/sdk\/zod@4\.6\.2/);
    const fixed = stripNestedZod(dupFixture);
    expect(() => assertSingleZod(fixed)).not.toThrow();
    expect(fixed).toContain('"zodiac"');
  });
});
