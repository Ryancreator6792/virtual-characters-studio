import fs from "node:fs";
import path from "node:path";

const workflowDirectory = path.resolve(".github/workflows");

export function auditWorkflowText(source, workflowPath = "<workflow>") {
  const errors = [];
  const lines = source.split(/\r?\n/);
  const permissionBlocks = [];

  if (/^\s*pull_request_target\s*:/m.test(source)) {
    errors.push(`${workflowPath}: pull_request_target is prohibited.`);
  }

  for (let index = 0; index < lines.length; index += 1) {
    if (!/^permissions:\s*$/.test(lines[index])) continue;

    const entries = [];
    let cursor = index + 1;
    while (cursor < lines.length && (/^\s*$/.test(lines[cursor]) || /^  [a-z-]+:\s*(?:read|write|none)\s*$/.test(lines[cursor]))) {
      if (/^  ([a-z-]+):\s*(read|write|none)\s*$/.test(lines[cursor])) {
        const match = lines[cursor].match(/^  ([a-z-]+):\s*(read|write|none)\s*$/);
        entries.push({ scope: match[1], access: match[2], line: cursor + 1 });
      } else if (!/^\s*$/.test(lines[cursor])) {
        errors.push(`${workflowPath}:${cursor + 1}: unsupported permissions syntax.`);
      }
      cursor += 1;
    }
    permissionBlocks.push({ line: index + 1, entries });
  }

  if (permissionBlocks.length === 0) {
    errors.push(`${workflowPath}: missing explicit top-level permissions block.`);
  }

  for (const block of permissionBlocks) {
    if (!block.entries.some((entry) => entry.scope === "contents" && entry.access === "read")) {
      errors.push(`${workflowPath}:${block.line}: top-level permissions must include contents: read.`);
    }
    for (const entry of block.entries) {
      if (entry.access === "write") {
        errors.push(`${workflowPath}:${entry.line}: write permission is prohibited by the baseline policy.`);
      }
    }
  }

  return errors;
}

export function auditWorkflowDirectory(directory = workflowDirectory) {
  const workflowFiles = fs.readdirSync(directory)
    .filter((file) => /\.ya?ml$/i.test(file))
    .sort();
  const errors = [];

  for (const file of workflowFiles) {
    const fullPath = path.join(directory, file);
    errors.push(...auditWorkflowText(fs.readFileSync(fullPath, "utf8"), `.github/workflows/${file}`));
  }

  return { workflowCount: workflowFiles.length, errors };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const result = auditWorkflowDirectory();
  console.log(JSON.stringify({
    workflowCount: result.workflowCount,
    passed: result.errors.length === 0,
    errors: result.errors
  }, null, 2));
  if (result.errors.length > 0) process.exitCode = 1;
}
