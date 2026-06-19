const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

function getDb() {
  const projectRoot = process.cwd();
  const dbDir = path.join(projectRoot, "data");
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
  const dbPath = path.join(dbDir, "rights_ticket_system.db");
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  return db;
}

let dbInstance = null;

module.exports = function getDbInstance() {
  if (!dbInstance) {
    dbInstance = getDb();
  }
  return dbInstance;
};

module.exports.getDb = getDb;
