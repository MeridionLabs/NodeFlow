import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const rootDir = process.cwd();
const markdownFiles = [];

function findMarkdownFiles(directory) {
  const entries = fs.readdirSync(directory, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.name === ".git" || entry.name === "node_modules") {
      continue;
    }

    const fullPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      findMarkdownFiles(fullPath);
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      markdownFiles.push(fullPath);
    }
  }
}

function checkLinks(file) {
  const content = fs.readFileSync(file, "utf8");
  const linkPattern = /(?<!!)\[[^\]]*\]\(([^)]+)\)/g;
  let match;
  let hasErrors = false;

  while ((match = linkPattern.exec(content)) !== null) {
    const target = match[1].trim().split(/\s+/)[0];

    if (
      !target ||
      target.startsWith("#") ||
      /^[a-z][a-z\d+.-]*:/i.test(target) ||
      target.startsWith("//")
    ) {
      continue;
    }

    const cleanTarget = decodeURIComponent(target.split("#")[0].split("?")[0]);

    if (!cleanTarget) continue;

    const resolvedPath = path.resolve(path.dirname(file), cleanTarget);

    if (!fs.existsSync(resolvedPath)) {
      console.error(`Broken link in ${path.relative(rootDir, file)}: ${target}`);
      hasErrors = true;
    }
  }

  return hasErrors;
}

findMarkdownFiles(rootDir);

let hasErrors = false;

for (const file of markdownFiles) {
  if (checkLinks(file)) {
    hasErrors = true;
  }
}

if (hasErrors) {
  console.error("\nMarkdown link check failed.");
  process.exitCode = 1;
} else {
  console.log(`Checked ${markdownFiles.length} Markdown files. No broken links found.`);
}
