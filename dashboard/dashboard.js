(() => {
  "use strict";

  /* The dashboard reads the same stats.json as the open-source page, which
     .github/workflows/oss-stats.yml rebuilds from the GitHub API every hour. */
  const STATS_URL = "/open-source/stats.json";
  const START = "2026-11-01"; /* the heatmap and weekly chart begin here */
  const TARGET = 10; /* merged PRs a week */
  const HEAT_DAYS = 120; /* the heatmap shows at most this many days */

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const fmt = (n) => n.toLocaleString("en-US");
  const day = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const md = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const by = (k, a) => a.reduce((m, x) => ((m[x[k]] ??= []).push(x), m), {});
  const list = (a) => a.join(", ").replace(/, ([^,]*)$/, " and $1");

  const ECO = [
    ["Apple", /^(apple|swiftlang|ml-explore)\//],
    ["Google & A2A", /^(google|googleapis|google-ai-edge|tensorflow|keras-team|a2aproject)\//],
    ["NVIDIA", /^(NVIDIA|NVIDIA-NeMo|NVIDIA-AI-Blueprints|kai-scheduler|dsx-ai-factory|ai-dynamo)\//],
    ["Microsoft", /^microsoft\//],
    ["Other", /./],
  ];
  const eco = (r) => ECO.find((e) => e[1].test(r))[0];
  const ORDER = ["merged", "open", "draft", "closed"];
  const CLS = { merged: "m", open: "o", draft: "d", closed: "x" };

  /* tables stack into label/value rows on phones; each cell needs its header */
  function labelCells(table) {
    const heads = [...table.tHead.rows[0].cells].map((c) => c.textContent);
    for (const row of table.tBodies[0].rows) [...row.cells].forEach((c, i) => (c.dataset.l = heads[i] || ""));
  }

  function render(data) {
    const P = data.items.map((i) => ({
      repo: i.repo,
      num: i.number,
      title: i.title,
      url: i.url,
      st: i.state === "open" && i.draft ? "draft" : i.state,
      op: i.created.slice(0, 10),
      res: i.closed ? i.closed.slice(0, 10) : "",
      a: i.additions || 0,
      d: i.deletions || 0,
      ac: i.author,
      eco: eco(i.repo),
    }));
    const issues = data.issues || [];
    const TODAY = iso(new Date(data.at));

    const merged = P.filter((p) => p.st === "merged");
    const open = P.filter((p) => p.st === "open" || p.st === "draft");
    const closed = P.filter((p) => p.st === "closed");
    const repos = new Set(P.map((p) => p.repo));
    const dts = merged.map((p) => (day(p.res) - day(p.op)) / 864e5).sort((a, b) => a - b);
    const med = dts.length ? dts[Math.floor(dts.length / 2)] : 0;
    const rate = Math.round((merged.length / Math.max(1, merged.length + closed.length)) * 100);
    const adds = merged.reduce((s, p) => s + p.a, 0);
    const dels = merged.reduce((s, p) => s + p.d, 0);

    /* headline */
    const rm = merged.filter((p) => p.res >= START);
    const ecoM = Object.entries(by("eco", rm.filter((p) => p.eco !== "Other")))
      .sort((a, b) => b[1].length - a[1].length).map((e) => e[0]);
    $("dash-h1").textContent = `${rm.length} pull requests merged upstream since November`;
    $("dash-sub").textContent = `Across ${new Set(rm.map((p) => p.repo)).size} projects, led by ${list(ecoM.slice(0, 3))}. Another ${open.length} are open and waiting on review, and ${rate}% of every PR that got a decision was merged.`;
    $("dash-figs").innerHTML = [
      [merged.length, "merged"],
      [open.length, "open now"],
      [`${rate}%`, "merge rate"],
      [`${med}d`, "median time to merge"],
      [`+${fmt(adds)}`, `lines merged (−${fmt(dels)})`],
      [repos.size, "repositories"],
      [issues.length, "issues filed"],
    ].map(([b, s]) => `<div class="stat"><span class="stat-num">${esc(b)}</span><span class="stat-label">${esc(s)}</span></div>`).join("");

    /* heatmap */
    const first = new Date(Math.max(day(START), day(TODAY) - (HEAT_DAYS - 1) * 864e5));
    const days = [];
    for (const d = new Date(first); iso(d) <= TODAY; d.setDate(d.getDate() + 1)) days.push(iso(d));
    const hm = $("hm");
    hm.style.setProperty("--n", days.length);
    const lvl = (n) => (n === 0 ? "" : n === 1 ? "h1" : n === 2 ? "h2" : n < 5 ? "h3" : "h4");
    const drawHM = (mode) => {
      const key = mode === "open" ? "op" : "res";
      const src = mode === "open" ? P : merged;
      const verb = mode === "open" ? "opened" : "merged";
      const rows = ECO.map((e) => e[0]).filter((n) => src.some((p) => p.eco === n));
      let h = "";
      for (const r of rows) {
        h += `<span class="lab">${esc(r)}</span>`;
        for (const d of days) {
          const ps = src.filter((p) => p.eco === r && p[key] === d);
          const names = ps.length ? ": " + ps.map((p) => p.repo.split("/")[1] + "#" + p.num).join(", ") : "";
          h += `<i class="${lvl(ps.length)}" title="${esc(`${md(day(d))} · ${ps.length} ${verb}${names}`)}"></i>`;
        }
      }
      /* one label a week, so neighbouring labels never collide */
      h += "<span></span>" + days.map((d, i) =>
        `<span class="ax">${i % 7 === 0 && i < days.length - 3 ? esc(md(day(d))) : ""}</span>`).join("");
      hm.innerHTML = h;
      const busiest = Object.entries(by(key, src.filter((p) => p[key] >= days[0])))
        .sort((a, b) => b[1].length - a[1].length)[0];
      const early = src.filter((p) => p[key] && p[key] < days[0]).length;
      $("hmnote").textContent =
        (busiest ? `Busiest day: ${md(day(busiest[0]))}, ${busiest[1].length} PRs ${verb}. ` : "") +
        (early ? `${early} earlier ${early === 1 ? "PR" : "PRs"} not shown. ` : "") +
        "Hover a cell for the PRs.";
      $("hm-open").setAttribute("aria-pressed", String(mode === "open"));
      $("hm-merged").setAttribute("aria-pressed", String(mode !== "open"));
    };
    $("hm-open").onclick = () => drawHM("open");
    $("hm-merged").onclick = () => drawHM("merged");
    drawHM("open");

    /* weekly merges */
    const mon = (s) => { const d = day(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };
    const weeks = [];
    for (const d = day(mon(START)); iso(d) <= TODAY; d.setDate(d.getDate() + 7)) weeks.push(iso(d));
    const shownWeeks = weeks.slice(-12);
    const wc = shownWeeks.map((w) => merged.filter((p) => p.res && mon(p.res) === w).length);
    const top = Math.max(TARGET + 2, ...wc);
    $("wk").innerHTML =
      `<span class="tgt" style="bottom:${(TARGET / top) * 100}%"><span>target ${TARGET}</span></span>` +
      wc.map((c, i) => `<div title="${esc(`Week of ${md(day(shownWeeks[i]))}: ${c} merged`)}"><em>${c}</em><span class="bar${c >= TARGET ? " hit" : ""}" style="height:${(c / top) * 100}%"></span></div>`).join("");
    $("wkl").innerHTML = shownWeeks.map((w) => `<span>${esc(md(day(w)))}</span>`).join("");

    /* ecosystems */
    const mix = (a) => ORDER.map((s) => {
      const n = a.filter((p) => p.st === s).length;
      return n ? `<i class="${CLS[s]}" style="width:${(n / a.length) * 100}%" title="${n} ${s}"></i>` : "";
    }).join("");
    const E = Object.entries(by("eco", P)).sort((a, b) => b[1].length - a[1].length);
    const emax = E[0][1].length;
    $("eco").innerHTML = E.map(([n, a]) => `<div class="dash-row"><span class="nm">${esc(n)}</span><div class="dash-mix" style="width:${(a.length / emax) * 100}%">${mix(a)}</div><b>${a.length}</b></div>`).join("");
    $("fe").innerHTML += E.map(([n]) => `<option>${esc(n)}</option>`).join("");

    /* repositories */
    const stars = data.stars || {};
    const langs = data.languages || {};
    const R = Object.entries(by("repo", P)).map(([r, a]) => ({
      r, a,
      m: a.filter((p) => p.st === "merged").length,
      o: a.filter((p) => p.st === "open" || p.st === "draft").length,
      x: a.filter((p) => p.st === "closed").length,
      s: stars[r] || 0,
      l: langs[r] || "",
    })).sort((a, b) => b.m - a.m || b.a.length - a.a.length || b.s - a.s);
    const rmax = Math.max(...R.map((x) => x.a.length));
    $("repos").tBodies[0].innerHTML = R.map((x) => `<tr><td><a href="https://github.com/${esc(x.r)}/pulls" target="_blank" rel="noopener">${esc(x.r)}</a></td><td class="dim">${esc(x.l || "—")}</td><td class="n">${fmt(x.s)}</td><td class="n">${x.m || ""}</td><td class="n">${x.o || ""}</td><td class="n">${x.x || ""}</td><td><div class="dash-mix" style="width:${(x.a.length / rmax) * 100}%">${mix(x.a)}</div></td></tr>`).join("");
    labelCells($("repos"));

    /* languages: shades of the one accent, then greys */
    const LC = ["var(--accent)", "rgba(var(--accent-rgb),.72)", "rgba(var(--accent-rgb),.5)", "rgba(var(--accent-rgb),.32)",
      "rgba(var(--muted-rgb),.9)", "rgba(var(--muted-rgb),.65)", "rgba(var(--muted-rgb),.42)", "rgba(var(--muted-rgb),.25)"];
    const L = Object.entries(by("l", R.flatMap((x) => x.a.map(() => ({ l: x.l || "Other" })))))
      .sort((a, b) => b[1].length - a[1].length);
    $("lang").innerHTML = L.map(([n, a], i) => `<i style="width:${(a.length / P.length) * 100}%;background:${LC[i % LC.length]}" title="${esc(n)}: ${a.length}"></i>`).join("");
    $("ll").innerHTML = L.map(([n, a], i) => `<span style="--c:${LC[i % LC.length]}">${esc(n)} ${a.length}</span>`).join("");

    /* every pull request */
    const accounts = [...new Set(P.map((p) => p.ac))];
    const drawPR = () => {
      const q = $("q").value.trim().toLowerCase();
      const s = $("fs").value, e = $("fe").value, ac = $("fa").value;
      const rows = P.filter((p) => (!s || p.st === s) && (!e || p.eco === e) && (!ac || p.ac === ac) &&
        (!q || (p.title + " " + p.repo).toLowerCase().includes(q)));
      $("pcnt").textContent = `${rows.length} of ${P.length} pull requests`;
      $("prs").tBodies[0].innerHTML = rows.map((p) => `<tr><td><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.repo)}#${p.num}</a></td><td>${esc(p.title)}</td><td class="dim">${esc(p.ac)}</td><td><span class="dash-pill ${p.st}">${esc(p.st)}</span></td><td class="dim">${esc(md(day(p.op)))}</td><td class="dim">${p.res && p.st !== "open" && p.st !== "draft" ? esc(md(day(p.res))) : ""}</td><td class="n"><span class="add">+${fmt(p.a)}</span> <span class="del">−${fmt(p.d)}</span></td></tr>`).join("");
      labelCells($("prs"));
    };
    $("fa").innerHTML += accounts.map((a) => `<option value="${esc(a)}">${esc(a)} (${P.filter((p) => p.ac === a).length})</option>`).join("");
    for (const id of ["q", "fs", "fe", "fa"]) $(id).addEventListener("input", drawPR);
    drawPR();

    /* issues */
    $("iss").tBodies[0].innerHTML = issues.map((i) => `<tr><td><a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.repo)}#${i.number}</a></td><td>${esc(i.title)}</td><td class="dim">${esc(i.author)}</td><td><span class="dash-pill ${i.state === "open" ? "open" : "merged"}">${esc(i.state)}</span></td><td class="dim">${esc(md(day(i.created.slice(0, 10))))}</td></tr>`).join("");
    labelCells($("iss"));

    const when = new Date(data.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    $("foot").innerHTML = `Source: GitHub pull requests and issues authored by ${list(accounts.map((a) => `<a href="https://github.com/${esc(a)}" target="_blank" rel="noopener">${esc(a)}</a>`))} on repositories neither account owns, with sizes and merge dates from the GitHub API. Refreshed hourly; last updated ${esc(when)}. A PR counts as merged when GitHub records a merge; work a maintainer landed with their own commit shows as closed.`;
  }

  fetch(STATS_URL, { cache: "no-cache" })
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
    .then(render)
    .catch(() => {
      $("dash-sub").innerHTML = 'The dashboard could not load its data. <a href="https://github.com/sandeepvijayarao09">See the work on GitHub</a>.';
    });
})();
