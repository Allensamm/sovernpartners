"use client";

import { useState } from "react";
import { ArrowUpRight, MapPin, Search } from "lucide-react";
import "./job-board.css";

type Listing = { id: number; title: string; company: string; location: string };
const pageSize = 6;

export function boardUrl(
  path: string,
  search: string,
  page: number,
  role?: number,
) {
  const params = new URLSearchParams();
  if (search) params.set("q", search);
  if (page > 1) params.set("page", String(page));
  if (role) params.set("role", String(role));
  return path + (params.size ? "?" + params.toString() : "");
}

export function JobBoard({ jobs }: { jobs: Listing[] }) {
  // The board mounts after the public listings have loaded in the browser.
  const params = new URLSearchParams(window.location.search);
  const path = window.location.pathname;
  const [query, setQuery] = useState(params.get("q") || "");
  const requested = Number(params.get("page"));
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const filtered = jobs.filter((job) => {
    const fields = [job.title, job.company, job.location]
      .join(" ")
      .toLowerCase();
    return words.every((word) => fields.includes(word));
  });
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(
    pages,
    Math.max(1, Number.isSafeInteger(requested) ? requested : 1),
  );
  const start = (page - 1) * pageSize;
  const visiblePages = Array.from(new Set([1, page - 1, page, page + 1, pages]))
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b);
  function search(value: string) {
    window.history.replaceState(
      window.history.state,
      "",
      boardUrl(path, value, 1),
    );
    setQuery(value);
  }
  return (
    <div className="job-board">
      <label className="job-search">
        <Search size={20} aria-hidden="true" />
        <input
          type="search"
          aria-label="Search roles by title, company or location"
          placeholder="Search by role, company or location"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <p className="job-count" role="status">
        {filtered.length
          ? `Showing ${start + 1}–${Math.min(start + pageSize, filtered.length)} of ${filtered.length} ${filtered.length === 1 ? "role" : "roles"}`
          : "No matching roles"}
      </p>
      {filtered.length ? (
        <div className="job-grid">
          {filtered.slice(start, start + pageSize).map((job) => (
            <a
              key={job.id}
              className="job-tile"
              href={boardUrl(path, query, page, job.id)}
            >
              {job.company && <p className="job-company">{job.company}</p>}
              <h2>{job.title}</h2>
              {job.location && (
                <p className="job-location">
                  <MapPin size={15} aria-hidden="true" />
                  {job.location}
                </p>
              )}
              <span className="job-open">
                View role <ArrowUpRight size={18} aria-hidden="true" />
              </span>
            </a>
          ))}
        </div>
      ) : (
        <div className="job-empty">
          <p>No roles match “{query}”.</p>
          <button onClick={() => search("")}>Clear search</button>
        </div>
      )}
      {pages > 1 && (
        <nav className="job-pages" aria-label="Job pages">
          {page > 1 && (
            <a rel="prev" href={boardUrl(path, query, page - 1)}>
              Previous
            </a>
          )}
          {visiblePages.map((n, i) => (
            <span key={n}>
              {i > 0 && visiblePages[i - 1] < n - 1 && (
                <span aria-hidden="true">…</span>
              )}
              <a
                href={boardUrl(path, query, n)}
                aria-label={"Page " + n}
                aria-current={n === page ? "page" : undefined}
              >
                {n}
              </a>
            </span>
          ))}
          {page < pages && (
            <a rel="next" href={boardUrl(path, query, page + 1)}>
              Next
            </a>
          )}
        </nav>
      )}
    </div>
  );
}
