import fs from "node:fs";
import path from "node:path";

export function toPosix(p: string): string {
  return p.split(path.sep).join("/");
}

/** Escape a regular expression. */
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function globToRegex(pattern: string): RegExp {
  const p = toPosix(pattern).replace(/^\.\//, "");
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "*") {
      if (p[i + 1] === "*") {
        i++;
        if (p[i + 1] === "/") {
          i++;
          re += "(?:.*/)?";
        } else {
          re += ".*";
        }
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else {
      re += escapeRe(c);
    }
  }
  return new RegExp("^" + re + "$");
}

export function matchGlob(pattern: string, relPath: string): boolean {
  return globToRegex(pattern).test(toPosix(relPath));
}

export interface WalkOptions {
  maxEntries?: number;
  skip?: string[];
}

/** Relative POSIX paths of every file under `base`, depth-first, skipping blocked folders. */
export function walkFiles(base: string, options: WalkOptions = {}): string[] {
  const max = options.maxEntries ?? 20_000;
  const skip = new Set(options.skip ?? [".git"]);
  const out: string[] = [];
  const stack: Array<{ abs: string; rel: string }> = [{ abs: base, rel: "" }];
  while (stack.length && out.length < max) {
    const { abs, rel } = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (out.length >= max) break;
      if (entry.name.startsWith(".") && entry.name !== "." && skip.has(entry.name)) continue;
      if (skip.has(entry.name)) continue;
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      const childAbs = path.join(abs, entry.name);
      if (entry.isDirectory()) {
        stack.push({ abs: childAbs, rel: childRel });
      } else if (entry.isFile()) {
        out.push(childRel);
      }
    }
  }
  return out.sort();
}

export function isBinaryFile(file: string): boolean {
  try {
    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(8192);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
    return false;
  } catch {
    return true;
  }
}

export function readLines(
  file: string,
  offset = 1,
  limit = 2000,
): { text: string; lines: number; total: number; truncated: boolean } {
  const content = fs.readFileSync(file, "utf8");
  const all = content.split(/\r?\n/);
  const total = all.length;
  const start = Math.max(0, offset - 1);
  const slice = all.slice(start, start + limit);
  return {
    text: slice.map((line, i) => `${start + i + 1}: ${line}`).join("\n"),
    lines: slice.length,
    total,
    truncated: start + slice.length < total,
  };
}
