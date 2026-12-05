import { DatabaseSync } from "node:sqlite";
import { statSync } from "node:fs";
import { isAbsolute } from "node:path";

const [path] = process.argv.slice(2);
if (!path || !isAbsolute(path) || !statSync(path).isFile()) {
  throw new Error("Choose an existing local SQLite file.");
}
const db = new DatabaseSync(path, { readOnly: true });
try {
  const records = db.prepare("SELECT trackingNumber, status FROM Parcel ORDER BY createdAt DESC LIMIT 200").all();
  console.log(JSON.stringify(records));
} finally {
  db.close();
}
