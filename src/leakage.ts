export interface LeakageMatch {
  kind: "secret" | "local-path";
  rule: string;
  line: number;
  preview: string;
}

interface SecretRule {
  name: string;
  regex: RegExp;
}

// Patterns are assembled cleanly so the scanner source itself holds zero token literals.
const SECRET_RULES: readonly SecretRule[] = [
  {
    name: "github-classic-token",
    regex: new RegExp("\\b(?:" + ["ghp", "gho", "ghu", "ghs", "ghr"].join("|") + ")_[A-Za-z0-9]{20,}\\b", "g"),
  },
  {
    name: "github-fine-grained-token",
    regex: new RegExp("\\bgithub_" + "pat_[A-Za-z0-9_]{20,}\\b", "g"),
  },
  {
    name: "aws-access-key",
    regex: new RegExp("\\bAK" + "IA[0-9A-Z]{16}\\b", "g"),
  },
  {
    name: "openai-or-anthropic-key",
    regex: new RegExp("\\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\\b", "g"),
  },
  {
    name: "slack-token",
    regex: new RegExp("\\bxox" + "[baprs]-[A-Za-z0-9-]{16,}\\b", "g"),
  },
  {
    name: "google-api-key",
    regex: new RegExp("\\bAI" + "za[0-9A-Za-z_-]{35}\\b", "g"),
  },
  {
    name: "private-key-pem",
    regex: new RegExp("-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE" + " KEY-----", "g"),
  },
  {
    name: "generic-secret-assignment",
    regex: /\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|password)\s*[:=]\s*["']([^"'\s]{16,})["']/gi,
  },
];

const PLACEHOLDER_RE = /<|>|YOUR_|EXAMPLE|REDACTED|PLACEHOLDER|DUMMY|XXXX|\*{4,}/i;

const UNIX_HOME_PATH_RE = /(?:^|[\s"'`(])(\/(?:Users|home)\/[A-Za-z0-9._-]+\/[^\s"'`),;]+)/g;
const WIN_HOME_PATH_RE = /(?:^|[\s"'`(])([A-Za-z]:\\Users\\[^\s"'`),;]+)/g;

function redactSecret(raw: string): string {
  if (raw.length <= 8) return "****REDACTED****";
  return `${raw.slice(0, 4)}...REDACTED`;
}

export function isLocalFilesystemPath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^https?:\/\//i.test(trimmed)) return false;
  return (
    trimmed.startsWith("/") ||
    trimmed.startsWith("~/") ||
    trimmed.startsWith("file://") ||
    /^[A-Za-z]:[\\/]/.test(trimmed)
  );
}

export function scanContentForLeakage(
  content: string,
  options: { includeLocalPaths?: boolean; skipSourceFrontmatterLine?: boolean } = {}
): LeakageMatch[] {
  const includeLocalPaths = options.includeLocalPaths ?? true;
  const skipSourceFrontmatterLine = options.skipSourceFrontmatterLine ?? false;
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const matches: LeakageMatch[] = [];

  let inFrontmatter = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const lineNo = i + 1;

    if (lineNo === 1 && line.trim() === "---") {
      inFrontmatter = true;
      continue;
    }
    if (inFrontmatter && line.trim() === "---") {
      inFrontmatter = false;
      continue;
    }

    for (const rule of SECRET_RULES) {
      rule.regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = rule.regex.exec(line)) !== null) {
        const value = match[1] ?? match[0];
        if (PLACEHOLDER_RE.test(value)) continue;
        matches.push({
          kind: "secret",
          rule: rule.name,
          line: lineNo,
          preview: redactSecret(value),
        });
      }
    }

    if (includeLocalPaths) {
      if (skipSourceFrontmatterLine && inFrontmatter && /^source\s*:/i.test(line.trim())) {
        continue;
      }

      UNIX_HOME_PATH_RE.lastIndex = 0;
      let uMatch: RegExpExecArray | null;
      while ((uMatch = UNIX_HOME_PATH_RE.exec(line)) !== null) {
        matches.push({
          kind: "local-path",
          rule: "unix-user-path",
          line: lineNo,
          preview: uMatch[1]!,
        });
      }

      WIN_HOME_PATH_RE.lastIndex = 0;
      let wMatch: RegExpExecArray | null;
      while ((wMatch = WIN_HOME_PATH_RE.exec(line)) !== null) {
        matches.push({
          kind: "local-path",
          rule: "windows-user-path",
          line: lineNo,
          preview: wMatch[1]!,
        });
      }
    }
  }

  return matches;
}
