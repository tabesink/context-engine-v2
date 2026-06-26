#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";

const projectRoot = process.cwd();
const sourceRoot = path.join(projectRoot, "src");

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".css"]);
const EXCLUDED_DIRECTORIES = new Set(["node_modules", ".next", "dist", "coverage"]);

const HEX_ALLOWLIST = new Set([
  "src/app/globals.css",
  "src/lib/constants.ts",
  "src/utils/graphColor.ts",
]);

const RAW_DIALOG_ALLOWLIST = new Set([
  "src/components/ui/dialog.tsx",
  "src/components/ui/alert-dialog.tsx",
]);

const PANEL_SHELL_ALLOWLIST = [
  /^src\/components\/ui\//,
];

const SEMANTIC_COLOR_BASES = new Set(["neutral", "blue", "green", "emerald", "orange", "amber", "red"]);

const LARGE_RADIUS_ALLOWLIST = new Set([
  "src/components/ui/switch.tsx",
  "src/components/ui/scroll-area.tsx",
]);

const findings = {
  hex: [],
  nonTokenTailwind: [],
  largeRadius: [],
  rawDialog: [],
  oneOffShell: [],
};

function toPosixPath(filePath) {
  return filePath.split(path.sep).join("/");
}

function walkFiles(dirPath, result = []) {
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (EXCLUDED_DIRECTORIES.has(entry.name)) continue;
    const absolutePath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkFiles(absolutePath, result);
      continue;
    }
    if (!SOURCE_EXTENSIONS.has(path.extname(entry.name))) continue;
    result.push(absolutePath);
  }
  return result;
}

function lineFindings(filePath, content, pattern, collector, mapper = (line) => line.trim()) {
  const lines = content.split("\n");
  lines.forEach((line, index) => {
    if (!pattern.test(line)) return;
    collector.push({
      filePath,
      lineNumber: index + 1,
      line: mapper(line),
    });
  });
}

function checkHexColors(relativePath, content) {
  if (HEX_ALLOWLIST.has(relativePath)) return;
  lineFindings(relativePath, content, /#[0-9A-Fa-f]{3,8}\b/, findings.hex);
}

function checkNonTokenTailwind(relativePath, content) {
  if (!relativePath.endsWith(".tsx") && !relativePath.endsWith(".ts")) return;
  const utilityPattern = /\b(?:bg|text|border|ring|fill|stroke)-([a-z]+)-\d{2,3}\b/g;
  const lines = content.split("\n");
  lines.forEach((line, index) => {
    const matches = [...line.matchAll(utilityPattern)];
    if (matches.length === 0) return;
    const disallowed = matches
      .map((match) => match[1])
      .filter((baseColor) => !SEMANTIC_COLOR_BASES.has(baseColor));
    if (disallowed.length === 0) return;
    findings.nonTokenTailwind.push({
      filePath: relativePath,
      lineNumber: index + 1,
      line: line.trim(),
      disallowed: [...new Set(disallowed)].join(", "),
    });
  });
}

function checkLargeRadius(relativePath, content) {
  if (!relativePath.endsWith(".tsx") && !relativePath.endsWith(".ts")) return;
  if (LARGE_RADIUS_ALLOWLIST.has(relativePath)) return;
  const lines = content.split("\n");
  lines.forEach((line, index) => {
    if (!/\brounded-(full|xl|2xl|3xl)\b/.test(line)) return;
    const tinySemanticDot = /\b(?:size-1(?:\.5)?|size-2|h-1(?:\.5)?\s+w-1(?:\.5)?)\b/.test(line);
    if (tinySemanticDot) return;
    findings.largeRadius.push({
      filePath: relativePath,
      lineNumber: index + 1,
      line: line.trim(),
    });
  });
}

function checkRawDialogImplementations(relativePath, content) {
  if (!relativePath.endsWith(".tsx") && !relativePath.endsWith(".ts")) return;
  if (RAW_DIALOG_ALLOWLIST.has(relativePath)) return;
  lineFindings(relativePath, content, /@radix-ui\/react-dialog|DialogPrimitive/, findings.rawDialog);
}

function checkOneOffPanelShell(relativePath, content) {
  if (!relativePath.endsWith(".tsx") && !relativePath.endsWith(".ts")) return;
  if (PANEL_SHELL_ALLOWLIST.some((pattern) => pattern.test(relativePath))) return;
  lineFindings(
    relativePath,
    content,
    /rounded-lg[^"\n]*border[^"\n]*border-neutral-200[^"\n]*bg-(?:white|neutral-50)/,
    findings.oneOffShell,
  );
}

function printBucket(title, records, options = {}) {
  const { warningOnly = false, extra = null } = options;
  const marker = warningOnly ? "WARN" : "FAIL";
  console.log(`\n[${marker}] ${title}: ${records.length}`);
  records.slice(0, 20).forEach((record) => {
    const detail = record.disallowed ? ` (disallowed: ${record.disallowed})` : "";
    console.log(`  - ${record.filePath}:${record.lineNumber}${detail}`);
    console.log(`    ${record.line}`);
  });
  if (records.length > 20) {
    console.log(`  ... ${records.length - 20} more`);
  }
  if (extra) {
    console.log(`  ${extra}`);
  }
}

if (!fs.existsSync(sourceRoot)) {
  console.error(`Expected source directory at ${sourceRoot}`);
  process.exit(1);
}

const sourceFiles = walkFiles(sourceRoot);
for (const absolutePath of sourceFiles) {
  const relativePath = toPosixPath(path.relative(projectRoot, absolutePath));
  const content = fs.readFileSync(absolutePath, "utf8");
  checkHexColors(relativePath, content);
  checkNonTokenTailwind(relativePath, content);
  checkLargeRadius(relativePath, content);
  checkRawDialogImplementations(relativePath, content);
  checkOneOffPanelShell(relativePath, content);
}

const failingChecks = [
  ["Hardcoded hex colors outside token/graph allowlist", findings.hex],
  ["Non-token Tailwind color utilities outside semantic palette", findings.nonTokenTailwind],
  ["Raw Radix dialog implementations outside local UI primitives", findings.rawDialog],
];

const warningChecks = [
  ["Rounded-full / large-radius drift (manual review required)", findings.largeRadius],
  [
    "One-off panel shell candidates (prefer shared layout wrappers when practical)",
    findings.oneOffShell,
  ],
];

console.log("UI drift guardrail report (Phase 07)");
console.log(`Scanned ${sourceFiles.length} source files under client/src.`);

for (const [title, records] of failingChecks) {
  printBucket(title, records);
}

for (const [title, records] of warningChecks) {
  printBucket(title, records, {
    warningOnly: true,
    extra:
      "These are advisory checks because semantic dots and view-local wrappers can be intentional.",
  });
}

const hasFailures = failingChecks.some(([, records]) => records.length > 0);
if (hasFailures) {
  console.error("\nGuardrail failures found. Fix failures or move intentional usage into an allowlist.");
  process.exit(1);
}

console.log("\nNo blocking guardrail failures found.");
console.log("Warnings are advisory and should be reviewed for intentional drift.");
