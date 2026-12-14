import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import {
  database,
  digest,
  hashPassword,
  matches,
} from "@/lib/recruitment/storage.mjs";
import { parseListings } from "@/lib/recruitment/listings.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (message, status = 400) => reply({ error: message }, status);
const cookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
};
function account(req, db) {
  return db
    .prepare(
      "SELECT u.id,u.email,u.admin FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>?",
    )
    .get(digest(req.cookies.get("sp_session")?.value || ""), Date.now());
}
const applications = `SELECT a.*,j.title,j.company,j.requirements,j.stages,u.email FROM applications a JOIN jobs j ON j.id=a.job_id JOIN users u ON u.id=a.user_id`;
export function GET(req) {
  const db = database(),
    user = account(req, db) || null;
  const view = req.nextUrl.searchParams.get("view");
  if (view === "admin") {
    if (!user?.admin) return reply({ user });
    const before =
      Number(req.nextUrl.searchParams.get("before")) || Number.MAX_SAFE_INTEGER;
    return reply({
      user,
      jobs: db.prepare("SELECT * FROM jobs ORDER BY id DESC").all(),
      users: db
        .prepare("SELECT id,email FROM users WHERE admin=0 ORDER BY email")
        .all(),
      applications: db.prepare(applications + " ORDER BY a.id DESC").all(),
      activity: db
        .prepare(
          "SELECT e.*,u.email FROM activity e LEFT JOIN users u ON u.id=e.user_id WHERE e.id<? ORDER BY e.id DESC LIMIT 100",
        )
        .all(before),
    });
  }
  if (view === "dashboard")
    return reply({
      user,
      applications: user
        ? db
            .prepare(applications + " WHERE a.user_id=? ORDER BY a.id DESC")
            .all(user.id)
        : [],
    });
  return reply({
    user,
    jobs: db
      .prepare(
        "SELECT id,title,company,location,body FROM jobs WHERE published=1 ORDER BY id DESC",
      )
      .all(),
  });
}
function limit(db, key, max, window) {
  const now = Date.now();
  db.prepare("DELETE FROM attempts WHERE expires<=?").run(now);
  const row = db
    .prepare(
      "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count",
    )
    .get(key, now + window);
  return row.count <= max;
}
export async function POST(req) {
  const origin = req.headers.get("origin");
  const hostOrigin = req.nextUrl.protocol + "//" + req.headers.get("host");
  if (
    !origin ||
    (origin !== hostOrigin && origin !== process.env.NEXT_PUBLIC_SITE_URL)
  )
    return fail("Please reload the page and try again.", 403);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return fail("Expected JSON.");
  const raw = await req.text();
  if (raw.length > 250000) return fail("Please submit a shorter entry.", 413);
  let p;
  try {
    p = JSON.parse(raw);
  } catch {
    return fail("Invalid request.");
  }
  if (!p || typeof p !== "object") return fail("Invalid request.");
  const db = database(),
    user = account(req, db);
  const str = (key) => (typeof p[key] === "string" ? p[key].trim() : "");
  const id = Number(p.id) || 0;
  if (p.action === "activity") {
    const visitor = str("visitor");
    if (
      !/^[a-f0-9-]{36}$/i.test(visitor) ||
      !["view", "click", "leave"].includes(p.kind) ||
      !/^\/[\w/-]{0,180}$/.test(str("path"))
    )
      return fail("Invalid event.");
    if (!limit(db, "visit:" + visitor, 200, 60000))
      return fail("Too many events.", 429);
    db.prepare(
      "DELETE FROM activity WHERE created < datetime('now','-30 days')",
    ).run();
    db.prepare(
      "INSERT INTO activity(visitor,user_id,kind,path,target) VALUES(?,?,?,?,?)",
    ).run(
      visitor,
      user?.id || null,
      p.kind,
      str("path"),
      str("target").slice(0, 120),
    );
    return reply({ ok: true });
  }
  if (p.action === "signin" || p.action === "signup") {
    const email = str("email").toLowerCase(),
      password = p.password;
    if (
      !/^\S+@\S+\.\S+$/.test(email) ||
      email.length > 254 ||
      typeof password !== "string" ||
      password.length > 256 ||
      !password
    )
      return fail("Enter a valid email and password.");
    if (
      !limit(db, "auth:" + digest(email), 15, 900000) ||
      !limit(db, "auth-global", 600, 900000)
    )
      return fail("Too many attempts. Try again in 15 minutes.", 429);
    let record = db.prepare("SELECT * FROM users WHERE email=?").get(email);
    if (p.action === "signup") {
      if (password.length < 12)
        return fail("Use at least 12 characters for your password.");
      const hash = await hashPassword(password);
      if (
        !db
          .prepare("INSERT OR IGNORE INTO users(email,password) VALUES(?,?)")
          .run(email, hash).changes
      )
        return fail("Unable to create this account. Try signing in.");
      record = db.prepare("SELECT * FROM users WHERE email=?").get(email);
    } else if (
      !(await matches(
        password,
        record?.password ||
          "00000000000000000000000000000000." + "00".repeat(64),
      )) ||
      !record
    )
      return fail("Email or password is incorrect.", 401);
    const token = randomBytes(32).toString("hex"),
      age = 7 * 86400;
    db.prepare("DELETE FROM sessions WHERE expires<=? OR hash=?").run(
      Date.now(),
      digest(req.cookies.get("sp_session")?.value || ""),
    );
    if (
      !db
        .prepare(
          "INSERT INTO sessions SELECT ?,id,? FROM users WHERE id=? AND password=?",
        )
        .run(digest(token), Date.now() + age * 1000, record.id, record.password)
        .changes
    )
      return fail("Please sign in again.", 401);
    const res = reply({ ok: true });
    res.cookies.set("sp_session", token, { ...cookieOptions, maxAge: age });
    return res;
  }
  if (!user) return fail("Please sign in.", 401);
  if (p.action === "signout") {
    db.prepare("DELETE FROM sessions WHERE hash=?").run(
      digest(req.cookies.get("sp_session").value),
    );
    const res = reply({ ok: true });
    res.cookies.delete("sp_session");
    return res;
  }
  if (p.action === "apply") {
    if (!db.prepare("SELECT id FROM jobs WHERE published=1 AND id=?").get(id))
      return fail("This role is no longer open.", 404);
    db.prepare(
      "INSERT OR IGNORE INTO applications(user_id,job_id) VALUES(?,?)",
    ).run(user.id, id);
    return reply({ ok: true });
  }
  if (p.action === "submit") {
    if (
      !db
        .prepare(
          "UPDATE applications SET submission=? WHERE id=? AND user_id=?",
        )
        .run(str("submission"), id, user.id).changes
    )
      return fail("Application unavailable.", 404);
    return reply({ ok: true });
  }
  if (!user.admin) return fail("Administrator access required.", 403);
  if (p.action === "import") {
    const jobs = parseListings(str("text"));
    if (!jobs.length || jobs.some((j) => !j.title || !j.body))
      return fail("Include a title and description for every role.");
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const j of jobs)
        db.prepare(
          "INSERT INTO jobs(title,company,location,body) VALUES(?,?,?,?)",
        ).run(j.title, j.company, j.location, j.body);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  } else if (p.action === "job") {
    if (!str("title") || !str("body") || !str("stages"))
      return fail("Enter a title, description and at least one stage.");
    if (
      !db
        .prepare(
          "UPDATE jobs SET title=?,company=?,location=?,body=?,requirements=?,stages=?,published=? WHERE id=?",
        )
        .run(
          str("title"),
          str("company"),
          str("location"),
          str("body"),
          str("requirements"),
          str("stages"),
          p.published === true ? 1 : 0,
          id,
        ).changes
    )
      return fail("Role unavailable.", 404);
  } else if (p.action === "review") {
    const app = db.prepare(applications + " WHERE a.id=?").get(id);
    if (!app) return fail("Application unavailable.", 404);
    if (
      !app.stages
        .split("\n")
        .map((s) => s.trim())
        .includes(str("stage"))
    )
      return fail("Select a current stage.");
    db.prepare("UPDATE applications SET stage=?,instructions=? WHERE id=?").run(
      str("stage"),
      str("instructions"),
      id,
    );
  } else if (p.action === "reset") {
    if (
      typeof p.password !== "string" ||
      p.password.length < 12 ||
      p.password.length > 256
    )
      return fail("Use a password of 12–256 characters.");
    const hash = await hashPassword(p.password);
    db.exec("BEGIN IMMEDIATE");
    try {
      if (
        !db
          .prepare("UPDATE users SET password=? WHERE id=? AND admin=0")
          .run(hash, id).changes
      ) {
        db.exec("ROLLBACK");
        return fail("Candidate unavailable.", 404);
      }
      db.prepare("DELETE FROM sessions WHERE user_id=?").run(id);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  } else return fail("Unknown action.");
  return reply({ ok: true });
}
