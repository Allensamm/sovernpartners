import { database, hashPassword } from "../src/lib/recruitment/storage.mjs";
const email = process.argv[2]?.trim().toLowerCase();
const password = process.env.SOVERN_ADMIN_PASSWORD;
if (
  !email ||
  !/^\S+@\S+\.\S+$/.test(email) ||
  !password ||
  password.length < 12 ||
  password.length > 256
)
  throw Error(
    "Provide an email argument and a 12–256 character SOVERN_ADMIN_PASSWORD environment variable.",
  );
const db = database();
const hash = await hashPassword(password);
db.exec("BEGIN IMMEDIATE");
try {
  db.prepare(
    "INSERT INTO users(email,password,admin) VALUES(?,?,1) ON CONFLICT(email) DO UPDATE SET password=excluded.password,admin=1",
  ).run(email, hash);
  db.prepare(
    "DELETE FROM sessions WHERE user_id=(SELECT id FROM users WHERE email=?)",
  ).run(email);
  db.exec("COMMIT");
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}
console.log("Administrator account ready.");
