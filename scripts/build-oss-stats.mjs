// Builds open-source/stats.json for the open-source page.
//
// Runs hourly in GitHub Actions with the workflow's token, so the counts never
// depend on a visitor's unauthenticated API quota (10 searches a minute, which
// one page load used to exceed). Run locally with GITHUB_TOKEN set to test.

import { writeFile } from "node:fs/promises";

/* both of my GitHub accounts; totals are summed across them */
const USERS = ["sandeepvijayarao09", "mlzerotoheroyoutube"];
const API = "https://api.github.com";
const OUT = new URL("../open-source/stats.json", import.meta.url);
const token = process.env.GITHUB_TOKEN;

async function get(path) {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "oss-stats" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(API + path, { headers });
  if (!res.ok) throw new Error(`${res.status} ${path}: ${await res.text()}`);
  return res.json();
}

/* PRs from either account on repos neither account owns, every page of them */
const authors = USERS.map((u) => `author:${u}`).join(" ");
const owners = USERS.map((u) => `-user:${u}`).join(" ");
const q = encodeURIComponent(`is:pr ${authors} ${owners}`);
const raw = [];
for (let page = 1; ; page++) {
  const res = await get(`/search/issues?q=${q}&sort=created&order=desc&per_page=100&page=${page}`);
  raw.push(...res.items);
  if (res.items.length < 100 || raw.length >= res.total_count) break;
}

const items = raw.map((i) => ({
  repo: i.repository_url.split("/repos/")[1],
  number: i.number,
  title: i.title,
  url: i.html_url,
  created: i.created_at,
  author: i.user.login,
  state: i.pull_request && i.pull_request.merged_at ? "merged" : i.state === "open" ? "open" : "closed",
  /* the dashboard's extra fields: when it was decided, draft, and its size */
  closed: (i.pull_request && i.pull_request.merged_at) || i.closed_at || null,
  draft: Boolean(i.draft),
}));

/* Lines and files changed come only from the pull itself, one call per PR. */
for (const it of items) {
  const pr = await get(`/repos/${it.repo}/pulls/${it.number}`).catch(() => null);
  if (!pr) continue;
  it.additions = pr.additions;
  it.deletions = pr.deletions;
  it.files = pr.changed_files;
}

/* Bug reports filed upstream, for the dashboard's issues table. */
const iq = encodeURIComponent(`is:issue ${authors} ${owners}`);
const issues = (await get(`/search/issues?q=${iq}&sort=created&order=desc&per_page=100`)).items.map((i) => ({
  repo: i.repository_url.split("/repos/")[1],
  number: i.number,
  title: i.title,
  url: i.html_url,
  created: i.created_at,
  author: i.user.login,
  state: i.state,
}));

const repoNames = [...new Set(items.map((i) => i.repo))];
/* Repos where a maintainer merged at least one PR. The headline repo and star
   totals count only these, so an open or closed PR never inflates them. */
const mergedRepos = new Set(items.filter((i) => i.state === "merged").map((i) => i.repo));
/* Stars are rounded to what the page shows ("17k"), so the hourly job only
   commits when a visible number changes, not on every new star. */
const shown = (n) => (n < 1000 ? n : n < 10000 ? Math.round(n / 100) * 100 : Math.round(n / 1000) * 1000);
const stars = {};
const languages = {};
let starTotal = 0;
for (const r of repoNames) {
  const d = await get(`/repos/${r}`).catch(() => ({}));
  const n = d.stargazers_count || 0;
  languages[r] = d.language || null;
  stars[r] = shown(n);
  if (mergedRepos.has(r)) starTotal += n;
}

/* Commits that landed in those upstream repos, so personal projects never
   count. Commit search only indexes default branches, so every commit it
   finds reached main through a merged PR. It ignores a second author and caps
   q at 256 characters, so query per account and in batches of repos. */
const batches = [];
for (const r of repoNames) {
  const last = batches[batches.length - 1];
  if (last && (last.join(" ") + ` repo:${r}`).length < 200) last.push(`repo:${r}`);
  else batches.push([`repo:${r}`]);
}
let commits = 0;
for (const u of USERS) {
  for (const b of batches) {
    const res = await get(`/search/commits?q=${encodeURIComponent(`author:${u} ${b.join(" ")}`)}&per_page=1`);
    commits += res.total_count;
  }
}

const data = {
  at: Date.now(),
  items,
  issues,
  stars,
  languages,
  totals: {
    merged: items.filter((i) => i.state === "merged").length,
    open: items.filter((i) => i.state === "open").length,
    repos: mergedRepos.size,
    stars: shown(starTotal),
    commits,
  },
};

await writeFile(OUT, JSON.stringify(data, null, 1) + "\n");
console.log(JSON.stringify(data.totals));
