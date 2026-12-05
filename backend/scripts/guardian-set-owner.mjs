import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const dbScript = fileURLToPath(new URL("./guardian-db-path.mjs", import.meta.url));
const dbPath = execFileSync(process.execPath, [dbScript], { encoding: "utf8" }).trim();
if (!existsSync(dbPath)) throw new Error("Open Live Box and create the owner’s Resident account first.");
const prompt = createInterface({ input: process.stdin, output: process.stdout });
let email;
try { email = (await prompt.question("Existing Resident email for box-owner controls: ")).trim().toLowerCase(); }
finally { prompt.close(); }
const db = new DatabaseSync(dbPath, { readOnly: true });
let owner;
try { owner = db.prepare('SELECT id FROM "Resident" WHERE email = ?').get(email); }
finally { db.close(); }
if (!owner) throw new Error("The specified Resident account does not exist in the Live database.");

const local = fileURLToPath(new URL("../../.guardian-local/", import.meta.url));
mkdirSync(local, { recursive: true });
const setup = join(local, "setup.json");
const temporary = join(local, `setup-owner-${process.pid}.json`);
const previous = existsSync(setup) ? JSON.parse(readFileSync(setup, "utf8").replace(/^\uFEFF/, "")) : {};
writeFileSync(temporary, JSON.stringify({ ...previous, ownerResidentId: owner.id }, null, 2), { flag: "wx" });
renameSync(temporary, setup);
console.log("Box owner saved on this computer. Reopen Parcel Guardian and start Live Box.");
