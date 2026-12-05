import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";

const backend = fileURLToPath(new URL("../", import.meta.url));
const envFile = process.env.DOTENV_CONFIG_PATH || join(backend, ".env");
const disk = existsSync(envFile) ? parse(readFileSync(envFile)) : {};
const url = process.env.DATABASE_URL ?? disk.DATABASE_URL ?? "file:./dev.db";
if (!/^file:(?!\/\/(?!\/))/.test(url) || /[?#]/.test(url)) {
  throw new Error("The launcher supports a local SQLite file without URL options.");
}
const db = url.startsWith("file:///") ? fileURLToPath(url) : resolve(backend, url.slice(5));
if (!/^[A-Za-z]:[\\/]/.test(db) || dirname(db) === db || !/^.{1,250}$/.test(db)) {
  throw new Error("The SQLite file must be on a local Windows drive.");
}
console.log(normalize(db));
