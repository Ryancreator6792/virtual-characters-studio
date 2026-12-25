import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SOURCE_ROOT = path.resolve(SCRIPT_DIRECTORY, "../src");

export const APPROVED_AGENT_TASK_WRITERS = Object.freeze({
  "agents/agent-task-engine.js": "Legacy task creation and claim/complete/fail compatibility path.",
  "agents/agent-task-idempotency-store.js": "Isolated contract-test helper only; it does not create lifecycle events or outbox records and must not be wired into runtime task creation.",
  "agents/agent-task-root-create-store.js": "Atomic root task + initial event + dispatch outbox creation.",
  "agents/agent-task-lease-store.js": "Fenced task lease, heartbeat, checkpoint, completion, failure, retry, and expired-lease transitions.",
  "agents/agent-task-atomic-fanout-store.js": "Fenced atomic parent-stage and child task/event/outbox fan-out.",
  "agents/agent-task-recovery-atomic-commit.js": "Atomic fenced recovery transition and recovery audit persistence.",
  "agents/owner-manual-resume-atomic-commit.js": "Owner-authorized manual resume transition with lifecycle event and dispatch outbox.",
  "agents/agent-task-outbox-dispatch-store.js": "Task dead-letter transition after bounded outbox delivery exhaustion."
});

const WRITE_PATTERN = /\b(INSERT(?:\s+OR\s+(?:ROLLBACK|ABORT|REPLACE|FAIL|IGNORE))?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+(?:ROLLBACK|ABORT|REPLACE|FAIL|IGNORE))?|DELETE\s+FROM)\s+["'\x60\[]?((?:main\.)?agent_tasks)\b/gi;
const DYNAMIC_WRITE_PATTERN = /\b(INSERT(?:\s+OR\s+\w+)?\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s*\$\{/gi;

function walkJavaScriptFiles(directory, root = directory) {
  const found = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...walkJavaScriptFiles(absolute, root));
    else if (/\.(?:[cm]?js|tsx?)$/.test(entry.name)) {
      found.push({ absolute, relative: path.relative(root, absolute).split(path.sep).join("/") });
    }
  }
  return found;
}

function stripComments(source) {
  let output = "";
  let state = "code";
  const templateQuote = String.fromCharCode(96);
  for (let i = 0; i < source.length; i += 1) {
    const current = source[i];
    const next = source[i + 1];
    if (state === "code") {
      if (current === "'" || current === '"' || current === templateQuote) {
        state = current;
        output += current;
      } else if (current === "/" && next === "/") {
        state = "line-comment"; output += "  "; i += 1;
      } else if (current === "/" && next === "*") {
        state = "block-comment"; output += "  "; i += 1;
      } else output += current;
    } else if (state === "line-comment") {
      if (current === "\n") { state = "code"; output += "\n"; }
      else output += " ";
    } else if (state === "block-comment") {
      if (current === "*" && next === "/") { state = "code"; output += "  "; i += 1; }
      else output += current === "\n" ? "\n" : " ";
    } else {
      output += current;
      if (current === "\\" && i + 1 < source.length) { output += source[i + 1]; i += 1; }
      else if (current === state) state = "code";
    }
  }
  return output;
}

function normalizeAdjacentStringLiterals(source) {
  return source.replace(/(["'\x60])\s*\+\s*\1/g, "");
}

export function scanAgentTaskSqlWriters({
  sourceRoot = DEFAULT_SOURCE_ROOT,
  approvedWriters = APPROVED_AGENT_TASK_WRITERS
} = {}) {
  if (!fs.existsSync(sourceRoot) || !fs.statSync(sourceRoot).isDirectory()) {
    throw new Error("A valid source root directory is required.");
  }
  const files = walkJavaScriptFiles(sourceRoot);
  const findings = [];
  const observedWriterPaths = new Set();
  const dynamicSql = [];

  for (const file of files) {
    const source = normalizeAdjacentStringLiterals(stripComments(fs.readFileSync(file.absolute, "utf8")));
    for (const match of source.matchAll(WRITE_PATTERN)) {
      findings.push({
        path: file.relative,
        line: source.slice(0, match.index).split("\n").length,
        operation: match[1].replace(/\s+/g, " ").trim().toUpperCase(),
        table: match[2].replace(/^main\./i, "")
      });
      observedWriterPaths.add(file.relative);
    }
    for (const match of source.matchAll(DYNAMIC_WRITE_PATTERN)) {
      dynamicSql.push({
        path: file.relative,
        line: source.slice(0, match.index).split("\n").length,
        operation: match[1].replace(/\s+/g, " ").trim().toUpperCase()
      });
    }
  }

  return {
    scannedFiles: files.length,
    findings: findings.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line),
    approvedWriterPaths: [...observedWriterPaths].filter(file => Object.hasOwn(approvedWriters, file)).sort(),
    unapprovedWriters: [...observedWriterPaths].filter(file => !Object.hasOwn(approvedWriters, file)).sort(),
    missingApprovedWriters: Object.keys(approvedWriters).filter(file => !observedWriterPaths.has(file)).sort(),
    dynamicSql
  };
}

function main() {
  const result = scanAgentTaskSqlWriters();
  console.log("Scanned " + result.scannedFiles + " JavaScript/TypeScript source files.");
  console.log("Found " + result.findings.length + " direct agent_tasks write statements across " + result.approvedWriterPaths.length + " approved writer files.");
  if (result.unapprovedWriters.length) {
    console.error("Unapproved agent_tasks SQL writers:");
    for (const file of result.unapprovedWriters) console.error("- " + file);
  }
  if (result.missingApprovedWriters.length) {
    console.error("Approved writer inventory entries with no detected write statement:");
    for (const file of result.missingApprovedWriters) console.error("- " + file);
  }
  if (result.dynamicSql.length) {
    console.error("Dynamic SQL write statements require explicit review:");
    for (const item of result.dynamicSql) console.error("- " + item.path + ":" + item.line + " (" + item.operation + ")");
  }
  if (result.unapprovedWriters.length || result.missingApprovedWriters.length || result.dynamicSql.length) {
    process.exitCode = 1;
    return;
  }
  console.log("Agent task SQL writer boundary is consistent with the reviewed allowlist.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
