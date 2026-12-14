import postgres from "postgres";
import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import examples from "./examples.json" with { type: "json" };
import { parseListings } from "./listings.mjs";

let connection;
let ready;
export function database() {
  if (!ready) {
    const url = process.env.SUPABASE_DB_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error("Set SUPABASE_DB_URL in the server environment.");
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(
      new URL(url).hostname,
    );
    connection ??= postgres(url, {
      prepare: false,
      max: 1,
      max_pipeline: 1,
      connect_timeout: 10,
      idle_timeout: 20,
      ssl: local ? false : "require",
    });
    ready = initialize(connection)
      .then(() => connection)
      .catch((error) => {
        ready = undefined;
        throw error;
      });
  }
  return ready;
}
async function initialize(sql) {
  const email = process.env.SOVERN_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SOVERN_ADMIN_PASSWORD;
  const bootstrap = Boolean(email && password);
  // Short path for warm databases, including fresh serverless instances.
  const [existing] =
    await sql`select to_regclass('recruitment.migrations') as migrations`;
  if (existing.migrations) {
    const rows = await sql`select id from recruitment.migrations`;
    if (
      rows.some((r) => r.id === 4) &&
      (!bootstrap || rows.some((r) => r.id === 2))
    )
      return;
  }
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(728101429)`;
    await tx`create schema if not exists recruitment`;
    await tx`revoke all on schema recruitment from public`;
    await tx`create table if not exists recruitment.migrations(id integer primary key)`;
    const applied =
      await tx`insert into recruitment.migrations values(1) on conflict do nothing returning id`;
    if (applied.length) {
      await tx`create table recruitment.users(id integer generated always as identity primary key,email text not null unique,password text not null,admin integer not null default 0)`;
      await tx`create table recruitment.sessions(hash text primary key,user_id integer not null references recruitment.users,expires bigint not null)`;
      await tx`create table recruitment.jobs(id integer generated always as identity primary key,title text not null,company text not null,location text not null,body text not null,published integer not null default 0,requirements text not null default '',stages text not null default 'Received')`;
      await tx`create table recruitment.applications(id integer generated always as identity primary key,user_id integer not null references recruitment.users,job_id integer not null references recruitment.jobs,created timestamptz not null default now(),stage text not null default '',instructions text not null default '',submission text not null default '',unique(user_id,job_id))`;
      await tx`create table recruitment.activity(id integer generated always as identity primary key,visitor text,user_id integer references recruitment.users,kind text,path text,target text,created timestamptz not null default now())`;
      await tx`create index activity_time on recruitment.activity(created)`;
      await tx`create table recruitment.attempts(key text primary key,count integer not null,expires bigint not null)`;
      await tx`insert into recruitment.jobs ${tx(parseListings(examples), "title", "company", "location", "body")}`;
    }
    const cvMigration =
      await tx`insert into recruitment.migrations values(3) on conflict do nothing returning id`;
    if (cvMigration.length) {
      await tx`create table recruitment.application_cvs (
        application_id integer primary key references recruitment.applications on delete cascade,
        filename text not null,
        content bytea not null check (octet_length(content) between 1 and 4194304)
      )`;
    }
    const attachmentsMigration =
      await tx`insert into recruitment.migrations values(4) on conflict do nothing returning id`;
    if (attachmentsMigration.length) {
      await tx`create table recruitment.attachments (
        id integer generated always as identity primary key,
        application_id integer not null references recruitment.applications on delete cascade,
        filename text not null, media_type text not null, checksum text not null,
        content bytea not null check (octet_length(content) between 1 and 4194304),
        unique(application_id,filename,checksum)
      )`;
    }
    if (bootstrap) {
      const first =
        await tx`insert into recruitment.migrations values(2) on conflict do nothing returning id`;
      if (first.length) {
        if (
          !/^\S+@\S+\.\S+$/.test(email) ||
          password.length < 12 ||
          password.length > 256
        )
          throw Error("Invalid initial administrator configuration.");
        const hash = await hashPassword(password);
        await tx`insert into recruitment.users(email,password,admin) values(${email},${hash},1)
          on conflict(email) do update set password=excluded.password,admin=1`;
        await tx`delete from recruitment.sessions where user_id=(select id from recruitment.users where email=${email})`;
      }
    }
  });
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
