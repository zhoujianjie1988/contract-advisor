import fs from "node:fs";
import path from "node:path";
import { AdvisorError } from "../errors.js";
import {
  commitRegistrySnapshot,
  isGitRepo,
  resolveKitDir,
  resolveRegistryDir,
} from "../registry.js";

export interface InitOptions {
  dir?: string;
  kitDir?: string;
}

export interface InitResult {
  dir: string;
  created: string[];
  skipped: string[];
  gitInitialized: boolean;
  commit: string | null;
}

function collectKitFiles(rootDir: string, currentDir: string, out: string[]): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectKitFiles(rootDir, full, out);
    } else if (entry.isFile()) {
      out.push(path.relative(rootDir, full));
    }
  }
}

export function runInit(options: InitOptions = {}): InitResult {
  const targetDir = resolveRegistryDir(options.dir);
  const kitDir = options.kitDir ? path.resolve(options.kitDir) : resolveKitDir();

  if (!fs.existsSync(kitDir)) {
    throw new AdvisorError({
      code: "KIT_NOT_FOUND",
      message: `Bundled seed kit directory not found: ${kitDir}`,
      recovery: "user",
      fix: "Reinstall contract-advisor or verify that the kit/ directory exists alongside dist/.",
    });
  }

  fs.mkdirSync(targetDir, { recursive: true });
  for (const sub of ["contracts", "glue", "_inbox", "_archived"]) {
    fs.mkdirSync(path.join(targetDir, sub), { recursive: true });
  }

  const kitFiles: string[] = [];
  collectKitFiles(kitDir, kitDir, kitFiles);
  kitFiles.sort();

  const created: string[] = [];
  const skipped: string[] = [];

  for (const rel of kitFiles) {
    const src = path.join(kitDir, rel);
    const dest = path.join(targetDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (fs.existsSync(dest)) {
      skipped.push(rel.replace(/\\/g, "/"));
    } else {
      fs.copyFileSync(src, dest);
      created.push(rel.replace(/\\/g, "/"));
    }
  }

  const gitignorePath = path.join(targetDir, ".gitignore");
  if (!fs.existsSync(gitignorePath)) {
    fs.writeFileSync(gitignorePath, ".DS_Store\n*.tmp\n", "utf8");
    created.push(".gitignore");
  }

  const wasGit = isGitRepo(targetDir);
  const commit = commitRegistrySnapshot(
    targetDir,
    wasGit
      ? "chore: sync missing seed kit files via contract-advisor init"
      : "chore: initialize contracts registry via contract-advisor init"
  );

  return {
    dir: targetDir,
    created,
    skipped,
    gitInitialized: !wasGit,
    commit,
  };
}
