import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ui = fileURLToPath(new URL("../../Smart Parcel Management System UI/", import.meta.url));
const { FIGMA_PUBLIC_URL, ...env } = process.env;
const child = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "build"], { cwd: ui, env, stdio: "inherit" });
child.once("error", error => {
  console.error(error.message);
  process.exitCode = 1;
});
child.once("exit", code => { process.exitCode = code ?? 1; });
