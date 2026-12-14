"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import "./recruitment.css";
import {
  acceptedExtensions,
  maxUploadBytes,
} from "@/lib/recruitment/attachment-types.mjs";

type Job = {
  id: number;
  title: string;
  company: string;
  location: string;
  body: string;
  requirements: string;
  stages: string;
  published: number;
};
type User = { id: number; email: string; admin?: number };
type Application = {
  id: number;
  title: string;
  email: string;
  company: string;
  stage: string;
  stages: string;
  requirements: string;
  instructions: string;
  cv_name: string | null;
  attachments: { id: number; filename: string }[];
  submission: string;
  created: string;
};
type Event = {
  id: number;
  visitor: string;
  email: string;
  kind: string;
  path: string;
  target: string;
  created: string;
};
type Data = {
  user: User | null;
  jobs?: Job[];
  applications?: Application[];
  users?: User[];
  activity?: Event[];
};
type View = "jobs" | "admin" | "dashboard";
type Payload = Record<string, unknown>;
async function request(
  view: string,
  payload?: Payload | FormData,
  before?: number,
  applicationId?: number,
) {
  const response = await fetch(
    "/api/recruitment?view=" +
      view +
      (before ? "&before=" + before : "") +
      (applicationId ? "&id=" + applicationId : ""),
    payload
      ? {
          method: "POST",
          headers:
            payload instanceof FormData
              ? undefined
              : { "Content-Type": "application/json" },
          body: payload instanceof FormData ? payload : JSON.stringify(payload),
        }
      : { cache: "no-store" },
  );
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error(
      "The recruitment service is unavailable. Please try again later.",
    );
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Please try again.");
  return result;
}
function Field({
  label,
  name,
  value = "",
  area = false,
  type = "text",
  required = false,
}: {
  label: string;
  name: string;
  value?: string;
  area?: boolean;
  type?: string;
  required?: boolean;
}) {
  return (
    <label>
      {label}
      {area ? (
        <textarea
          name={name}
          defaultValue={value}
          required={required}
          rows={name === "body" ? 12 : 4}
        />
      ) : (
        <input
          type={type}
          name={name}
          defaultValue={value}
          required={required}
          maxLength={type === "password" ? 256 : undefined}
        />
      )}
    </label>
  );
}
function Form({
  children,
  button,
  save,
}: {
  children?: ReactNode;
  button: string;
  save: (p: Record<string, string>, form: FormData) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setMessage("");
        const element = e.currentTarget;
        const form = new FormData(element);
        const values: Record<string, string> = {};
        for (const [name, value] of form)
          if (typeof value === "string") values[name] = value;
        try {
          await save(values, form);
          const fileInput =
            element.querySelector<HTMLInputElement>('input[type="file"]');
          if (fileInput) fileInput.value = "";
          setMessage("Saved.");
        } catch (error) {
          setMessage(
            error instanceof Error ? error.message : "Please try again.",
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
      <div>
        <button className="button button-dark" disabled={busy}>
          {busy ? "Please wait…" : button}
        </button>
      </div>
      {message && <p role="status">{message}</p>}
    </form>
  );
}
type Mutate = (p: Payload) => Promise<void>;
function Auth({ admin, submit }: { admin: boolean; submit: Mutate }) {
  const [signup, setSignup] = useState(false);
  return (
    <section className="rec-card">
      <h2>{signup ? "Create an account" : "Sign in"}</h2>
      <Form
        key={String(signup)}
        button={signup ? "Create account" : "Sign in"}
        save={(v) => submit({ ...v, action: signup ? "signup" : "signin" })}
      >
        <Field label="Email address" name="email" type="email" required />
        <Field
          label={signup ? "Password (at least 12 characters)" : "Password"}
          name="password"
          type="password"
          required
        />
      </Form>
      {!admin && (
        <button className="text-link" onClick={() => setSignup(!signup)}>
          {signup
            ? "Already registered? Sign in"
            : "New here? Create an account"}
        </button>
      )}
      <p>
        For password help, <Link href="/contact">contact Sovern Partners</Link>.
      </p>
    </section>
  );
}
const stages = (a: Application) =>
  a.stages
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
function Admin({
  data,
  mutate,
  older,
}: {
  data: Data;
  mutate: Mutate;
  older: () => Promise<void>;
}) {
  const [tab, setTab] = useState("Jobs"),
    [importKey, setImportKey] = useState(0);
  return (
    <>
      <nav className="rec-tabs" aria-label="Admin sections">
        {["Jobs", "Applications", "Accounts", "Activity"].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </nav>
      {tab === "Jobs" && (
        <>
          <section className="rec-card">
            <h2>Import job listings</h2>
            <Form
              key={importKey}
              button="Create drafts"
              save={async (v) => {
                await mutate({ ...v, action: "import" });
                setImportKey((k) => k + 1);
              }}
            >
              <Field label="Job text" name="text" area required />
              <small>
                Start with the job title. For multiple roles, start each with
                “ROLE 1: Title”, “ROLE 2: Title”, and so on. Review the draft
                before publishing.
              </small>
            </Form>
          </section>
          {data.jobs?.map((j) => (
            <details className="rec-card" key={j.id}>
              <summary>
                {j.title} <small>{j.published ? "Published" : "Draft"}</small>
              </summary>
              <Form
                button="Save listing"
                save={(v) =>
                  mutate({
                    ...v,
                    id: j.id,
                    action: "job",
                    published: v.published === "on",
                  })
                }
              >
                <Field label="Title" name="title" value={j.title} required />
                <Field label="Company" name="company" value={j.company} />
                <Field label="Location" name="location" value={j.location} />
                <Field
                  label="Full listing"
                  name="body"
                  area
                  value={j.body}
                  required
                />
                <Field
                  label="What applicants need to submit"
                  name="requirements"
                  area
                  value={j.requirements}
                />
                <Field
                  label="Application stages (one per line)"
                  name="stages"
                  area
                  value={j.stages}
                  required
                />
                <label>
                  <input
                    type="checkbox"
                    name="published"
                    defaultChecked={!!j.published}
                  />{" "}
                  Publish on the jobs board
                </label>
              </Form>
            </details>
          ))}
        </>
      )}
      {tab === "Applications" && (
        <>
          {!data.applications?.length && <p>No applications yet.</p>}
          {data.applications?.map((a) => (
            <details className="rec-card" key={a.id}>
              <summary>
                {a.email} · {a.title}
              </summary>
              <p>Applied {a.created} UTC</p>
              <h3>Candidate submission</h3>
              <p className="rec-pre">
                {a.submission ||
                  (!a.cv_name &&
                    !a.attachments.length &&
                    "Awaiting submission.")}
              </p>
              <AttachmentLinks application={a} />
              <Form
                button="Update application"
                save={(v) => mutate({ ...v, id: a.id, action: "review" })}
              >
                <label>
                  Current stage
                  <select name="stage" defaultValue={a.stage || stages(a)[0]}>
                    {stages(a).map((s, i) => (
                      <option key={i}>{s}</option>
                    ))}
                  </select>
                </label>
                <Field
                  label="Instructions for this applicant"
                  name="instructions"
                  area
                  value={a.instructions}
                />
              </Form>
            </details>
          ))}
        </>
      )}
      {tab === "Accounts" && (
        <>
          {!data.users?.length && <p>No candidate accounts yet.</p>}
          {data.users?.map((u) => (
            <details key={u.id} className="rec-card">
              <summary>{u.email}</summary>
              <Form
                button="Reset password"
                save={(v) => mutate({ ...v, action: "reset", id: u.id })}
              >
                <Field
                  label="New password (at least 12 characters)"
                  name="password"
                  type="password"
                  required
                />
              </Form>
            </details>
          ))}
        </>
      )}
      {tab === "Activity" && (
        <section className="rec-card">
          <h2>Visitor activity</h2>
          <p>
            Visits, clicks and observed departures from visitors who enabled
            activity measurement. Times are UTC.
          </p>
          {!data.activity?.length ? (
            <p>No activity recorded.</p>
          ) : (
            <div className="rec-table">
              <table>
                <thead>
                  <tr>
                    {["Time", "Visitor", "Event", "Page", "Target"].map((s) => (
                      <th key={s}>{s}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.activity.map((e) => (
                    <tr key={e.id}>
                      <td>{e.created}</td>
                      <td>{e.email || "Visitor " + e.visitor.slice(0, 8)}</td>
                      <td>{e.kind}</td>
                      <td>{e.path}</td>
                      <td>{e.target}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!!data.activity?.length && data.activity.length % 100 === 0 && (
            <Form button="Load older events" save={older} />
          )}
        </section>
      )}
    </>
  );
}
function AttachmentLinks({ application }: { application: Application }) {
  return (
    <>
      {application.cv_name && (
        <p>
          <a href={"/api/recruitment?view=cv&id=" + application.id}>
            Download CV · {application.cv_name}
          </a>
        </p>
      )}
      {application.attachments.map((file) => (
        <p key={file.id}>
          <a href={"/api/recruitment?view=attachment&id=" + file.id}>
            Download {file.filename}
          </a>
        </p>
      ))}
    </>
  );
}
function Dashboard({
  data,
  mutate,
  refresh,
}: {
  data: Data;
  mutate: Mutate;
  refresh: () => Promise<void>;
}) {
  if (!data.applications?.length)
    return (
      <div className="rec-card">
        <h2>Your applications</h2>
        <p>You haven’t applied for a role yet.</p>
        <Link className="text-link" href="/jobs">
          Browse jobs →
        </Link>
      </div>
    );
  return (
    <>
      {data.applications.map((a) => (
        <section className="rec-card" key={a.id}>
          <p className="eyebrow">{a.company}</p>
          <h2>{a.title}</h2>
          <p>Applied {a.created} UTC</p>
          <h3>Application stages</h3>
          <ol className="rec-stages">
            {stages(a).map((s, i) => (
              <li key={i}>
                {s}
                {s === (a.stage || stages(a)[0]) && (
                  <strong> · Current stage</strong>
                )}
              </li>
            ))}
          </ol>
          {a.stage && !stages(a).includes(a.stage) && (
            <p>Current stage: {a.stage}</p>
          )}
          <h3>What to submit</h3>
          {a.requirements && <p className="rec-pre">{a.requirements}</p>}
          {!a.requirements && !a.instructions && (
            <p>No materials requested yet.</p>
          )}
          {a.instructions && <p className="rec-pre">{a.instructions}</p>}
          <AttachmentLinks application={a} />
          <Form
            button="Save submission"
            save={async (v, form) => {
              const files = form
                .getAll("attachments")
                .filter((f): f is File => f instanceof File && !!f.name);
              if (files.length) {
                if (files.reduce((sum, f) => sum + f.size, 0) > maxUploadBytes)
                  throw Error(
                    "Choose up to 4 MB of files per submission. You can add more files after saving.",
                  );
                await request("dashboard", form, undefined, a.id);
                await refresh();
              } else await mutate({ ...v, action: "submit", id: a.id });
            }}
          >
            <label>
              Upload files
              <input
                name="attachments"
                type="file"
                multiple
                accept={acceptedExtensions}
                aria-describedby={"file-help-" + a.id}
              />
              <small id={"file-help-" + a.id}>
                PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), TXT, CSV,
                JPG, PNG, GIF or WebP. Select up to 4 MB at a time. You can add
                more files after saving.
              </small>
            </label>
            <Field
              label="Your response or document links"
              name="submission"
              value={a.submission}
              area
            />
          </Form>
        </section>
      ))}
    </>
  );
}
function ListingBody({ text }: { text: string }) {
  const heading =
    /^(About the Role|Key Responsibilities|Qualifications and Requirements|Preferred (Skills|Qualifications)|Benefits)$/i;
  return (
    <div className="rec-listing">
      {text.split(/\r?\n/).map((line, index) => {
        const value = line.trim();
        if (!value) return null;
        if (heading.test(value)) return <h3 key={index}>{value}</h3>;
        if (/^\d+\. /.test(value)) return <h4 key={index}>{value}</h4>;
        if (value.startsWith("- "))
          return (
            <div className="rec-bullet" key={index}>
              • {value.slice(2)}
            </div>
          );
        return <p key={index}>{value}</p>;
      })}
    </div>
  );
}
export default function Recruitment({ view }: { view: View }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [id, setId] = useState(0),
    [applying, setApplying] = useState(false);
  useEffect(() => {
    let active = true;
    request(view)
      .then((d) => {
        if (active) {
          setId(Number(new URLSearchParams(location.search).get("role")));
          setData(d);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [view]);
  const mutate: Mutate = async (p) => {
    await request(view, p);
    setData(await request(view));
  };
  const apply = async () => {
    await request(view, { action: "apply", id });
    router.push("/dashboard");
  };
  const chosen = data?.jobs?.find((j) => j.id === id);
  return (
    <section className="rec-shell container">
      <p className="eyebrow">
        Sovern Partners / {view === "admin" ? "Administration" : "Careers"}
      </p>
      <div className="rec-heading">
        <h1>
          {view === "admin"
            ? "Recruitment CMS"
            : view === "dashboard"
              ? "Applicant dashboard"
              : chosen
                ? "Role details"
                : "Open roles"}
        </h1>
        <div>
          {view !== "jobs" && <Link href="/jobs">Browse jobs</Link>}
          {view !== "dashboard" && (
            <Link href="/dashboard">Applicant dashboard</Link>
          )}
          {data?.user && (
            <Form
              button="Sign out"
              save={() => mutate({ action: "signout" })}
            />
          )}
        </div>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Loading…</p>
      ) : view === "admin" ? (
        data.user?.admin ? (
          <Admin
            data={data}
            mutate={mutate}
            older={async () => {
              const more = await request(
                view,
                undefined,
                data.activity?.at(-1)?.id,
              );
              setData({
                ...data,
                activity: [...(data.activity || []), ...more.activity],
              });
              if (!more.activity.length) throw Error("No older events.");
            }}
          />
        ) : data.user ? (
          <p>This account does not have administrator access.</p>
        ) : (
          <Auth admin submit={mutate} />
        )
      ) : view === "dashboard" ? (
        data.user ? (
          <Dashboard
            data={data}
            mutate={mutate}
            refresh={async () => setData(await request(view))}
          />
        ) : (
          <Auth admin={false} submit={mutate} />
        )
      ) : id ? (
        <>
          <a href="/jobs" className="text-link">
            ← All roles
          </a>
          {chosen ? (
            <article className="rec-card">
              <p className="eyebrow">{chosen.company}</p>
              <h2>{chosen.title}</h2>
              <ListingBody text={chosen.body} />
              {applying && !data.user ? (
                <Auth
                  admin={false}
                  submit={async (p) => {
                    await request(view, p);
                    await apply();
                  }}
                />
              ) : (
                <Form
                  button="Apply through headhunter"
                  save={async () => {
                    if (data.user) await apply();
                    else setApplying(true);
                  }}
                />
              )}
            </article>
          ) : (
            <p>This role is no longer available.</p>
          )}
        </>
      ) : data.jobs?.length ? (
        data.jobs.map((j) => (
          <a
            className="rec-card rec-job"
            key={j.id}
            href={"/jobs?role=" + j.id}
          >
            <p className="eyebrow">{j.company}</p>
            <h2>{j.title}</h2>
            <p>{j.location}</p>
            <span className="text-link">View role →</span>
          </a>
        ))
      ) : (
        <div className="rec-card">
          <h2>No open roles at the moment.</h2>
          <Link href="/profile" className="text-link">
            Introduce yourself →
          </Link>
        </div>
      )}
    </section>
  );
}
