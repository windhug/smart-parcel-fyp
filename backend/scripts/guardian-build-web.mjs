import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ui = fileURLToPath(new URL("../../frontend/", import.meta.url));
const child = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "build"], { cwd: ui, stdio: "inherit" });
child.once("error", error => {
  console.error(error.message);
  process.exitCode = 1;
});
child.once("exit", code => { process.exitCode = code ?? 1; });
