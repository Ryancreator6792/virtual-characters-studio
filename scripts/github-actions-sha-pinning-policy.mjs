import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const WORKFLOW_DIRECTORY = ".github/workflows";

export function findUnpinnedActions(source, file = "<memory>") {
  const failures = [];
  for (const [index, line] of source.split(/\r?\n/).entries()) {
    const match = line.match(/^\s*(?:-\s*)?uses:\s*([^\s#]+)\s*(?:#\s*(.*))?$/);
    if (!match) continue;
    if (match[1].startsWith("./") || match[1].startsWith("docker://")) continue;
    const reference = match[1].split("@")[1] ?? "";
    if (!/^[0-9a-f]{40}$/i.test(reference)) {
      failures.push({ file, line: index + 1, reference: match[1] });
    }
  }
  return failures;
}

export function listWorkflowFiles(root = process.cwd()) {
  return readdirSync(join(root, WORKFLOW_DIRECTORY), { withFileTypes: true })
    .filter(entry => entry.isFile() && /\.ya?ml$/i.test(entry.name))
    .map(entry => join(WORKFLOW_DIRECTORY, entry.name))
    .sort();
}

export function auditWorkflowActionPins(root = process.cwd()) {
  const failures = [];
  for (const relativePath of listWorkflowFiles(root)) {
    const source = readFileSync(join(root, relativePath), "utf8");
    failures.push(...findUnpinnedActions(source, relativePath));
  }
  return failures;
}

if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) {
  const workflowFiles = listWorkflowFiles();
  const failures = auditWorkflowActionPins();
  if (failures.length) {
    for (const failure of failures) {
      process.stderr.write(
        failure.file + ":" + failure.line + ": unpinned action " + failure.reference + "\n"
      );
    }
    process.exitCode = 1;
  } else {
    process.stdout.write(
      "Verified immutable external action references across " +
      workflowFiles.length + " workflow files.\n"
    );
  }
}
