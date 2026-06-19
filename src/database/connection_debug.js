console.log("=== connection.js starting ===");
console.log("__dirname:", __dirname);

const Database = require("better-sqlite3");
console.log("after require Database, Database type:", typeof Database);

const path = require("path");
const fs = require("fs");

const dbDir = path.join(__dirname, "..", "..", "data");
console.log("dbDir:", dbDir);
if (!fs.existsSync(dbDir)) {
  console.log("creating dbDir...");
  fs.mkdirSync(dbDir, { recursive: true });
}

const dbPath = path.join(dbDir, "rights_ticket_system.db");
console.log("dbPath:", dbPath);

const db = new Database(dbPath);
console.log("after new Database, db type:", typeof db);
console.log("db.exec type:", typeof db.exec);
console.log("db.prepare type:", typeof db.prepare);

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
console.log("after pragmas");

console.log("module.exports before:", typeof module.exports);
module.exports = db;
console.log("module.exports after:", typeof module.exports);
console.log("module.exports.exec type:", typeof module.exports.exec);
console.log("=== connection.js done ===");
