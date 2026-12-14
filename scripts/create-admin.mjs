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
const sql = await database();
try {
  const hash = await hashPassword(password);
  await sql.begin(async (tx) => {
    await tx`insert into recruitment.users(email,password,admin) values(${email},${hash},1)
      on conflict(email) do update set password=excluded.password,admin=1`;
    await tx`delete from recruitment.sessions where user_id=(select id from recruitment.users where email=${email})`;
  });
  console.log("Administrator account ready.");
} finally {
  await sql.end();
}
