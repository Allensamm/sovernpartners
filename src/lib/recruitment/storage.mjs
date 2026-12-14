import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import examples from "./examples.json" with { type: "json" };
import { parseListings } from "./listings.mjs";

let connection;
export function database() {
  if (connection) return connection;
  const dir = process.env.SOVERN_DATA_DIR || path.resolve("data");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dir, "recruitment.sqlite"));
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT NOT NULL UNIQUE,password TEXT NOT NULL,admin INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user_id INTEGER REFERENCES users(id),expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY,title TEXT NOT NULL,company TEXT NOT NULL,location TEXT NOT NULL,body TEXT NOT NULL,published INTEGER DEFAULT 0,requirements TEXT DEFAULT '',stages TEXT DEFAULT 'Received');
    CREATE TABLE IF NOT EXISTS applications(id INTEGER PRIMARY KEY,user_id INTEGER REFERENCES users(id),job_id INTEGER REFERENCES jobs(id),created TEXT DEFAULT CURRENT_TIMESTAMP,stage TEXT DEFAULT '',instructions TEXT DEFAULT '',submission TEXT DEFAULT '',UNIQUE(user_id,job_id));
    CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY,visitor TEXT,user_id INTEGER REFERENCES users(id),kind TEXT,path TEXT,target TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS activity_time ON activity(created);
    CREATE TABLE IF NOT EXISTS attempts(key TEXT PRIMARY KEY,count INTEGER,expires INTEGER);
    CREATE TABLE IF NOT EXISTS migrations(id INTEGER PRIMARY KEY);`);
  db.exec("BEGIN IMMEDIATE");
  try {
    if (
      db.prepare("INSERT OR IGNORE INTO migrations VALUES(1)").run().changes
    ) {
      for (const j of parseListings(examples))
        db.prepare(
          "INSERT INTO jobs(title,company,location,body) VALUES(?,?,?,?)",
        ).run(j.title, j.company, j.location, j.body);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    db.close();
    throw error;
  }
  connection = db;
  return db;
}
const derive = promisify(scrypt);
export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  return salt + "." + (await derive(password, salt, 64)).toString("hex");
}
export async function matches(password, stored) {
  const [salt, hash] = stored.split(".");
  return timingSafeEqual(
    await derive(password, salt, 64),
    Buffer.from(hash, "hex"),
  );
}
export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");
