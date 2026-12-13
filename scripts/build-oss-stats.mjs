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
}));

const repoNames = [...new Set(items.map((i) => i.repo))];
/* Repos where a maintainer merged at least one PR. The headline repo and star
   totals count only these, so an open or closed PR never inflates them. */
const mergedRepos = new Set(items.filter((i) => i.state === "merged").map((i) => i.repo));
/* Stars are rounded to what the page shows ("17k"), so the hourly job only
   commits when a visible number changes, not on every new star. */
const shown = (n) => (n < 1000 ? n : n < 10000 ? Math.round(n / 100) * 100 : Math.round(n / 1000) * 1000);
const stars = {};
let starTotal = 0;
for (const r of repoNames) {
  const n = await get(`/repos/${r}`).then((d) => d.stargazers_count).catch(() => 0);
  stars[r] = shown(n);
  if (mergedRepos.has(r)) starTotal += n;
}

const data = {
  at: Date.now(),
  items,
  stars,
  totals: {
    merged: items.filter((i) => i.state === "merged").length,
    open: items.filter((i) => i.state === "open").length,
    repos: mergedRepos.size,
    stars: shown(starTotal),
  },
};

await writeFile(OUT, JSON.stringify(data, null, 1) + "\n");
console.log(JSON.stringify(data.totals));
