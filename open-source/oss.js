(() => {
  "use strict";

  /* Live open-source stats from the public GitHub API, no token.
     Search allows 10 unauthenticated calls a minute per visitor, so
     results are cached for 15 minutes and the last good copy is shown
     if GitHub rate-limits us. */

  /* both of my GitHub accounts; totals are summed across them */
  const USERS = ["sandeepvijayarao09", "mlzerotoheroyoutube"];
  const API = "https://api.github.com";
  const CACHE_KEY = "oss-stats-v4";
  const CACHE_MS = 15 * 60 * 1000;
  const GITHUB_LIST = "https://github.com/pulls?q=" + encodeURIComponent(
    "is:pr " + USERS.map((u) => `author:${u}`).join(" ") + " " + USERS.map((u) => `-user:${u}`).join(" "));
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const list = document.getElementById("oss-list");
  const updated = document.getElementById("oss-updated");
  const filters = document.getElementById("oss-filters");
  if (!list) return;
  /* the home page shows only the latest few: <ol data-limit="4"> */
  const limit = Number(list.dataset.limit) || Infinity;
  /* the open-source page pages through the list: <ol data-page="10"> */
  const pageSize = Number(list.dataset.page) || Infinity;
  const moreBtn = document.getElementById("oss-more");
  let visible = pageSize;
  let filter = "all";
  let current = null;

  async function get(path) {
    const res = await fetch(API + path, { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) throw new Error(res.status + " " + path);
    return res.json();
  }

  async function load() {
    /* PRs from either account on repos neither account owns */
    const authors = USERS.map((u) => `author:${u}`).join(" ");
    const owners = USERS.map((u) => `-user:${u}`).join(" ");
    const prs = await get(`/search/issues?q=${encodeURIComponent(`is:pr ${authors} ${owners}`)}&sort=created&order=desc&per_page=100`);
    const items = prs.items.map((i) => ({
      repo: i.repository_url.split("/repos/")[1],
      number: i.number,
      title: i.title,
      url: i.html_url,
      created: i.created_at,
      author: i.user.login,
      state: i.pull_request && i.pull_request.merged_at ? "merged" : i.state === "open" ? "open" : "closed",
    }));

    const repoNames = [...new Set(items.map((i) => i.repo))];
    const repos = await Promise.all(
      repoNames.map((r) => get(`/repos/${r}`).then((d) => [r, d.stargazers_count]).catch(() => [r, 0]))
    );
    const stars = Object.fromEntries(repos);

    /* Commits that landed in those upstream repos, so personal projects
       never count. Commit search ignores a second author and caps q at
       256 characters, so query per account and in batches of repos. */
    const batches = [];
    for (const r of repoNames) {
      const last = batches[batches.length - 1];
      if (last && (last.join(" ") + ` repo:${r}`).length < 200) last.push(`repo:${r}`);
      else batches.push([`repo:${r}`]);
    }
    const commitCounts = await Promise.all(USERS.flatMap((u) => batches.map((b) =>
      get(`/search/commits?q=${encodeURIComponent(`author:${u} ${b.join(" ")}`)}&per_page=1`).then((d) => d.total_count))));

    return {
      at: Date.now(),
      items,
      stars,
      totals: {
        merged: items.filter((i) => i.state === "merged").length,
        open: items.filter((i) => i.state === "open").length,
        repos: repoNames.length,
        stars: repos.reduce((s, [, n]) => s + n, 0),
        commits: commitCounts.reduce((s, n) => s + n, 0),
      },
    };
  }

  function readCache() {
    try {
      return JSON.parse(localStorage.getItem(CACHE_KEY));
    } catch {
      return null;
    }
  }

  function writeCache(data) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(data));
    } catch {
      /* private mode or blocked storage: the page still works */
    }
  }

  function fmt(n) {
    return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(n);
  }

  function countTo(el, value) {
    const text = fmt(value);
    if (reduceMotion || value < 2 || value >= 1000) {
      el.textContent = text;
      return;
    }
    const t0 = performance.now();
    function tick(now) {
      const p = Math.min(1, (now - t0) / 900);
      el.textContent = String(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
      else el.textContent = text;
    }
    requestAnimationFrame(tick);
    /* rAF can stall in background tabs; never leave a placeholder */
    setTimeout(() => { el.textContent = text; }, 1000);
  }

  const LABEL = { merged: "Merged", open: "In review", closed: "Closed" };

  function render(data) {
    current = data;
    for (const el of document.querySelectorAll("[data-oss]")) {
      const v = data.totals[el.dataset.oss];
      if (typeof v === "number") countTo(el, v);
    }
    renderList(data);

    const when = new Date(data.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    if (updated) updated.textContent = `Live from the GitHub API. Last refreshed ${when}.`;
  }

  function renderList(data) {
    if (filters) {
      for (const b of filters.querySelectorAll("[data-filter]")) {
        const f = b.dataset.filter;
        const n = f === "all" ? data.items.length : data.items.filter((i) => i.state === f).length;
        b.querySelector(".oss-count").textContent = n;
        b.setAttribute("aria-pressed", String(f === filter));
      }
    }

    const matching = data.items.filter((i) => filter === "all" || i.state === filter).slice(0, limit);
    const shown = matching.slice(0, visible);
    if (moreBtn) {
      const left = matching.length - shown.length;
      moreBtn.hidden = left <= 0;
      moreBtn.textContent = `Show more (${left} more)`;
    }
    list.replaceChildren();
    if (!shown.length) {
      const li = document.createElement("li");
      li.className = "oss-empty";
      li.textContent = data.items.length ? "Nothing in this state right now." : "No upstream pull requests yet.";
      list.append(li);
    }
    for (const pr of shown) {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.className = "oss-pr";
      a.href = pr.url;
      a.target = "_blank";
      a.rel = "noopener";
      a.dataset.state = pr.state;

      const repo = document.createElement("span");
      repo.className = "oss-repo";
      repo.textContent = `${pr.repo} #${pr.number}`;

      const title = document.createElement("span");
      title.className = "oss-title";
      title.textContent = pr.title;

      const meta = document.createElement("span");
      meta.className = "oss-meta";
      const starCount = data.stars[pr.repo];
      const date = new Date(pr.created).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
      meta.textContent = [date, starCount ? `★ ${fmt(starCount)}` : "", `@${pr.author}`].filter(Boolean).join(" · ");

      const pill = document.createElement("span");
      pill.className = "oss-pill";
      pill.textContent = LABEL[pr.state];

      a.append(repo, pill, title, meta);
      li.append(a);
      list.append(li);
    }
  }

  async function init() {
    const cached = readCache();
    if (cached) render(cached);
    if (cached && Date.now() - cached.at < CACHE_MS) return;
    try {
      const fresh = await load();
      writeCache(fresh);
      render(fresh);
    } catch (err) {
      if (!cached) {
        list.replaceChildren();
        const li = document.createElement("li");
        li.className = "oss-empty";
        li.innerHTML = 'GitHub is rate-limiting this page right now. <a href="' + GITHUB_LIST + '" target="_blank" rel="noopener">See the list on GitHub</a>.';
        list.append(li);
      }
    }
  }

  if (filters) {
    filters.addEventListener("click", (e) => {
      const b = e.target.closest("[data-filter]");
      if (!b || !current) return;
      filter = b.dataset.filter;
      visible = pageSize;
      renderList(current);
    });
  }

  if (moreBtn) {
    moreBtn.addEventListener("click", () => {
      if (!current) return;
      const first = list.children.length;
      visible += pageSize;
      renderList(current);
      /* move focus to the first new item for keyboard users */
      const next = list.children[first] && list.children[first].querySelector("a");
      if (next) next.focus({ preventScroll: true });
    });
  }

  init();
})();
