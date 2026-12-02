import { spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const layer = process.argv[2] ?? "all";
const root = join(process.cwd(), "src", "tests");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return path.endsWith(".test.ts") ? [path] : [];
  });
}

const files = walk(root).filter((file) => {
  if (layer === "all") return true;
  const normalized = file.replaceAll("\\", "/");
  return normalized.includes(`/tests/${layer}/`);
});

if (files.length === 0) {
  console.error(`No ${layer} tests found`);
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  ["--import", "tsx", "--test", "--test-reporter", "spec", ...files],
  { stdio: "inherit" },
);

process.exit(result.status ?? 1);
