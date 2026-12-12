(() => {
  "use strict";

  /* Open-source stats, built hourly by .github/workflows/oss-stats.yml into
     /open-source/stats.json. Fetching GitHub from the browser ran into the
     unauthenticated rate limit (10 searches a minute) on every load. */

  /* both of my GitHub accounts, for the fallback link */
  const USERS = ["sandeepvijayarao09", "mlzerotoheroyoutube"];
  const STATS_URL = "/open-source/stats.json";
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

  async function load() {
    const res = await fetch(STATS_URL, { cache: "no-cache" });
    if (!res.ok) throw new Error(res.status + " " + STATS_URL);
    return res.json();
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
    if (updated) updated.textContent = `From the GitHub API, checked hourly. Last changed ${when}.`;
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
    try {
      render(await load());
    } catch (err) {
      list.replaceChildren();
      const li = document.createElement("li");
      li.className = "oss-empty";
      li.innerHTML = 'Couldn\'t load the list right now. <a href="' + GITHUB_LIST + '" target="_blank" rel="noopener">See it on GitHub</a>.';
      list.append(li);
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
