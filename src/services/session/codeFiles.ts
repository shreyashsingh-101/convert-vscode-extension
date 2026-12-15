import { stat } from "node:fs/promises";
import { isAbsolute, normalize } from "node:path";
import { fileURLToPath } from "node:url";

// Uploads re-read the file at push time. Never infer a path from a basename.
export async function resolveCodeFiles(candidates: unknown[]) {
  const paths = new Set<string>();
  let skipped = 0;
  for (const candidate of candidates) {
    try {
      if (typeof candidate !== "string" || /^file:\/\/[^/]/i.test(candidate)) {
        skipped++;
        continue;
      }
      const path = /^file:\/\//i.test(candidate) ? fileURLToPath(candidate) : candidate;
      if (!isAbsolute(path) || /^[\\/]{2}/.test(path) || !/\.(js|css)$/i.test(path)
          || !(await stat(path)).isFile()) {
        skipped++;
        continue;
      }
      paths.add(normalize(path));
    } catch {
      skipped++;
    }
  }
  return { paths: [...paths], skipped };
}
