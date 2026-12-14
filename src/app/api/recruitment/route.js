import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import {
  database,
  digest,
  hashPassword,
  matches,
} from "@/lib/recruitment/storage.mjs";
import { parseListings } from "@/lib/recruitment/listings.mjs";

import { readAttachment } from "@/lib/recruitment/attachments.mjs";
import { maxUploadBytes } from "@/lib/recruitment/attachment-types.mjs";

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
async function account(req, sql) {
  const token = req.cookies.get("sp_session")?.value;
  if (!token) return null;
  const [user] =
    await sql`select u.id,u.email,u.admin from recruitment.sessions s join recruitment.users u on u.id=s.user_id
    where s.hash=${digest(token)} and s.expires>${Date.now()}`;
  return user || null;
}
const applications = (
  sql,
) => sql`select a.*, j.title,j.company,j.requirements,j.stages,u.email, cv.filename as cv_name,
  coalesce((select json_agg(json_build_object('id',f.id,'filename',f.filename) order by f.id)
    from recruitment.attachments f where f.application_id=a.id),'[]'::json) as attachments from recruitment.applications a
  join recruitment.jobs j on j.id=a.job_id join recruitment.users u on u.id=a.user_id left join recruitment.application_cvs cv on cv.application_id=a.id`;
async function get(req) {
  const sql = await database();
  const user = await account(req, sql);
  const view = req.nextUrl.searchParams.get("view");
  if (view === "cv" || view === "attachment") {
    if (!user) return fail("Please sign in.", 401);
    const id = applicationId(req);
    if (!id) return fail("CV unavailable.", 404);
    const [file] =
      view === "attachment"
        ? await sql`select f.filename,f.media_type,f.content from recruitment.attachments f
        join recruitment.applications a on a.id=f.application_id
        where f.id=${id} and (a.user_id=${user.id} or ${Boolean(user.admin)})`
        : await sql`select cv.filename,cv.content,'application/pdf' as media_type from recruitment.application_cvs cv
      join recruitment.applications a on a.id=cv.application_id
      where a.id=${id} and (a.user_id=${user.id} or ${Boolean(user.admin)})`;
    if (!file) return fail("File unavailable.", 404);
    return new Response(new Uint8Array(file.content), {
      headers: {
        "Content-Type": file.media_type,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition":
          "attachment; filename*=UTF-8''" +
          encodeURIComponent(file.filename).replace(/'/g, "%27"),
      },
    });
  }
  if (view === "admin") {
    if (!user?.admin) return reply({ user });
    const before = Math.min(
      Number(req.nextUrl.searchParams.get("before")) || 2147483647,
      2147483647,
    );
    return reply({
      user,
      jobs: await sql`select * from recruitment.jobs order by id desc`,
      users:
        await sql`select id,email from recruitment.users where admin=0 order by email`,
      applications: await sql`${applications(sql)} order by a.id desc`,
      activity:
        await sql`select e.*,u.email from recruitment.activity e left join recruitment.users u on u.id=e.user_id
        where e.id<${before} order by e.id desc limit 100`,
    });
  }
  if (view === "dashboard")
    return reply({
      user,
      applications: user
        ? await sql`${applications(sql)} where a.user_id=${user.id} order by a.id desc`
        : [],
    });
  return reply({
    user,
    jobs: await sql`select id,title,company,location,body from recruitment.jobs where published=1 order by id desc`,
  });
}
async function limit(sql, key, max, window) {
  const now = Date.now();
  await sql`delete from recruitment.attempts where expires<=${now}`;
  const [row] =
    await sql`insert into recruitment.attempts as a values(${key},1,${now + window})
    on conflict(key) do update set count=a.count+1 returning count`;
  return row.count <= max;
}
function applicationId(req) {
  const id = Number(req.nextUrl.searchParams.get("id"));
  return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}
async function submitFiles(req) {
  const sql = await database();
  const user = await account(req, sql);
  if (!user) return fail("Please sign in.", 401);
  const id = applicationId(req);
  if (!id) return fail("Application unavailable.", 404);
  if (Number(req.headers.get("content-length")) > maxUploadBytes + 255000)
    return fail("Choose up to 4 MB of files per submission.", 413);
  let form;
  try {
    form = await req.formData();
  } catch {
    return fail("Please select your files again.");
  }
  // Support clients with the earlier single-CV form during rollout.
  const legacy = form.has("cv") && !form.has("attachments");
  const files = form.getAll(legacy ? "cv" : "attachments");
  const submission = form.get("submission");
  if (typeof submission !== "string" || submission.length > 250000)
    return fail("Please submit a shorter response.");
  if (
    !files.length ||
    files.some((file) => !(file instanceof File) || !file.size)
  )
    return fail("Select a non-empty file.");
  if (files.reduce((total, file) => total + file.size, 0) > maxUploadBytes)
    return fail("Choose up to 4 MB of files per submission.", 413);
  const attachments = [];
  for (const file of files) {
    const attachment = await readAttachment(file);
    if (!attachment || (legacy && attachment.media_type !== "application/pdf"))
      return fail("Unsupported file format: " + file.name);
    attachments.push(attachment);
  }
  const saved = await sql.begin(async (tx) => {
    const owned =
      await tx`update recruitment.applications set submission=${submission.trim()} where id=${id} and user_id=${user.id}`;
    if (!owned.count) return false;
    if (legacy) {
      const file = attachments[0];
      await tx`insert into recruitment.application_cvs(application_id,filename,content) values(${id},${file.filename},${file.content})
        on conflict(application_id) do update set filename=excluded.filename,content=excluded.content`;
    } else {
      for (const file of attachments) {
        await tx`insert into recruitment.attachments(application_id,filename,media_type,checksum,content)
          values(${id},${file.filename},${file.media_type},${file.checksum},${file.content})
          on conflict(application_id,filename,checksum) do nothing`;
      }
    }
    return true;
  });
  return saved ? reply({ ok: true }) : fail("Application unavailable.", 404);
}
async function post(req) {
  const origin = req.headers.get("origin");
  const hostOrigin = req.nextUrl.protocol + "//" + req.headers.get("host");
  if (
    !origin ||
    (origin !== hostOrigin && origin !== process.env.NEXT_PUBLIC_SITE_URL)
  )
    return fail("Please reload the page and try again.", 403);
  if (req.headers.get("content-type")?.startsWith("multipart/form-data"))
    return submitFiles(req);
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
  const sql = await database();
  const user = await account(req, sql);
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
    if (!(await limit(sql, "visit:" + visitor, 200, 60000)))
      return fail("Too many events.", 429);
    await sql`delete from recruitment.activity where created < now() - interval '30 days'`;
    await sql`insert into recruitment.activity(visitor,user_id,kind,path,target) values(${visitor},${user?.id || null},${p.kind},${str("path")},${str("target").slice(0, 120)})`;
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
      !(await limit(sql, "auth:" + digest(email), 15, 900000)) ||
      !(await limit(sql, "auth-global", 600, 900000))
    )
      return fail("Too many attempts. Try again in 15 minutes.", 429);
    let [record] =
      await sql`select * from recruitment.users where email=${email}`;
    if (p.action === "signup") {
      if (password.length < 12)
        return fail("Use at least 12 characters for your password.");
      const hash = await hashPassword(password);
      [record] =
        await sql`insert into recruitment.users(email,password) values(${email},${hash}) on conflict do nothing returning *`;
      if (!record)
        return fail("Unable to create this account. Try signing in.");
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
    const issued = await sql.begin(async (tx) => {
      const [current] =
        await tx`select id from recruitment.users where id=${record.id} and password=${record.password} for share`;
      if (!current) return false;
      await tx`delete from recruitment.sessions where expires<=${Date.now()} or hash=${digest(req.cookies.get("sp_session")?.value || "")}`;
      await tx`insert into recruitment.sessions values(${digest(token)},${current.id},${Date.now() + age * 1000})`;
      return true;
    });
    if (!issued) return fail("Please sign in again.", 401);
    const res = reply({ ok: true });
    res.cookies.set("sp_session", token, { ...cookieOptions, maxAge: age });
    return res;
  }
  if (!user) return fail("Please sign in.", 401);
  if (p.action === "signout") {
    await sql`delete from recruitment.sessions where hash=${digest(req.cookies.get("sp_session").value)}`;
    const res = reply({ ok: true });
    res.cookies.delete("sp_session");
    return res;
  }
  if (p.action === "apply") {
    const applied = await sql.begin(async (tx) => {
      const [job] =
        await tx`select id from recruitment.jobs where published=1 and id=${id} for share`;
      if (!job) return false;
      await tx`insert into recruitment.applications(user_id,job_id) values(${user.id},${id}) on conflict do nothing`;
      return true;
    });
    if (!applied) return fail("This role is no longer open.", 404);
    return reply({ ok: true });
  }
  if (p.action === "submit") {
    const result =
      await sql`update recruitment.applications set submission=${str("submission")} where id=${id} and user_id=${user.id}`;
    if (!result.count) return fail("Application unavailable.", 404);
    return reply({ ok: true });
  }
  if (!user.admin) return fail("Administrator access required.", 403);
  if (p.action === "import") {
    const jobs = parseListings(str("text"));
    if (!jobs.length || jobs.some((j) => !j.title || !j.body))
      return fail("Include a title and description for every role.");
    await sql`insert into recruitment.jobs ${sql(jobs, "title", "company", "location", "body")}`;
  } else if (p.action === "job") {
    if (!str("title") || !str("body") || !str("stages"))
      return fail("Enter a title, description and at least one stage.");
    const result =
      await sql`update recruitment.jobs set title=${str("title")},company=${str("company")},location=${str("location")},
      body=${str("body")},requirements=${str("requirements")},stages=${str("stages")},published=${p.published === true ? 1 : 0} where id=${id}`;
    if (!result.count) return fail("Role unavailable.", 404);
  } else if (p.action === "review") {
    const [app] = await sql`${applications(sql)} where a.id=${id}`;
    if (!app) return fail("Application unavailable.", 404);
    if (
      !app.stages
        .split("\n")
        .map((s) => s.trim())
        .includes(str("stage"))
    )
      return fail("Select a current stage.");
    await sql`update recruitment.applications set stage=${str("stage")},instructions=${str("instructions")} where id=${id}`;
  } else if (p.action === "reset") {
    if (
      typeof p.password !== "string" ||
      p.password.length < 12 ||
      p.password.length > 256
    )
      return fail("Use a password of 12–256 characters.");
    const hash = await hashPassword(p.password);
    const changed = await sql.begin(async (tx) => {
      const result =
        await tx`update recruitment.users set password=${hash} where id=${id} and admin=0`;
      if (!result.count) return false;
      await tx`delete from recruitment.sessions where user_id=${id}`;
      return true;
    });
    if (!changed) return fail("Candidate unavailable.", 404);
  } else return fail("Unknown action.");
  return reply({ ok: true });
}

function handle(handler) {
  return async (req) => {
    try {
      return await handler(req);
    } catch (error) {
      console.error("Recruitment service failed", error?.code || error?.name);
      return fail("The recruitment service is temporarily unavailable.", 503);
    }
  };
}
export const GET = handle(get);
export const POST = handle(post);
