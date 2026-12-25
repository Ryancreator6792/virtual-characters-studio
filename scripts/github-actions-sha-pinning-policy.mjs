import { readFileSync } from "node:fs";
import { join } from "node:path";

export const CRITICAL_WORKFLOWS = [
  ".github/workflows/codeql.yml",
  ".github/workflows/github-actions-security-policy.yml",
  ".github/workflows/vcs-signed-tag-git-bundle-archive.yml",
];

export function findUnpinnedActions(source, file = "<memory>") {
  const failures = [];
  for (const [index, line] of source.split(/\r?\n/).entries()) {
    const match = line.match(/^\s*uses:\s*([^\s#]+)\s*(?:#\s*(.*))?$/);
    if (!match) continue;
    if (match[1].startsWith("./") || match[1].startsWith("docker://")) continue;
    const reference = match[1].split("@")[1] ?? "";
    if (!/^[0-9a-f]{40}$/i.test(reference)) {
      failures.push({ file, line: index + 1, reference: match[1] });
    }
  }
  return failures;
}

export function auditCriticalWorkflowPins(root = process.cwd()) {
  const failures = [];
  for (const relativePath of CRITICAL_WORKFLOWS) {
    const source = readFileSync(join(root, relativePath), "utf8");
    failures.push(...findUnpinnedActions(source, relativePath));
  }
  return failures;
}

if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) {
  const failures = auditCriticalWorkflowPins();
  if (failures.length) {
    for (const failure of failures) {
      process.stderr.write(failure.file + ":" + failure.line + ": unpinned action " + failure.reference + "\n");
    }
    process.exitCode = 1;
  } else {
    process.stdout.write("Verified immutable action references in " + CRITICAL_WORKFLOWS.length + " critical workflows.\n");
  }
}
