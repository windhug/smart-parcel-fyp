import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cliPath = path.resolve(__dirname, "../node_modules/prisma/build/cli.js");

if (!fs.existsSync(cliPath)) {
  console.log("[patch-prisma-cli] Prisma CLI not found at:", cliPath);
  process.exit(0);
}

let content = fs.readFileSync(cliPath, "utf8");
const target = 'let c=a.split("://")[0].toLowerCase();';
const replacement = 'let c=(a.includes("://")?a.split("://")[0]:a.split(":")[0]).toLowerCase();';

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync(cliPath, content, "utf8");
  console.log("[patch-prisma-cli] Successfully patched Prisma 7 Studio CLI for SQLite file: protocol.");
} else if (content.includes(replacement)) {
  console.log("[patch-prisma-cli] Prisma 7 Studio CLI is already patched for SQLite file: protocol.");
} else {
  console.log("[patch-prisma-cli] Note: Target string not found in Prisma CLI (may be fixed in newer Prisma version).");
}
