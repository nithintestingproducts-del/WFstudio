/* MCP Self-serve Studio prototype. Static, hash-routed, no build step.
   Screens follow Figma PCVHKtjMmCmUmjF47wMhfi, page "Virtual MCP - V3", frames U1.1 to U6.13.
   Rule from Nithin: create flows open as full pages; viewing or editing details opens the right rail. */
(function () {
  "use strict";
  var S = window.STUDIO;
  var ICONS = window.ICONS;
  var KEY = "mcp-studio-v3";
  var WKEY = "mcp-studio-wizard-v3";
  var PAGE_SIZE = 6;
  var SEED = S.seed();

  var state = load(localStorage, KEY, function (v) { return v && v.tools && v.servers; }) || S.seed();
  if (state.persona == null) state.persona = 0;
  var wiz = load(sessionStorage, WKEY, function (v) { return v && "tool" in v; }) || { tool: null, server: null };
  var ui = { toast: null, menu: false, q: "", status: "all", page: 1, sq: "", sstatus: "all", tq: "", sreject: null, draft: null, inputDraft: null, request: null, reject: null, serverDraft: null, roleDraft: null };
  var toastTimer = null;

  function load(store, key, ok) {
    try { var raw = store.getItem(key); if (raw) { var v = JSON.parse(raw); if (ok(v)) return v; } } catch (e) { /* use seed */ }
    return null;
  }
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); sessionStorage.setItem(WKEY, JSON.stringify(wiz)); } catch (e) { /* ignore */ }
  }

  /* ---------- small helpers ---------- */
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function ico(name) { return ICONS[name] || ""; }
  function tag(text, color) { return '<span class="tag tag-' + color + '">' + esc(text) + "</span>"; }
  function persona() { return S.PERSONAS[state.persona]; }
  function me() { return persona().name; }
  function toolById(id) { return state.tools.filter(function (t) { return t.id === id; })[0] || null; }
  function serverById(id) { return state.servers.filter(function (s) { return s.id === id; })[0] || null; }
  function serversUsing(id) { return state.servers.filter(function (s) { return s.toolIds.indexOf(id) !== -1; }); }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }
  function clone(v) { return S.clone(v); }
  function productName(id) { var p = S.PRODUCTS.filter(function (x) { return x.id === id; })[0]; return p ? p.name : id; }
  function planName(id) { var p = S.PLANS.filter(function (x) { return x.id === id; })[0]; return p ? p.name : id; }
  function listPhrase(items) {
    if (items.length <= 1) return items.join("");
    return items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
  }

  var HINT = { read: ["Read", "blue"], write: ["Write", "orange"], delete: ["Delete", "red"] };
  var ACCESS = { internal: "Internal", external: "External", both: "Internal + external" };
  var STATUS = { production: ["Production", "green"], staging: ["Staging", "blue"], validated: ["Validated", "white"], draft: ["Draft", "grey"], deprecated: ["Deprecated", "red"] };
  var SERVER_STATUS = { published: ["Published", "green"], waiting: ["Waiting for approval", "orange"], draft: ["Draft", "grey"] };
  var IN_LABEL = { path: "From path", query: "Query", body: "Body" };

  function hintTag(s) { var h = HINT[s] || HINT.read; return tag(h[0], h[1]); }
  function statusTag(s) { var x = STATUS[s] || [s, "grey"]; return tag(x[0], x[1]); }
  function serverStatusTag(s) { var x = SERVER_STATUS[s] || [s, "grey"]; return tag(x[0], x[1]); }
  function methodTag(m) { var c = { GET: "blue", POST: "green", PUT: "orange", PATCH: "orange", DELETE: "red" }[m] || "grey"; return tag(m, c); }
  function usedLabel(id) { var n = serversUsing(id).length; return n ? plural(n, "server", "servers") : "Not used yet"; }
  function endpointOf(server) { return "mcp.freshworks.com/v/" + server.id; }
  function slug(name) { return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48); }

  function readiness(t) {
    var desc = (t.description || "").trim();
    var hintLabel = HINT[t.safety] ? HINT[t.safety][0] : "";
    var checks = [
      { label: "Tool ID follows verbNoun format", pass: /^[a-z]+[A-Z][A-Za-z0-9]*$/.test(t.id || "") },
      { label: "Description is 40 or more characters", pass: desc.length >= 40 },
      { label: "Every required input has a description", pass: (t.inputs || []).every(function (i) { return !i.required || (i.description || "").trim().length > 0; }) },
      { label: "Safety hint is set" + (hintLabel ? " (" + hintLabel + ")" : ""), pass: !!HINT[t.safety] }
    ];
    var passed = checks.filter(function (c) { return c.pass; }).length;
    return { checks: checks, passed: passed, ok: passed === checks.length };
  }
  function annotation(safety) {
    return safety === "delete" ? "destructiveHint = true" : safety === "read" ? "readOnlyHint = true" : "readOnlyHint = false";
  }
  function shortDesc(d) {
    d = (d || "").trim();
    if (!d) return "(missing)";
    var first = d.split(". ")[0];
    var last = d.split(". ").slice(-1)[0];
    if (d.length <= 90) return d;
    return first + "… " + last.replace(/ with their IDs and subjects\.?$/, ".");
  }

  /* ---------- routing ---------- */
  function route() {
    var raw = (location.hash || "#/tools").replace(/^#/, "");
    var bits = raw.split("?");
    var params = {};
    new URLSearchParams(bits[1] || "").forEach(function (v, k) { params[k] = v; });
    return { parts: bits[0].split("/").filter(Boolean), params: params };
  }
  function hrefWith(changes) {
    var r = route();
    var p = Object.assign({}, r.params, changes);
    var qs = Object.keys(p).filter(function (k) { return p[k] != null && p[k] !== ""; }).map(function (k) { return k + "=" + encodeURIComponent(p[k]); }).join("&");
    return "#/" + r.parts.join("/") + (qs ? "?" + qs : "");
  }
  function go(href) { if (location.hash === href) render(); else location.hash = href; }

  /* ---------- shell ---------- */
  function railItem(file, label, active, submenu) {
    return '<a class="nav-item' + (active ? " is-active" : "") + '" href="#/tools" title="' + esc(label) + '" aria-label="' + esc(label) + '"><img src="icons/' + file + '" alt="">' +
      (submenu ? '<img class="nav-more" src="icons/nav-more-vertical.svg" alt="">' : "") + "</a>";
  }
  function crumbs(items) {
    var sep = '<img class="crumb-sep" src="icons/top-chevron-right.svg" alt="">';
    var html = '<a class="crumb link" href="#/tools">Admin</a>';
    items.forEach(function (it, i) {
      html += sep + (it.href && i < items.length - 1 ? '<a class="crumb link" href="' + it.href + '">' + esc(it.label) + "</a>" : '<span class="crumb">' + esc(it.label) + "</span>");
    });
    return '<nav class="crumbs" aria-label="Breadcrumb">' + html + "</nav>";
  }
  function shell(view) {
    var nav = [
      ["nav-ai-insights.svg", "AI Insights & Reporting", true], ["nav-dashboard.svg", "Dashboard", false], ["nav-tickets.svg", "Tickets", true],
      ["nav-employee-journey.svg", "Employee Journeys", true], ["nav-problems.svg", "Problems", false], ["nav-changes.svg", "Changes", false],
      ["nav-releases.svg", "Releases", false], ["nav-tasks.svg", "Tasks", false], ["nav-it-operations.svg", "IT Operations", true],
      ["nav-assets.svg", "Assets", true], ["nav-projects.svg", "Projects", true], ["nav-workload.svg", "Workload", false],
      ["nav-solution.svg", "Solutions", true], ["nav-analytics.svg", "Reporting", true]
    ].map(function (n) { return railItem(n[0], n[1], false, n[2]); }).join("") + railItem("nav-settings-selected.svg", "Admin", true, false);
    var rail = '<aside class="rail"><div class="rail-logo"><img src="icons/logo-freshservice-mark.svg" width="32" height="32" alt="Freshservice"></div><nav class="rail-menu" aria-label="Product">' + nav +
      '</nav><div class="rail-foot"><div class="rail-rule"></div>' + railItem("nav-apps-placeholder.svg", "Apps", false, false) + railItem("nav-switcher.svg", "Freshworks switcher", false, false) +
      '</div></aside><span class="rail-knob" aria-hidden="true"><img src="icons/nav-expand-collapse-button.svg" alt=""></span>';
    var top = '<header class="topbar"><div class="top-left"><img src="icons/top-menu.svg" alt="">' + crumbs(view.crumbs) + '</div><div class="top-right">' +
      '<label class="global-search"><img src="icons/top-search.svg" alt=""><input placeholder="Search" aria-label="Search Freshservice"><span class="kbd">/</span></label>' +
      '<a class="btn btn-secondary" href="#/tools/new/source?fresh=1"><img src="icons/top-circle-plus.svg" alt="">Create</a>' +
      '<div class="top-icons"><img src="icons/top-help.svg" alt="Help"><span class="bell"><img src="icons/top-notification.svg" alt="Notifications"><span class="dot"></span></span><img src="icons/top-marketplace.svg" alt="Marketplace"></div>' +
      '<button type="button" class="avatar-btn" data-act="persona" title="Signed in as ' + esc(me()) + ' (' + esc(persona().role) + '). Click to switch to ' + esc(S.PERSONAS[(state.persona + 1) % S.PERSONAS.length].name) + '."><img class="avatar" src="avatar.png" alt="' + esc(me()) + '"></button></div></header>';
    var foot = view.footer ? '<div class="panel-foot"><span class="foot-note">' + (view.footer.note || "") + '</span><div class="foot-actions">' + view.footer.actions + "</div></div>" : "";
    return '<div class="app">' + rail + '<div class="workspace">' + top + '<main class="panel" id="content"><div class="panel-body">' + view.body + "</div>" + foot + "</main></div></div>" +
      (view.rail || "") + toastHtml();
  }
  function toastHtml() {
    var t = ui.toast;
    if (!t) return "";
    return '<div class="toast' + (t.kind === "info" ? " is-info" : "") + '" role="status"><div class="toast-strip"></div><div class="toast-body">' + ico(t.kind === "info" ? "CircleInfo" : "CircleCheck") +
      '<div class="toast-text"><span class="strong">' + esc(t.title) + "</span>" + (t.text ? '<span class="caption">' + esc(t.text) + "</span>" : "") + (t.link ? '<a href="' + t.link.href + '" data-act="toast-close">' + esc(t.link.label) + "</a>" : "") +
      '</div><button type="button" class="icon-btn" data-act="toast-close" aria-label="Dismiss">' + ico("CrossSmall") + "</button></div></div>";
  }
  function toast(t) {
    ui.toast = t;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { ui.toast = null; render(); }, 6000);
  }

  /* ---------- shared components ---------- */
  function inline(kind, html, extra) {
    var icon = { info: "CircleInfo", error: "CircleError", warning: "Warning", success: "CircleCheck" }[kind];
    return '<div class="inline inline-' + kind + '" role="' + (kind === "error" ? "alert" : "status") + '"><span class="inline-ico">' + ico(icon) + '</span><div class="inline-body"><p>' + html + "</p>" + (extra || "") + "</div></div>";
  }
  function tabs(list, current, attr) {
    return '<div class="tabs" role="tablist">' + list.map(function (t) {
      var on = t.id === current;
      return t.href
        ? '<a class="tab' + (on ? " is-active" : "") + '" role="tab" aria-selected="' + on + '" href="' + t.href + '">' + esc(t.label) + "</a>"
        : '<button type="button" class="tab' + (on ? " is-active" : "") + '" role="tab" aria-selected="' + on + '" ' + attr + '="' + t.id + '">' + esc(t.label) + "</button>";
    }).join("") + "</div>";
  }
  function stepper(steps, current, hrefFor) {
    var idx = steps.map(function (s) { return s.id; }).indexOf(current);
    return '<ol class="stepper" aria-label="Progress">' + steps.map(function (s, i) {
      var cls = i < idx ? "is-done" : i === idx ? "is-current" : "";
      var inner = '<span class="step-dot">' + (i < idx ? ico("Check") : i + 1) + '</span><span class="step-label">' + esc(s.label) + "</span>";
      var item = i < idx && hrefFor ? '<a class="step ' + cls + '" href="' + hrefFor(s.id) + '">' + inner + "</a>" : '<span class="step ' + cls + '"' + (i === idx ? ' aria-current="step"' : "") + ">" + inner + "</span>";
      return "<li>" + item + "</li>" + (i < steps.length - 1 ? '<li aria-hidden="true" class="step-sep">' + ico("ChevronRight") + "</li>" : "");
    }).join("") + "</ol>";
  }
  function kpis(cards) {
    return '<div class="kpis">' + cards.map(function (c) {
      return '<div class="kpi"><span class="kpi-label">' + esc(c[0]) + '</span><span class="kpi-value">' + esc(c[1]) + '</span><span class="kpi-sub">' + esc(c[2]) + "</span></div>";
    }).join("") + "</div>";
  }
  function field(label, control, help, error) {
    return '<label class="field"><span class="field-label">' + esc(label) + "</span>" + control + (error ? '<span class="field-help is-error">' + esc(error) + "</span>" : help ? '<span class="field-help">' + help + "</span>" : "") + "</label>";
  }
  function input(model, value, opts) {
    opts = opts || {};
    return '<input class="control' + (opts.error ? " is-error" : "") + (opts.locked ? " is-locked" : "") + '" id="f-' + model.replace(/\W/g, "-") + '" data-model="' + model + '" value="' + esc(value) + '"' +
      (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : "") + (opts.locked ? " readonly" : "") + (opts.disabled ? " disabled" : "") + ">";
  }
  function textarea(model, value, opts) {
    opts = opts || {};
    return '<textarea class="control" rows="' + (opts.rows || 3) + '" id="f-' + model.replace(/\W/g, "-") + '" data-model="' + model + '"' + (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : "") + ">" + esc(value) + "</textarea>";
  }
  function select(model, value, options) {
    return '<select class="control" id="f-' + model.replace(/\W/g, "-") + '" data-model="' + model + '">' + options.map(function (o) {
      var v = typeof o === "string" ? o : o.value, l = typeof o === "string" ? o : o.label;
      return '<option value="' + esc(v) + '"' + (String(v) === String(value) ? " selected" : "") + ">" + esc(l) + "</option>";
    }).join("") + "</select>";
  }
  function checkbox(attrs, checked, label, sub, disabled) {
    return '<label class="check"><input type="checkbox" ' + attrs + (checked ? " checked" : "") + (disabled ? " disabled" : "") + "><span>" + esc(label) + (sub ? '<span class="check-sub">' + esc(sub) + "</span>" : "") + "</span></label>";
  }
  function choice(on, act, value, iconName, title, desc, disabled) {
    return '<button type="button" class="choice' + (on ? " is-on" : "") + '" data-act="' + act + '" data-value="' + value + '" role="radio" aria-checked="' + on + '"' + (disabled ? " disabled" : "") + '><span class="choice-head"><span class="choice-ico">' + ico(iconName) +
      '</span><span class="radio" aria-hidden="true"></span></span><span class="choice-text"><span class="choice-title">' + esc(title) + '</span><span class="choice-desc">' + esc(desc) + "</span></span></button>";
  }
  function btn(label, opts) {
    opts = opts || {};
    var cls = "btn btn-" + (opts.kind || "secondary");
    var inner = (opts.icon ? ico(opts.icon) : "") + esc(label);
    if (opts.href && !opts.disabled) return '<a class="' + cls + '" href="' + opts.href + '">' + inner + "</a>";
    return '<button type="button" class="' + cls + '"' + (opts.act ? ' data-act="' + opts.act + '"' : "") + (opts.data || "") + (opts.disabled ? " disabled" : "") + ">" + inner + "</button>";
  }
  function preview(t) {
    return '<div class="section"><h3 class="section-title">How AI clients see this tool</h3><div class="preview"><span>name: ' + esc(t.id) + "</span><span>description: " + esc(shortDesc(t.description)) + "</span><span>annotations: " + esc(annotation(t.safety)) + "</span></div></div>";
  }
  function railShell(opts) {
    return '<div class="backdrop" data-act="rail-close"></div><aside class="rail-panel" role="dialog" aria-modal="true" aria-labelledby="rail-title"><button type="button" class="rail-close" data-act="rail-close" aria-label="Close panel">' + ico("CrossSmall") +
      '</button><div class="rail-body">' + opts.body + '</div><div class="rail-foot">' + (opts.note ? '<span class="foot-note">' + opts.note + "</span>" : "") + opts.footer + "</div></aside>";
  }
  function railHead(title, meta, tagsHtml) {
    return '<div class="rail-head"><h2 class="rail-title" id="rail-title">' + esc(title) + "</h2>" + (meta ? '<p class="rail-meta">' + esc(meta) + "</p>" : "") + (tagsHtml ? '<div class="tags">' + tagsHtml + "</div>" : "") + "</div>";
  }

  /* =====================================================================
     Tools tab (U1.1 to U1.3) with the tool details rail (U1.4, U4.4, U5.x)
     ===================================================================== */
  function studioHead(tab) {
    return '<div class="page-head"><h1 class="page-title">MCP Self-serve Studio</h1><p class="page-sub">Register APIs as MCP tools, then bundle them into virtual MCP servers for Freshworks AI agents and customers.</p></div>' +
      tabs([{ id: "tools", label: "Tools", href: "#/tools" }, { id: "servers", label: "Virtual MCP servers", href: "#/servers" }], tab);
  }
  function toolKpis() {
    var seedProd = SEED.tools.filter(function (t) { return t.status === "production"; });
    var prod = state.tools.filter(function (t) { return t.status === "production"; });
    function delta(filter) { return prod.filter(filter).length - seedProd.filter(filter).length; }
    var total = S.BASE.tools + state.createdIds.length;
    var p = S.BASE.production + delta(function () { return true; });
    var i = S.BASE.internal + delta(function (t) { return t.access !== "external"; });
    var x = S.BASE.public + delta(function (t) { return t.access !== "internal"; });
    function pct(n) { return Math.round((n / total) * 100) + "% of " + total + " tools"; }
    return kpis([["Total tools", total, "All tools in the studio"], ["In production", p, pct(p)], ["Available to internal servers", i, pct(i)], ["Available to public servers", x, pct(x)]]);
  }
  function orderedTools() {
    var created = state.createdIds.slice().reverse().map(toolById).filter(Boolean);
    var rest = state.tools.filter(function (t) { return state.createdIds.indexOf(t.id) === -1; });
    return created.concat(rest);
  }
  function sortHead(label) { return '<th scope="col"><div class="th"><span>' + label + '</span><img src="icons/ui-sorting.svg" alt=""></div></th>'; }
  function pager(page, pages) {
    if (pages <= 1) return '<div class="pager"><button type="button" class="pg-arrow" disabled aria-label="Previous page">' + ico("ChevronLeft") + '</button><button type="button" class="is-current" aria-current="page">1</button><button type="button" class="pg-arrow" disabled aria-label="Next page">' + ico("ChevronRight") + "</button></div>";
    var html = '<div class="pager"><button type="button" class="pg-arrow" data-act="page" data-page="' + (page - 1) + '"' + (page === 1 ? " disabled" : "") + ' aria-label="Previous page">' + ico("ChevronLeft") + "</button>";
    for (var n = 1; n <= pages; n++) html += '<button type="button" data-act="page" data-page="' + n + '"' + (n === page ? ' class="is-current" aria-current="page"' : "") + ">" + n + "</button>";
    return html + '<button type="button" class="pg-arrow" data-act="page" data-page="' + (page + 1) + '"' + (page === pages ? " disabled" : "") + ' aria-label="Next page">' + ico("ChevronRight") + "</button></div>";
  }
  function filterMenu() {
    var opts = [["all", "All statuses"], ["production", "Production"], ["staging", "Staging"], ["validated", "Validated"], ["draft", "Draft"], ["deprecated", "Deprecated"]];
    return '<div class="menu" role="menu"><div class="menu-label">Status</div>' + opts.map(function (o) {
      return '<button type="button" class="menu-item' + (ui.status === o[0] ? " is-on" : "") + '" role="menuitemradio" aria-checked="' + (ui.status === o[0]) + '" data-act="filter" data-value="' + o[0] + '"><span>' + o[1] + "</span>" + (ui.status === o[0] ? ico("Check") : "") + "</button>";
    }).join("") + "</div>";
  }

  function viewTools(params) {
    var q = ui.q.trim().toLowerCase();
    var rows = orderedTools().filter(function (t) {
      if (ui.status !== "all" && t.status !== ui.status) return false;
      if (!q) return true;
      return [t.name, t.id, t.owner, t.module, t.path, t.method + " " + t.path].join(" ").toLowerCase().indexOf(q) !== -1;
    });
    var exact = q ? state.tools.filter(function (t) { return (t.method + " " + t.path).toLowerCase() === q; })[0] : null;
    var pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    ui.page = Math.min(ui.page, pages);
    var shown = rows.slice((ui.page - 1) * PAGE_SIZE, ui.page * PAGE_SIZE);
    var body = studioHead("tools") + toolKpis();
    if (exact) body += inline("info", "A tool for " + esc(exact.method + " " + exact.path) + " already exists: " + esc(exact.name) + " (" + esc(exact.id) + "). Open it instead of adding the same endpoint again.", btn("Open " + exact.name, { kind: "link", href: "#/tools?tool=" + exact.id }));
    var filterCount = ui.status !== "all" ? 1 : 0;
    body += '<div class="table-card"><div class="table-toolbar"><label class="search">' + ico("Search") + '<input id="f-q" data-model="q" placeholder="Search by tool name, ID, owner or endpoint" aria-label="Search tools" value="' + esc(ui.q) + '"></label>' +
      '<div class="table-actions"><button type="button" class="btn btn-secondary" data-act="menu" aria-haspopup="menu" aria-expanded="' + ui.menu + '">' + ico("filter") + "Filter" + (filterCount ? " (" + filterCount + ")" : "") + ico("chevdown") + "</button>" +
      (ui.menu ? filterMenu() : "") + btn("Add tool", { kind: "primary", icon: "circleplus", href: "#/tools/new/source?fresh=1" }) + "</div></div>";
    if (!rows.length) {
      body += '<div class="empty"><img src="icons/ui/empty-not-found.svg" alt=""><h2 class="title-16">No tools match these filters</h2><p>Try a different search or clear the filters. If the tool doesn\'t exist yet, you can add it.</p>' + btn("Clear filters", { act: "clear-filters" }) + "</div>";
    } else {
      body += '<table class="dt"><colgroup><col style="width:26%"><col style="width:11%"><col style="width:13%"><col style="width:13%"><col style="width:12%"><col style="width:10%"><col style="width:15%"></colgroup><thead><tr>' +
        ["Tool", "Module", "Access", "Owner", "Status", "Used in", "Last updated"].map(sortHead).join("") + "</tr></thead><tbody>" +
        shown.map(function (t) {
          return '<tr data-href="#/tools?tool=' + t.id + '"' + (params.tool === t.id ? ' class="is-selected"' : "") + '><td><a href="#/tools?tool=' + t.id + '" class="cell-title">' + esc(t.name) + '</a><div class="cell-sub">' + esc(t.id) + "</div></td><td>" + esc(t.module) + "</td><td>" + esc(ACCESS[t.access]) +
            "</td><td>" + esc(t.owner) + "</td><td>" + statusTag(t.status) + "</td><td>" + esc(usedLabel(t.id)) + "</td><td>" + esc(t.updated) + "</td></tr>";
        }).join("") + "</tbody></table>" + pager(ui.page, pages);
    }
    body += "</div>";
    var rail = "";
    if (params.tool) {
      var tool = toolById(params.tool);
      if (tool) rail = toolRail(tool, params);
    }
    return { crumbs: [{ label: "MCP Self-serve Studio" }], body: body, rail: rail };
  }

  /* ---------- Tool details rail (view) ---------- */
  function lifecycle(t) {
    var order = ["draft", "validated", "staging", "production"];
    var idx = order.indexOf(t.status);
    var waiting = t.review && t.review.status === "pending";
    var changes = t.review && t.review.status === "changes";
    var steps = order.map(function (s, i) {
      var done = i < idx || (t.status === "production");
      var current = i === idx && t.status !== "production";
      if (s === "production" && (waiting || changes)) current = true;
      var when = (t.history && t.history[s]) || "";
      if (s === "production" && waiting) when = "Waiting";
      if (s === "production" && changes) when = "Changes requested";
      return '<div class="life-step' + (done ? " is-done" : current ? " is-current" : "") + '"><span class="life-dot">' + (done ? ico("Check") : "") + '</span><span class="life-label">' + STATUS[s][0] + "</span>" + (when ? '<span class="life-when">' + esc(when) + "</span>" : "") + "</div>";
    });
    return '<div class="rail-section"><h3 class="section-title">Lifecycle</h3><div class="life">' + steps.join("") + "</div></div>";
  }
  function versionLine(t) {
    if (t.status === "draft" && t.history && t.history.draft === "Just now") return t.version + " · created just now";
    if (t.status === "staging") return t.version + " · in staging since " + String((t.history && t.history.staging) || "today").toLowerCase();
    if (t.status === "production" && t.justApproved) return t.version + " · in production since today";
    return t.version + " · updated " + String(t.updated).toLowerCase();
  }
  function toolFacts(t) {
    return '<div class="facts">' +
      [["Tool ID", t.id], ["Source", t.method + " " + t.path], ["Module", t.module], ["Hint for the LLM", HINT[t.safety][0]], ["Owner", t.owner], ["Version", versionLine(t)]].map(function (f) {
        return '<div class="fact"><span class="fact-k">' + f[0] + '</span><span class="fact-v">' + esc(f[1]) + "</span></div>";
      }).join("") + "</div>";
  }
  function checksSection(t) {
    var r = readiness(t);
    var run = t.status !== "draft";
    var label = !run && r.ok ? tag("Not run yet", "grey") : r.ok ? tag(r.passed + " of 4 passed", "green") : tag(r.passed + " of 4 passed", "orange");
    return '<div class="rail-section"><div class="row-between"><h3 class="section-title">Readiness checks</h3>' + label + '</div><ul class="checks">' + r.checks.map(function (c) {
      if (!run && c.pass) return '<li class="is-pending">' + esc(c.label) + "</li>";
      return '<li class="' + (c.pass ? "" : "is-fail") + '">' + ico(c.pass ? "tick" : "Warning") + "<span>" + esc(c.label) + "</span></li>";
    }).join("") + "</ul></div>";
  }
  function toolMessage(t) {
    var rv = t.review;
    if (t.status === "deprecated") return inline("warning", "This tool is deprecated. It stays in the registry for history and can't be added to servers.");
    if (t.justApproved) return inline("success", "Approved by " + esc(t.justApproved) + " today. The tool is in Production; changes reach the gateway in about 2 minutes.");
    if (rv && rv.status === "pending") {
      if (me() === rv.reviewer) return inline("info", esc(rv.maker) + " asked to move this tool to Production. You are the reviewer: someone other than the maker must approve. Changes reach the gateway in about 2 minutes after approval." + (rv.note ? "<br>Note: “" + esc(rv.note) + "”" : ""));
      return inline("info", "Waiting on " + esc(rv.reviewer) + " (" + esc(rv.team) + ") to approve production. Requested " + esc(rv.when) + ". You'll be notified when they respond.");
    }
    if (rv && rv.status === "changes") return inline("warning", esc(rv.reviewer) + " asked for changes: “" + esc(rv.reason) + "” Edit the tool, then send it for approval again.");
    if (t.status === "draft") {
      var r = readiness(t);
      if (!r.ok) return inline("warning", "Fix " + plural(4 - r.passed, "readiness check", "readiness checks") + " before you run validation. Use Edit tool to add what's missing.");
      return inline("info", "Drafts can't be added to servers yet. Run validation to check this tool.");
    }
    if (t.status === "validated") return inline("success", "All checks passed. Promote it to staging to test it.");
    if (t.status === "staging") return inline("info", t.access === "internal" ? "In staging. Internal tools go to production once you've tested them." : "In staging. Tools available to customers need a reviewer's approval before they go live.");
    return "";
  }
  function inputsTable(inputs, editHref) {
    var editable = !!editHref;
    if (!inputs.length) return '<p class="empty-inline">This tool takes no inputs.</p>';
    return '<div class="table-card"><table class="dt is-compact"><colgroup><col style="width:34%"><col style="width:18%"><col><col style="width:' + (editable ? "48px" : "0") + '"></colgroup><thead><tr><th>Input</th><th>Required</th><th>Description</th>' + (editable ? '<th><span class="sr-only">Edit</span></th>' : "<th></th>") + "</tr></thead><tbody>" +
      inputs.map(function (i, n) {
        return '<tr class="is-static"><td><div class="cell-title">' + esc(i.name || "Untitled") + '</div><div class="cell-sub">' + esc(i.type) + " · " + esc(IN_LABEL[i.in] || i.in) + "</div></td><td>" + (i.required ? tag("Required", "blue") : tag("Optional", "grey")) + '</td><td class="' + ((i.description || "").trim() ? "" : "muted") + '">' + esc((i.description || "").trim() || "No description yet") + "</td><td>" +
          (editable ? '<a class="icon-btn" href="' + editHref(n) + '" aria-label="Edit ' + esc(i.name || "input") + '">' + ico("Edit") + "</a>" : "") + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  }
  function availabilityView(t) {
    if (t.access === "internal") return '<div class="rail-section"><div class="facts"><div class="fact"><span class="fact-k">Who can use it</span><span class="fact-v">Internal</span></div></div><p class="caption">Internal tools are only usable in internal servers, so no product or plan settings are needed.</p></div>';
    return '<div class="rail-section"><div class="facts"><div class="fact"><span class="fact-k">Who can use it</span><span class="fact-v">' + esc(ACCESS[t.access]) + '</span></div><div class="fact"><span class="fact-k">Servers</span><span class="fact-v">' + (t.access === "external" ? "Public servers" : "Internal and public servers") + "</span></div></div>" +
      '<div class="stack-8"><span class="fact-k">Products</span><div class="tags">' + (t.products.length ? t.products.map(function (p) { return tag(productName(p), "blue"); }).join("") : '<span class="muted">None picked</span>') + "</div></div>" +
      '<div class="stack-8"><span class="fact-k">Plans</span><div class="tags">' + (t.plans.length ? t.plans.map(function (p) { return tag(planName(p), "blue"); }).join("") : '<span class="muted">None picked</span>') + "</div></div></div>";
  }
  function usedInView(id) {
    var list = serversUsing(id);
    if (!list.length) return '<p class="empty-inline">Not used in any server yet.</p>';
    return '<div class="rows">' + list.map(function (s) {
      return '<a class="row" href="#/servers?server=' + s.id + '"><span class="row-main"><span class="strong">' + esc(s.name) + '</span><span class="mono-sub">' + esc(endpointOf(s)) + "</span></span>" + serverStatusTag(s.status) + "</a>";
    }).join("") + "</div>";
  }
  function toolTags(t) { return statusTag(t.status) + hintTag(t.safety) + tag(ACCESS[t.access], "grey"); }

  function toolRail(t, params) {
    var mode = params.mode || "view";
    if (mode === "edit") return editRail(toolEditCtx(t), params);
    if (mode === "request") return requestRail(t);
    if (mode === "reject") return rejectRail(t);
    var tab = params.tab || "overview";
    var base = "#/tools?tool=" + t.id;
    var body = railHead(t.name, t.id + " · " + t.method + " " + t.path, toolTags(t));
    body += tabs([{ id: "overview", label: "Overview", href: base }, { id: "inputs", label: "Inputs", href: base + "&tab=inputs" }, { id: "availability", label: "Availability", href: base + "&tab=availability" }, { id: "used", label: "Used in", href: base + "&tab=used" }], tab);
    if (tab === "inputs") body += inputsTable(t.inputs, false);
    else if (tab === "availability") body += availabilityView(t);
    else if (tab === "used") body += usedInView(t.id);
    else {
      var showLife = t.status !== "production" && t.status !== "deprecated" || t.justApproved;
      if (showLife) body += lifecycle(t);
      body += toolMessage(t) + toolFacts(t);
      body += '<div class="rail-section"><h3 class="section-title">Description AI clients see</h3>' + ((t.description || "").trim() ? '<div class="text-box">' + esc(t.description) + "</div>" : '<div class="text-box muted">Not set yet. Add a description the AI reads before you run validation.</div>') + "</div>";
      body += checksSection(t);
    }
    return railShell({ body: body, footer: toolRailActions(t) });
  }
  function toolRailActions(t) {
    var rv = t.review;
    var edit = btn("Edit tool", { href: "#/tools?tool=" + t.id + "&mode=edit" });
    if (t.status === "deprecated") return btn("Close", { act: "rail-close" });
    if (rv && rv.status === "pending") {
      if (me() === rv.reviewer) return btn("Ask for changes", { href: "#/tools?tool=" + t.id + "&mode=reject" }) + btn("Approve", { kind: "primary", act: "approve-tool", data: ' data-id="' + t.id + '"' });
      return btn("Withdraw request", { act: "withdraw-tool", data: ' data-id="' + t.id + '"' }) + btn("Promote to production", { kind: "primary", disabled: true });
    }
    if (rv && rv.status === "changes") return edit + btn("Resubmit for approval", { kind: "primary", href: "#/tools?tool=" + t.id + "&mode=request" });
    if (t.status === "draft") return edit + btn("Run validation", { kind: "primary", act: "validate-tool", data: ' data-id="' + t.id + '"', disabled: !readiness(t).ok });
    if (t.status === "validated") return edit + btn("Promote to staging", { kind: "primary", act: "promote-tool", data: ' data-id="' + t.id + '"' });
    if (t.status === "staging") return edit + (t.access === "internal" ? btn("Promote to production", { kind: "primary", act: "promote-internal", data: ' data-id="' + t.id + '"' }) : btn("Request approval", { kind: "primary", href: "#/tools?tool=" + t.id + "&mode=request" }));
    return edit + btn("Add to a server", { kind: "primary", href: "#/servers/new/details?fresh=1&tool=" + t.id });
  }

  /* ---------- Request production approval (U5.3) and reviewer feedback ---------- */
  function requestRail(t) {
    var options = S.REVIEWERS.filter(function (r) { return r.name !== me(); });
    if (!ui.request || ui.request.id !== t.id) ui.request = { id: t.id, reviewer: options[0].name, note: "" };
    var where = t.products.length ? listPhrase(t.products.map(productName)) : "the products you pick";
    var body = '<div class="rail-head"><h2 class="rail-title" id="rail-title">Request Production approval</h2><p class="rail-meta">' + esc(t.name) + " will be available to customers on " + esc(where) + ". Choose who should review it.</p></div>";
    body += '<div class="form">' + field("Reviewer", select("request.reviewer", ui.request.reviewer, options.map(function (r) { return { value: r.name, label: r.name + " · " + r.team }; })), "Only approved reviewers can sign off customer-facing tools.") +
      field("Note for the reviewer (optional)", textarea("request.note", ui.request.note, { placeholder: "Tested in staging with 40 sample tickets. Results look accurate." })) + "</div>";
    return railShell({ body: body, footer: btn("Cancel", { href: "#/tools?tool=" + t.id }) + btn("Send request", { kind: "primary", act: "send-request", data: ' data-id="' + t.id + '"' }) });
  }
  function rejectRail(t) {
    if (!ui.reject || ui.reject.id !== t.id) ui.reject = { id: t.id, reason: "" };
    var body = railHead("Ask for changes", t.name + " · requested by " + (t.review ? t.review.maker : ""), "");
    body += '<div class="form">' + field("What should change?", textarea("reject.reason", ui.reject.reason, { rows: 4, placeholder: "Say in the description that it only returns tickets the agent can already see." }), "The maker sees this on the tool and can resubmit after editing.") + "</div>";
    return railShell({ body: body, footer: btn("Cancel", { href: "#/tools?tool=" + t.id }) + btn("Send back", { kind: "primary", act: "send-back", data: ' data-id="' + t.id + '"', disabled: ui.reject.reason.trim().length < 3 }) });
  }

  /* =====================================================================
     Edit rail (U3.4 edit details, U3.5 edit input, U4.4 access blocked)
     Used for registry tools and for tools inside the Create tool wizard.
     ===================================================================== */
  function toolEditCtx(t) {
    return {
      key: "tool:" + t.id, source: t, base: "#/tools?tool=" + t.id + "&mode=edit", cancel: "#/tools?tool=" + t.id, idLocked: true,
      usedIn: serversUsing(t.id), save: function (d) { saveToolEdit(t.id, d); }
    };
  }
  function editRail(ctx, params) {
    if (!ui.draft || ui.draft.key !== ctx.key) ui.draft = { key: ctx.key, data: clone(ctx.source) };
    var d = ui.draft.data;
    var tab = params.etab || "details";
    var base = ctx.base;
    var body = railHead(d.name || "Untitled tool", d.id + " · " + d.method + " " + d.path, ctx.wizard ? hintTag(d.safety) + (readiness(d).ok ? tag("Ready", "green") : tag("Needs a fix", "orange")) : toolTags(d));
    var tabList = [{ id: "details", label: "Details", href: base }, { id: "inputs", label: "Inputs (" + d.inputs.length + ")", href: base + "&etab=inputs" }];
    if (!ctx.wizard) tabList.push({ id: "availability", label: "Availability", href: base + "&etab=availability" }, { id: "used", label: "Used in", href: base + "&etab=used" });
    body += tabs(tabList, tab);
    var errors = editErrors(d, ctx);
    var footer;
    if (tab === "inputs" && params.input != null) return inputRail(ctx, d, Number(params.input), body);
    if (tab === "inputs") {
      body += '<div class="row-between"><p class="caption">' + (d.manual ? "You entered this endpoint manually, so only the inputs in its path were found." : "Inputs the AI client sends when it calls this tool.") + "</p>" + btn("Add input", { icon: "circleplus", href: base + "&etab=inputs&input=" + d.inputs.length }) + "</div>" + inputsTable(d.inputs, function (n) { return base + "&etab=inputs&input=" + n; });
    } else if (tab === "availability") {
      body += accessEditor(d, ctx);
    } else if (tab === "used") {
      body += ctx.usedIn.length ? usedInView(d.id) : '<p class="empty-inline">Not used in any server yet.</p>';
    } else {
      var len = (d.description || "").trim().length;
      body += '<div class="form"><div class="row-2">' +
        field("Tool ID", input("draft.id", d.id, { locked: ctx.idLocked, error: errors.id }), ctx.idLocked ? "Servers already call this name, so it can't change." : "AI clients see this name. Use verbNoun camelCase.", errors.id) +
        field("Display name", input("draft.name", d.name, { error: errors.name }), "Shown to people in the studio", errors.name) + "</div>" +
        '<div class="row-2">' + field("Module", select("draft.module", d.module, S.MODULES)) + field("Owner", select("draft.owner", d.owner, S.OWNERS)) + "</div>" +
        field("Description AI clients see", textarea("draft.description", d.description, { rows: 3, placeholder: "Say what it does, when to use it and what it returns." }), len + " characters. Say what it does, when to use it and what it returns.", len && len < 40 ? len + " characters. Use at least 40 so the AI knows when to call it." : "") +
        '<div class="section"><h3 class="section-title">Hint for the LLM</h3><div class="choices" role="radiogroup" aria-label="Hint for the LLM">' +
        choice(d.safety === "read", "draft-safety", "read", "hint-read", "Read", "Only reads data. Can run without asking.") +
        choice(d.safety === "write", "draft-safety", "write", "hint-write", "Write", "Creates or changes data. May ask first.") +
        choice(d.safety === "delete", "draft-safety", "delete", "hint-delete", "Delete", "Removes data. Always needs approval.") + "</div></div>" + preview(d) + "</div>";
    }
    var blocked = !!errors.access;
    var invalid = Object.keys(errors).length > 0;
    footer = btn("Cancel", { href: ctx.cancel }) + btn("Save changes", { kind: "primary", act: "save-draft", disabled: invalid || blocked });
    return railShell({ body: body, footer: footer });
  }
  function editErrors(d, ctx) {
    var e = {};
    if (!ctx.idLocked) {
      if (!/^[a-z]+[A-Z][A-Za-z0-9]*$/.test(d.id || "")) e.id = "Use verbNoun camelCase, like findSimilarTickets.";
      else if (toolById(d.id) || (ctx.otherIds || []).indexOf(d.id) !== -1) e.id = "A tool with the ID " + d.id + " already exists. Pick another ID.";
    }
    if (!(d.name || "").trim()) e.name = "Add a display name.";
    if (ctx.source && ctx.source.access !== "internal" && d.access === "internal" && ctx.usedIn.some(function (s) { return s.audience === "public"; })) e.access = true;
    if (!ctx.wizard && d.access !== "internal" && (!d.products.length || !d.plans.length)) e.products = true;
    return e;
  }
  function accessEditor(d, ctx) {
    var html = '<div class="section"><h3 class="section-title">Who can use this tool?</h3><p class="caption">Currently: ' + esc(describeAccess(ctx.source)) + "</p></div>";
    html += '<div class="choices" role="radiogroup" aria-label="Who can use this tool">' +
      choice(d.access === "internal", "draft-access", "internal", "aud-internal", "Internal", "Freshworks AI agents only. Usable in internal servers.") +
      choice(d.access === "external", "draft-access", "external", "aud-external", "External", "Customers only, through public servers.") +
      choice(d.access === "both", "draft-access", "both", "aud-both", "Internal and external", "One tool definition for both.") + "</div>";
    var pub = ctx.usedIn.filter(function (s) { return s.audience === "public"; })[0];
    if (ctx.source && ctx.source.access !== "internal" && d.access === "internal" && pub) {
      html += inline("error", "Can't change to Internal. This tool is used in " + esc(pub.name) + ", a public server. Remove it from that server first.", btn("Open " + pub.name, { kind: "link", href: "#/servers?server=" + pub.id }));
    }
    if (d.access !== "internal") html += productsPlans(d.products, d.plans, "draft");
    return html;
  }
  function describeAccess(t) {
    if (!t) return "";
    if (t.access === "internal") return "internal only.";
    var where = t.products && t.products.length ? " on " + listPhrase(t.products.map(productName)) : "";
    return (t.access === "both" ? "internal and external" : "external") + where + ".";
  }
  function productsPlans(products, plans, scope) {
    return '<div class="section"><h3 class="section-title">Products</h3><p class="caption">Customers see these tools only on the products you pick.</p><div class="check-grid">' +
      S.PRODUCTS.map(function (p) { return checkbox('data-act="pick-product" data-scope="' + scope + '" data-value="' + p.id + '"', products.indexOf(p.id) !== -1, p.name); }).join("") + "</div></div>" +
      '<div class="section"><h3 class="section-title">Plans</h3><div class="check-grid">' +
      S.PLANS.map(function (p) { return checkbox('data-act="pick-plan" data-scope="' + scope + '" data-value="' + p.id + '"', plans.indexOf(p.id) !== -1, p.name); }).join("") + "</div></div>" +
      (!products.length || !plans.length ? '<p class="field-help is-error">Pick at least one product and one plan.</p>' : "");
  }
  function inputRail(ctx, d, index, head) {
    var isNew = index >= d.inputs.length;
    if (!ui.inputDraft || ui.inputDraft.key !== ctx.key + ":" + index) ui.inputDraft = { key: ctx.key + ":" + index, data: isNew ? { name: "", type: "String", in: "body", required: false, description: "" } : clone(d.inputs[index]) };
    var i = ui.inputDraft.data;
    var body = head + '<a class="back-link" href="' + ctx.base + '&etab=inputs">' + ico("ArrowLeft") + "All inputs</a>";
    body += '<div class="section"><h3 class="title-16">' + (isNew ? "Add input" : "Edit input") + '</h3><p class="caption">' + (i.in === "path" ? "From the spec: part of the endpoint path." : i.in === "query" ? "From the spec: sent as a query parameter." : "Sent in the request body.") + "</p></div>";
    var nameErr = !(i.name || "").trim() ? "Add an input name." : "";
    body += '<div class="form">' + field("Input name", input("input.name", i.name, { locked: i.in === "path" && !isNew, placeholder: "ticket_ids" }), "", nameErr && i.touched ? nameErr : "") +
      field("Type", select("input.type", i.type, ["String", "Number", "Boolean", "Array"]), "What kind of value the AI sends") +
      (isNew ? field("Sent as", select("input.in", i.in, [{ value: "body", label: "Body" }, { value: "query", label: "Query parameter" }])) : "") +
      '<label class="toggle"><input type="checkbox" data-act="input-required"' + (i.required ? " checked" : "") + (i.in === "path" ? " disabled" : "") + '><span class="toggle-track"></span><span><span class="strong">Required</span><span class="check-sub">The AI must always send this value</span></span></label>' +
      field("Description the AI reads", textarea("input.description", i.description, { rows: 3 }), "A clear description helps the AI send this only when it should.") + "</div>";
    var foot = (isNew ? "" : (i.in !== "path" ? btn("Remove input", { act: "remove-input", data: ' data-index="' + index + '"' }) : "")) + btn("Cancel", { href: ctx.base + "&etab=inputs" }) + btn(isNew ? "Add input" : "Save input", { kind: "primary", act: "save-input", data: ' data-index="' + index + '"', disabled: !!nameErr });
    return railShell({ body: body, footer: foot });
  }

  /* =====================================================================
     Create new tool (U2.1 to U4.3). Full page, three steps.
     ===================================================================== */
  var TOOL_STEPS = [{ id: "source", label: "Source" }, { id: "configure", label: "Configure" }, { id: "access", label: "Access" }];
  var SOURCES = [["api", "API"], ["kg", "Knowledge Graph"], ["search", "Search"], ["skill", "Skill"], ["workflow", "Workflow"], ["composite", "Composite"]];

  function toolWizard() {
    if (!wiz.tool) wiz.tool = { source: "api", mode: "upload", file: null, ops: [], filter: "", parseError: "", endpoints: [], ep: { method: "POST", path: "" }, epError: "", configured: [], selected: null, access: "both", products: ["itsm", "itam"], plans: ["pro", "enterprise"] };
    return wiz.tool;
  }
  function camel(name) {
    var words = String(name).replace(/\(.*?\)/g, "").replace(/[^A-Za-z0-9 ]+/g, " ").trim().split(/\s+/).filter(function (w) { return !/^(a|an|the|to|of)$/i.test(w); });
    return words.map(function (w, i) { w = w.toLowerCase(); return i ? w.charAt(0).toUpperCase() + w.slice(1) : w; }).join("");
  }
  function singular(w) { return w.replace(/ies$/, "y").replace(/s$/, ""); }
  function nameFromEndpoint(method, path) {
    var segs = path.split("/").filter(function (s) { return s && !/^api$|^v\d+$/.test(s); });
    var last = segs[segs.length - 1] || "item";
    var lastIsParam = /^\{.*\}$/.test(last);
    var resources = segs.filter(function (s) { return !/^\{.*\}$/.test(s); });
    var res = (resources[resources.length - 1] || "item").replace(/_/g, " ");
    var parent = (resources[resources.length - 2] || res).replace(/_/g, " ");
    var prevIsParam = segs.length > 1 && /^\{.*\}$/.test(segs[segs.length - 2]);
    var cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
    if (method === "GET") return lastIsParam ? "Get " + singular(res) : prevIsParam ? "List " + singular(parent) + " " + res : "List " + res;
    if (method === "DELETE") return "Delete " + singular(res);
    if (method === "PUT" || method === "PATCH") return prevIsParam && !lastIsParam ? cap(res) + " " + singular(parent) : "Update " + singular(res);
    return prevIsParam && !lastIsParam ? cap(res) + " " + singular(parent) : "Create " + singular(res);
  }
  function guessModule(path) {
    if (/asset/.test(path)) return "Assets";
    if (/change/.test(path)) return "Changes";
    if (/requester/.test(path)) return "Requesters";
    if (/solution|article/.test(path)) return "Knowledge";
    if (/problem/.test(path)) return "Problems";
    return "Tickets";
  }
  function pathInputs(path) {
    return (path.match(/\{([^}]+)\}/g) || []).map(function (p) {
      var n = p.slice(1, -1);
      return { name: n, type: "Number", in: "path", required: true, description: n === "id" ? "" : "" };
    });
  }
  function draftFromOp(op, manual) {
    var det = op.details || {};
    var name = op.summary || nameFromEndpoint(op.method, op.path);
    var id = camel(name);
    return {
      key: op.key, id: id, name: name, method: op.method, path: op.path, module: guessModule(op.path), owner: "ITSM Platform", status: "draft",
      safety: op.method === "GET" ? "read" : op.method === "DELETE" ? "delete" : "write", version: "v1.0", updated: "Just now",
      description: det.description || "", inputs: det.inputs ? clone(det.inputs) : pathInputs(op.path), access: "both", products: [], plans: [], history: { draft: "Just now" }, manual: !!manual
    };
  }
  function syncConfigured(tw) {
    var picked = tw.mode === "endpoint"
      ? tw.endpoints.map(function (e) { return { key: e.method + " " + e.path, method: e.method, path: e.path, manual: true }; })
      : tw.ops.filter(function (o) { return o.selected && !o.existing; });
    var keep = {};
    tw.configured.forEach(function (c) { keep[c.key] = c; });
    tw.configured = picked.map(function (o) { return keep[o.key] || draftFromOp(o, o.manual); });
    if (!tw.configured.some(function (c) { return c.key === tw.selected; })) tw.selected = tw.configured[0] ? tw.configured[0].key : null;
  }
  function loadSpec(tw, file, ops, details) {
    tw.file = file; tw.parseError = ""; tw.filter = "";
    tw.ops = ops.map(function (o, i) {
      var existing = state.tools.filter(function (t) { return t.method === o[0] && t.path === o[1]; })[0];
      return { key: o[0] + " " + o[1], method: o[0], path: o[1], summary: o[2], existing: existing ? existing.id : "", selected: false, details: details[o[0] + " " + o[1]] || null };
    });
  }
  function sampleSpec(tw) {
    var spec = S.SAMPLE_SPEC;
    loadSpec(tw, spec.file, spec.ops, spec.details);
    spec.preselect.forEach(function (i) { if (tw.ops[i] && !tw.ops[i].existing) tw.ops[i].selected = true; });
  }
  function parseSpecFile(tw, file, text) {
    var size = file.size > 1024 * 1024 ? (file.size / 1024 / 1024).toFixed(1) + " MB" : Math.max(1, Math.round(file.size / 1024)) + " KB";
    var doc;
    try { doc = JSON.parse(text); } catch (e) { tw.parseError = "We couldn't read " + file.name + ". Upload an OpenAPI 3.x or Swagger 2.0 spec saved as JSON."; return; }
    if (!doc || !doc.paths || !(doc.openapi || doc.swagger)) { tw.parseError = file.name + " isn't an OpenAPI 3.x or Swagger 2.0 spec. It needs an openapi or swagger version and a paths section."; return; }
    var ops = [], details = {};
    Object.keys(doc.paths).forEach(function (p) {
      ["get", "post", "put", "patch", "delete"].forEach(function (m) {
        var op = doc.paths[p][m];
        if (!op) return;
        var M = m.toUpperCase();
        ops.push([M, p, op.summary || op.operationId || nameFromEndpoint(M, p)]);
        var params = (op.parameters || []).concat(doc.paths[p].parameters || []).filter(function (x) { return x && x.name; }).map(function (x) {
          var t = (x.schema && x.schema.type) || x.type || "string";
          return { name: x.name, type: t === "integer" || t === "number" ? "Number" : t === "boolean" ? "Boolean" : t === "array" ? "Array" : "String", in: x.in === "path" ? "path" : x.in === "query" ? "query" : "body", required: !!x.required || x.in === "path", description: x.description || "" };
        });
        details[M + " " + p] = { description: op.description || "", inputs: params.length ? params : pathInputs(p) };
      });
    });
    if (!ops.length) { tw.parseError = file.name + " has no operations under paths."; return; }
    loadSpec(tw, { name: file.name, size: size }, ops, {});
    tw.ops.forEach(function (o) { o.details = details[o.key] || null; });
  }

  function viewToolWizard(step, params) {
    var tw = toolWizard();
    if (step !== "source") syncConfigured(tw);
    if ((step === "configure" || step === "access") && !tw.configured.length) step = "source";
    var allReady = tw.configured.every(function (c) { return readiness(c).ok; });
    if (step === "access" && !allReady) step = "configure";
    var sub = step === "configure" ? "Check each tool before you continue. Details are read-only. Use Edit to change them in the side panel." : "Turn an API into an MCP tool. Each operation you select becomes its own tool.";
    var head = '<div class="page-head"><h1 class="page-title">Create new tool</h1><p class="page-sub">' + sub + "</p></div>";
    var crumbsList = [{ label: "MCP Self-serve Studio", href: "#/tools" }, { label: "Create new tool" }];
    var hrefFor = function (id) { return "#/tools/new/" + id; };
    var view;
    if (step === "configure") view = wizardConfigure(tw, params);
    else if (step === "access") view = wizardAccess(tw);
    else view = wizardSource(tw);
    return { crumbs: crumbsList, body: head + '<div class="wizard' + (step === "configure" ? " is-tight" : "") + '">' + stepper(TOOL_STEPS, step, hrefFor) + view.body + "</div>", footer: view.footer, rail: view.rail || "" };
  }

  function wizardSource(tw) {
    var html = '<div class="section"><h2 class="section-title">What are you exposing?</h2><div class="tiles" role="radiogroup" aria-label="Source type">' + SOURCES.map(function (s) {
      var on = tw.source === s[0];
      return '<button type="button" class="tile' + (on ? " is-on" : "") + '" role="radio" aria-checked="' + on + '" data-act="source" data-value="' + s[0] + '"><span class="tile-ico"><img src="icons/source/' + s[0] + '.svg" alt=""></span>' + esc(s[1]) + "</button>";
    }).join("") + "</div></div>";
    if (tw.source !== "api") {
      var label = SOURCES.filter(function (s) { return s[0] === tw.source; })[0][1];
      html += '<div style="max-width:724px">' + inline("info", esc(label) + " tools aren't part of this prototype yet. Choose API to turn an OpenAPI spec or a single endpoint into tools.") + "</div>";
      return { body: html, footer: { note: "", actions: btn("Cancel", { href: "#/tools" }) + btn("Continue", { kind: "primary", disabled: true }) } };
    }
    html += '<div class="stack-12"><div class="segmented" role="tablist" aria-label="How to add the API">' +
      '<button type="button" role="tab" aria-selected="' + (tw.mode === "upload") + '" class="' + (tw.mode === "upload" ? "is-on" : "") + '" data-act="mode" data-value="upload">Upload Spec</button>' +
      '<button type="button" role="tab" aria-selected="' + (tw.mode === "endpoint") + '" class="' + (tw.mode === "endpoint" ? "is-on" : "") + '" data-act="mode" data-value="endpoint">Enter endpoint</button></div>';
    var footer;
    if (tw.mode === "endpoint") {
      var r = endpointPanel(tw);
      html += r.body + "</div>";
      footer = { note: tw.endpoints.length ? plural(tw.endpoints.length, "endpoint", "endpoints") + " added" : "", actions: btn("Cancel", { href: "#/tools" }) + btn("Continue", { kind: "primary", href: "#/tools/new/configure", disabled: !tw.endpoints.length }) };
    } else if (!tw.file) {
      html += '<div class="stack-8"><p class="caption"><span class="strong" style="color:var(--color-text-primary)">OpenAPI or Swagger spec</span> (OpenAPI 3.x or Swagger 2.0 JSON, up to 40MB)</p>' +
        '<label class="dropzone" data-drop="spec"><input type="file" class="sr-only" accept=".json,application/json" data-act="spec-file"><span class="link">' + ico("attach") + 'Upload spec</span><span class="muted">or drop a file here</span></label>' +
        (tw.parseError ? '<div style="max-width:724px">' + inline("error", esc(tw.parseError)) + "</div>" : "") +
        '<div class="inline-flex">' + btn("Try a sample spec", { kind: "link", act: "sample-spec" }) + btn("Enter an endpoint manually", { kind: "link", act: "mode", data: ' data-value="endpoint"' }) + "</div></div></div>";
      footer = { note: "", actions: btn("Cancel", { href: "#/tools" }) + btn("Continue", { kind: "primary", disabled: true }) };
    } else {
      var q = tw.filter.trim().toLowerCase();
      var visible = tw.ops.filter(function (o) { return !q || (o.method + " " + o.path + " " + o.summary).toLowerCase().indexOf(q) !== -1; });
      var selectable = visible.filter(function (o) { return !o.existing; });
      var nSel = tw.ops.filter(function (o) { return o.selected; }).length;
      var allOn = selectable.length && selectable.every(function (o) { return o.selected; });
      var someOn = selectable.some(function (o) { return o.selected; });
      html += '<div class="stack-8"><p class="caption"><span class="strong" style="color:var(--color-text-primary)">OpenAPI or Swagger spec</span></p><div class="file-row"><span class="file-field">' + ico("doc") + "<span>" + esc(tw.file.name) + " (" + esc(tw.file.size) + ")</span></span>" +
        '<label class="btn btn-secondary">' + ico("attach") + 'Upload spec<input type="file" class="sr-only" accept=".json,application/json" data-act="spec-file"></label></div>' + (tw.parseError ? '<div style="max-width:724px">' + inline("error", esc(tw.parseError)) + "</div>" : "") + "</div></div>";
      html += '<div class="stack-12"><div class="row-between"><div class="section" style="gap:0"><h2 class="section-title">Select operations</h2><p class="caption">' + plural(tw.ops.length, "operation", "operations") + ' found. Each one you select becomes its own tool.</p></div><label class="search is-sm">' + ico("Search") + '<input id="f-opfilter" data-model="opfilter" placeholder="Filter by path or summary" aria-label="Filter operations" value="' + esc(tw.filter) + '"></label></div>' +
        '<div class="table-card"><table class="dt is-compact"><colgroup><col style="width:52px"><col style="width:120px"><col style="width:40%"><col></colgroup><thead><tr><th class="col-check"><input type="checkbox" data-act="ops-all" aria-label="Select all operations"' + (allOn ? " checked" : "") + (someOn && !allOn ? ' data-indeterminate="1"' : "") + "></th>" + sortHead("Method") + sortHead("Path") + sortHead("Summary") + "</tr></thead><tbody>" +
        (visible.length ? visible.map(function (o) {
          return '<tr class="' + (o.existing ? "is-off is-static" : "") + '" data-op="' + esc(o.key) + '"><td class="col-check"><input type="checkbox" data-act="op" data-key="' + esc(o.key) + '" aria-label="Select ' + esc(o.method + " " + o.path) + '"' + (o.selected ? " checked" : "") + (o.existing ? " disabled" : "") + "></td><td>" + methodTag(o.method) + "</td><td>" + esc(o.path) + '</td><td><span class="cell-inline"><span>' + esc(o.summary) + "</span>" + (o.existing ? tag("Already a tool", "orange") : "") + "</span></td></tr>";
        }).join("") : '<tr class="is-static"><td colspan="4" class="muted">No operations match this filter.</td></tr>') + "</tbody></table></div></div>";
      footer = { note: "", actions: btn("Cancel", { href: "#/tools" }) + btn(nSel ? "Continue with " + plural(nSel, "tool", "tools") : "Continue", { kind: "primary", href: "#/tools/new/configure", disabled: !nSel }) };
    }
    return { body: html, footer: footer };
  }

  function endpointPanel(tw) {
    var html = '<div class="stack-12" style="max-width:724px"><div style="display:grid;grid-template-columns:140px 1fr;gap:12px;align-items:start">' +
      field("Method", select("ep.method", tw.ep.method, ["GET", "POST", "PUT", "PATCH", "DELETE"])) +
      field("Endpoint path", input("ep.path", tw.ep.path, { placeholder: "/api/v2/tickets/{id}/merge", error: tw.epError }), "Relative to the product's API base URL, for example /api/v2/...", tw.epError) + "</div>" +
      "<div>" + btn("Add Endpoint", { kind: "link", act: "add-endpoint", data: ' style="font-size:14px;padding:2px 0"' }) + "</div>";
    if (tw.endpoints.length) {
      html += '<div class="table-card"><table class="dt is-compact"><colgroup><col style="width:110px"><col><col style="width:30%"><col style="width:52px"></colgroup><thead><tr><th>Method</th><th>Path</th><th>Inputs found</th><th><span class="sr-only">Remove</span></th></tr></thead><tbody>' +
        tw.endpoints.map(function (e, i) {
          var params = (e.path.match(/\{([^}]+)\}/g) || []).map(function (p) { return p.slice(1, -1); });
          return '<tr class="is-static"><td>' + methodTag(e.method) + "</td><td>" + esc(e.path) + '</td><td class="' + (params.length ? "" : "muted") + '">' + (params.length ? esc(params.join(", ")) + " · from path" : "None in the path") + '</td><td><button type="button" class="icon-btn" data-act="remove-endpoint" data-index="' + i + '" aria-label="Remove ' + esc(e.method + " " + e.path) + '">' + ico("Delete") + "</button></td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    return { body: html + "</div>" };
  }
  function addEndpoint(tw) {
    var path = (tw.ep.path || "").trim();
    var m = tw.ep.method;
    if (!path) { tw.epError = "Enter the endpoint path."; return; }
    if (path.charAt(0) !== "/") { tw.epError = "Start the path with /, for example /api/v2/tickets."; return; }
    if (/\s/.test(path)) { tw.epError = "Paths can't contain spaces."; return; }
    var existing = state.tools.filter(function (t) { return t.method === m && t.path === path; })[0];
    if (existing) { tw.epError = existing.name + " (" + existing.id + ") already uses " + m + " " + path + "."; return; }
    if (tw.endpoints.some(function (e) { return e.method === m && e.path === path; })) { tw.epError = "You've already added this endpoint."; return; }
    tw.endpoints.push({ method: m, path: path });
    tw.ep = { method: m, path: "" };
    tw.epError = "";
  }

  function wizardConfigure(tw, params) {
    var sel = tw.configured.filter(function (c) { return c.key === tw.selected; })[0] || tw.configured[0];
    var ready = tw.configured.filter(function (c) { return readiness(c).ok; }).length;
    var fix = tw.configured.filter(function (c) { return !readiness(c).ok; })[0];
    var html = "";
    if (fix) html += inline("warning", esc(fix.name) + " needs a fix: " + fixHint(fix) + " before you continue.");
    var list = '<section class="tool-list" aria-label="Selected tools"><div class="tool-list-head"><h2 class="section-title">Selected tools (' + tw.configured.length + ')</h2><p class="caption">Select a tool to see its details</p></div><div class="stack-8" style="gap:4px;margin-top:8px">' +
      tw.configured.map(function (c) {
        var r = readiness(c);
        return '<button type="button" class="tool-item' + (c.key === sel.key ? " is-on" : "") + '" data-act="pick-op" data-key="' + esc(c.key) + '" aria-pressed="' + (c.key === sel.key) + '"><span class="tool-item-name">' + esc(c.name) + '</span><span class="mono-sub">' + esc(c.method + " " + c.path) + '</span><span class="tool-item-meta">' + hintTag(c.safety) + (r.ok ? tag("Ready", "green") : tag("Needs a fix", "orange")) + "<span>· " + plural(c.inputs.length, "input", "inputs") + "</span></span></button>";
      }).join("") + "</div></section>";
    var pane = params.pane === "inputs" ? "inputs" : "details";
    var base = "#/tools/new/configure";
    var detail = '<section class="tool-detail" aria-label="Tool details"><div class="detail-head"><div class="section" style="gap:0"><h2 class="title-16">' + esc(sel.name) + '</h2><p class="mono-sub">' + esc(sel.id + " · " + sel.method + " " + sel.path) + "</p></div>" + btn("Edit details", { href: base + "?edit=" + encodeURIComponent(sel.key) }) + "</div>";
    detail += tabs([{ id: "details", label: "Details", href: base }, { id: "inputs", label: "Inputs (" + sel.inputs.length + ")", href: base + "?pane=inputs" }], pane);
    if (pane === "inputs") {
      detail += '<div class="row-between"><p class="caption">' + (sel.manual ? "You entered this endpoint manually, so only the inputs in its path were found." : "Read-only. Use the pencil to edit one input in the side panel.") + "</p>" + btn("Add input", { icon: "circleplus", href: base + "?pane=inputs&edit=" + encodeURIComponent(sel.key) + "&etab=inputs&input=" + sel.inputs.length }) + "</div>" +
        inputsTable(sel.inputs, function (n) { return base + "?pane=inputs&edit=" + encodeURIComponent(sel.key) + "&etab=inputs&input=" + n; });
    } else {
      var desc = (sel.description || "").trim();
      detail += '<div class="kv">' + [["Tool ID", esc(sel.id)], ["Display name", esc(sel.name)], ["Description the AI reads", desc ? esc(desc) : '<span class="kv-v is-missing">Not set yet. The spec has no summary for this operation.</span>'], ["Module", esc(sel.module)], ["Owner", esc(sel.owner)], ["Safety hint", hintTag(sel.safety)]].map(function (r) {
        return '<div class="kv-row"><span class="kv-k">' + r[0] + '</span><span class="kv-v">' + r[1] + "</span></div>";
      }).join("") + "</div>" + preview(sel);
    }
    detail += "</section>";
    html += '<div class="master">' + list + detail + "</div>";
    var rail = "";
    if (params.edit) {
      var op = tw.configured.filter(function (c) { return c.key === params.edit; })[0];
      if (op) {
        var others = tw.configured.filter(function (c) { return c.key !== op.key; }).map(function (c) { return c.id; });
        var editBase = base + "?" + (pane === "inputs" ? "pane=inputs&" : "") + "edit=" + encodeURIComponent(op.key);
        rail = editRail({ key: "op:" + op.key, source: op, base: editBase, cancel: base + (pane === "inputs" ? "?pane=inputs" : ""), idLocked: false, wizard: true, otherIds: others, usedIn: [], save: function (d) { saveOpEdit(op.key, d); } }, params);
      }
    }
    return { body: html, rail: rail, footer: { note: ready + " of " + plural(tw.configured.length, "tool", "tools") + " ready", actions: btn("Back", { href: "#/tools/new/source" }) + btn("Continue", { kind: "primary", href: "#/tools/new/access", disabled: ready < tw.configured.length }) } };
  }
  function fixHint(t) {
    var r = readiness(t);
    if (!r.checks[1].pass) return "add a description the AI reads";
    if (!r.checks[2].pass) return "describe every required input";
    if (!r.checks[0].pass) return "rename the tool ID to verbNoun camelCase";
    return "set a safety hint";
  }

  function wizardAccess(tw) {
    var n = tw.configured.length;
    var html = '<div class="section"><h2 class="section-title">Who can use these tools?</h2><p class="caption">Applies to all ' + plural(n, "tool", "tools") + ". You can change it for a single tool later.</p></div>";
    html += '<div class="choices" role="radiogroup" aria-label="Who can use these tools">' +
      choice(tw.access === "internal", "wiz-access", "internal", "aud-internal", "Internal", "Freshworks AI agents only, like Freddy and digital workers. Usable in internal servers.") +
      choice(tw.access === "external", "wiz-access", "external", "aud-external", "External", "Customers only, through public servers they connect to their own AI clients.") +
      choice(tw.access === "both", "wiz-access", "both", "aud-both", "Internal and external", "One tool definition for both internal and public servers.") + "</div>";
    if (tw.access === "internal") html += inline("info", "Internal tools are only usable in internal servers, so no product or plan settings are needed.");
    else html += productsPlans(tw.products, tw.plans, "wiz") + inline("info", "Tools available to customers need a reviewer's approval before they go live. Customers can use them but can't create or change them.");
    var ok = tw.access === "internal" || (tw.products.length && tw.plans.length);
    return { body: html, footer: { note: plural(n, "tool", "tools") + " · Saved as drafts until validated", actions: btn("Back", { href: "#/tools/new/configure" }) + btn("Create " + plural(n, "tool", "tools"), { kind: "primary", act: "create-tools", disabled: !ok }) } };
  }

  /* ---------- saving edits ---------- */
  function saveToolEdit(id, d) {
    var t = toolById(id);
    if (!t) return;
    ["name", "module", "owner", "description", "safety", "inputs", "access", "products", "plans"].forEach(function (k) { t[k] = clone(d[k]); });
    if (t.access === "internal") { t.products = []; t.plans = []; }
    t.updated = "Just now";
    toast({ title: "Changes saved", text: t.name + " is updated." });
  }
  function saveOpEdit(key, d) {
    var tw = toolWizard();
    tw.configured = tw.configured.map(function (c) { return c.key === key ? Object.assign(clone(d), { key: key }) : c; });
    tw.selected = key;
  }
  function createTools() {
    var tw = toolWizard();
    var made = tw.configured.map(function (c) {
      var t = clone(c);
      delete t.key; delete t.manual;
      t.access = tw.access;
      t.products = tw.access === "internal" ? [] : tw.products.slice();
      t.plans = tw.access === "internal" ? [] : tw.plans.slice();
      t.status = "draft"; t.updated = "Just now"; t.history = { draft: "Just now" };
      return t;
    });
    made.forEach(function (t) { state.tools.push(t); state.createdIds.push(t.id); });
    wiz.tool = null;
    ui.status = "all"; ui.q = ""; ui.page = 1;
    toast({ title: plural(made.length, "draft tool", "draft tools") + " created", text: "Run validation on each one to make it available to servers.", link: { label: "View drafts", href: "#/tools?status=draft" } });
    go("#/tools");
  }

  /* =====================================================================
     Virtual MCP servers tab (U6.2) with the server details rail (U6.12)
     ===================================================================== */
  function serverKpis() {
    var all = state.servers, n = all.length;
    var pub = all.filter(function (s) { return s.status === "published"; }).length;
    var internal = all.filter(function (s) { return s.audience === "internal"; }).length;
    function pct(v) { return Math.round((v / n) * 100) + "% of " + n + " servers"; }
    return kpis([["Servers", n, "All servers in the studio"], ["Published", pub, pct(pub)], ["Internal", internal, pct(internal)], ["Public", n - internal, pct(n - internal)]]);
  }
  function safetyMix(ids) {
    var c = { read: 0, write: 0, delete: 0 };
    ids.map(toolById).filter(Boolean).forEach(function (t) { c[t.safety]++; });
    return ["read", "write", "delete"].filter(function (k) { return c[k]; }).map(function (k) { return c[k] + " " + k; }).join(", ");
  }
  function serverMenu() {
    var opts = [["all", "All statuses"], ["published", "Published"], ["waiting", "Waiting for approval"], ["draft", "Draft"]];
    return '<div class="menu" role="menu"><div class="menu-label">Status</div>' + opts.map(function (o) {
      return '<button type="button" class="menu-item' + (ui.sstatus === o[0] ? " is-on" : "") + '" role="menuitemradio" aria-checked="' + (ui.sstatus === o[0]) + '" data-act="sfilter" data-value="' + o[0] + '"><span>' + o[1] + "</span>" + (ui.sstatus === o[0] ? ico("Check") : "") + "</button>";
    }).join("") + "</div>";
  }
  function viewServers(params) {
    var q = ui.sq.trim().toLowerCase();
    var rows = state.servers.filter(function (s) {
      if (ui.sstatus !== "all" && s.status !== ui.sstatus) return false;
      return !q || [s.name, endpointOf(s), s.owner].join(" ").toLowerCase().indexOf(q) !== -1;
    });
    var body = studioHead("servers") + serverKpis();
    body += '<div class="table-card"><div class="table-toolbar"><label class="search">' + ico("Search") + '<input id="f-sq" data-model="sq" placeholder="Search by server name, endpoint or owner" aria-label="Search servers" value="' + esc(ui.sq) + '"></label>' +
      '<div class="table-actions"><button type="button" class="btn btn-secondary" data-act="menu" aria-haspopup="menu" aria-expanded="' + ui.menu + '">' + ico("filter") + "Filter" + (ui.sstatus !== "all" ? " (1)" : "") + ico("chevdown") + "</button>" + (ui.menu ? serverMenu() : "") +
      btn("New virtual MCP server", { kind: "primary", icon: "circleplus", href: "#/servers/new/details?fresh=1" }) + "</div></div>";
    if (!rows.length) {
      body += '<div class="empty"><img src="icons/ui/empty-not-found.svg" alt=""><h2 class="title-16">No servers match these filters</h2><p>Try a different search or clear the filters.</p>' + btn("Clear filters", { act: "clear-sfilters" }) + "</div>";
    } else {
      body += '<table class="dt"><colgroup><col style="width:27%"><col style="width:10%"><col style="width:9%"><col style="width:13%"><col style="width:16%"><col style="width:12%"><col style="width:13%"></colgroup><thead><tr>' +
        ["Server", "Audience", "Tools", "Owner", "Status", "Usage today", "Last updated"].map(sortHead).join("") + "</tr></thead><tbody>" +
        rows.map(function (s) {
          return '<tr data-href="#/servers?server=' + s.id + '"' + (params.server === s.id ? ' class="is-selected"' : "") + '><td><a class="cell-title" href="#/servers?server=' + s.id + '">' + esc(s.name) + '</a><div class="cell-sub">' + esc(endpointOf(s)) + "</div></td><td>" + (s.audience === "public" ? "Public" : "Internal") + "</td><td>" + plural(s.toolIds.length, "tool", "tools") +
            "</td><td>" + esc(s.owner) + "</td><td>" + serverStatusTag(s.status) + "</td><td>" + esc(s.usage) + "</td><td>" + esc(s.updated) + "</td></tr>";
        }).join("") + "</tbody></table>" + pager(1, 1);
    }
    body += "</div>";
    var rail = "";
    if (params.server) { var s = serverById(params.server); if (s) rail = serverRail(s, params); }
    return { crumbs: [{ label: "MCP Self-serve Studio", href: "#/tools" }, { label: "Virtual MCP servers" }], body: body, rail: rail };
  }
  function roleNames(ids) { return S.ROLES.filter(function (r) { return ids.indexOf(r.id) !== -1; }).map(function (r) { return r.name; }); }
  function serverMessage(s) {
    if (s.approvedToday) {
      var where = s.audience === "public" && s.products && s.products.length ? "Customers on " + listPhrase(s.products.map(productName)) + " " + listPhrase((s.plans || []).map(planName)) + " can now connect." : "AI clients can now connect.";
      return inline("success", "Approved by " + esc(s.approvedBy) + " today. " + esc(where));
    }
    if (s.status === "waiting") {
      if (me() === s.reviewer) return inline("info", esc(s.maker) + " sent this server for approval. Someone other than the maker must approve it before customers can connect." + (s.note ? "<br>Note: “" + esc(s.note) + "”" : ""));
      return inline("info", "Waiting on " + esc(s.reviewer) + " to approve. Changes are locked until they respond.");
    }
    if (s.changes) return inline("warning", esc(s.changes.reviewer) + " asked for changes: “" + esc(s.changes.reason) + "” Update the server, then send it for approval again.");
    if (s.status === "draft") return inline("info", "This server is a draft. Continue setup to pick its tools and access, then send it for approval.");
    return "";
  }
  function serverRail(s, params) {
    if (params.mode === "edit") return serverEditRail(s);
    if (params.mode === "reject") return serverRejectRail(s);
    var tab = params.tab || "overview";
    var base = "#/servers?server=" + s.id;
    var url = "https://" + endpointOf(s);
    var body = railHead(s.name, endpointOf(s), serverStatusTag(s.status) + tag(s.audience === "public" ? "Public" : "Internal", "grey") + tag(plural(s.toolIds.length, "tool", "tools"), "grey"));
    body += tabs([{ id: "overview", label: "Overview", href: base }, { id: "tools", label: "Tools (" + s.toolIds.length + ")", href: base + "&tab=tools" }, { id: "access", label: "Access", href: base + "&tab=access" }, { id: "usage", label: "Usage", href: base + "&tab=usage" }], tab);
    if (tab === "tools") {
      body += s.toolIds.length ? '<div class="rows">' + s.toolIds.map(toolById).filter(Boolean).map(function (t) {
        return '<a class="row" href="#/tools?tool=' + t.id + '"><span class="row-main"><span class="strong">' + esc(t.name) + '</span><span class="mono-sub">' + esc(t.id) + '</span></span><span class="tags">' + hintTag(t.safety) + statusTag(t.status) + "</span></a>";
      }).join("") + "</div>" : '<p class="empty-inline">No tools picked yet.</p>';
    } else if (tab === "access") {
      body += '<div class="facts"><div class="fact"><span class="fact-k">Audience</span><span class="fact-v">' + (s.audience === "public" ? "Public" : "Internal") + '</span></div><div class="fact"><span class="fact-k">Roles</span><span class="fact-v">' + esc(roleNames(s.roles).join(", ")) + "</span></div></div>" +
        '<div class="rail-section"><h3 class="section-title">Which roles can call each tool?</h3>' + roleSummary(s.roles) + "</div>" +
        (s.audience === "public" ? '<div class="stack-8"><span class="fact-k">Where customers can use it</span><div class="tags">' + ((s.products || []).map(function (p) { return tag(productName(p), "blue"); }).join("") + (s.plans || []).map(function (p) { return tag(planName(p), "blue"); }).join("") || '<span class="muted">Wherever all of its tools are available</span>') + "</div></div>" : "");
    } else if (tab === "usage") {
      body += s.status === "published" ? '<div class="facts"><div class="fact"><span class="fact-k">Calls today</span><span class="fact-v">' + esc(s.usage) + '</span></div><div class="fact"><span class="fact-k">Last updated</span><span class="fact-v">' + esc(s.updated) + "</span></div></div>" : '<p class="empty-inline">Usage appears once the server is live.</p>';
    } else {
      body += serverMessage(s);
      body += '<div class="rail-section"><h3 class="section-title">Connect an AI client</h3><p class="caption">' + (s.audience === "public" ? "Customers sign in with their Freshworks account. Roles and limits apply automatically." : "Freshworks AI agents connect with the server URL. Roles apply automatically.") + "</p>" +
        '<div class="stack-8"><span class="fact-k">Server URL</span><div class="url-row"><input class="control is-locked" readonly value="' + esc(url) + '" aria-label="Server URL">' + btn("Copy URL", { icon: "Copy", act: "copy-url", data: ' data-url="' + esc(url) + '"' }) + "</div></div>" +
        [["Claude", "Open Settings, then Connectors, choose Add custom connector, and paste the URL."], ["Cursor", "Add the URL as a new MCP server in Cursor settings."], ["Digital worker", "Choose this server in the digital worker's tool settings."]].map(function (c) {
          return '<div class="connect"><span class="strong">' + c[0] + '</span><span class="caption">' + c[1] + "</span></div>";
        }).join("") + "</div>";
      var mix = safetyMix(s.toolIds);
      body += '<div class="facts">' + [["Owner", s.owner], ["Audience", s.audience === "public" ? "Public" : "Internal"], ["Roles", roleNames(s.roles).join(", ")], ["Tools", s.toolIds.length + (mix ? " · " + mix : "")]].map(function (f) {
        return '<div class="fact"><span class="fact-k">' + f[0] + '</span><span class="fact-v">' + esc(f[1]) + "</span></div>";
      }).join("") + "</div>";
    }
    var foot;
    if (s.status === "waiting" && me() === s.reviewer) foot = btn("Ask for changes", { href: base + "&mode=reject" }) + btn("Approve", { kind: "primary", act: "approve-server", data: ' data-id="' + s.id + '"' });
    else if (s.status === "waiting") foot = btn("Withdraw request", { act: "withdraw-server", data: ' data-id="' + s.id + '"' });
    else if (s.status === "draft") foot = btn("Edit server", { href: base + "&mode=edit" }) + btn("Continue setup", { kind: "primary", href: "#/servers/new/details?fresh=1&resume=" + s.id });
    else foot = btn("Edit server", { href: base + "&mode=edit" }) + btn("View usage", { kind: "primary", href: base + "&tab=usage" });
    return railShell({ body: body, footer: foot });
  }
  function serverEditRail(s) {
    if (!ui.serverDraft || ui.serverDraft.id !== s.id) ui.serverDraft = { id: s.id, data: { name: s.name, description: s.description || "", owner: s.owner, roles: s.roles.slice() } };
    var d = ui.serverDraft.data;
    var taken = state.servers.some(function (x) { return x.id !== s.id && x.name.trim().toLowerCase() === d.name.trim().toLowerCase(); });
    var nameErr = !d.name.trim() ? "Add a server name." : taken ? "A server with this name already exists." : "";
    var body = railHead("Edit server", endpointOf(s), "");
    body += '<div class="form">' + field("Server name", input("sedit.name", d.name, { error: nameErr }), "Shown to people. Keep it short and specific.", nameErr) +
      field("Endpoint", input("sedit.endpoint", endpointOf(s), { locked: true }), "AI clients already connect here, so it can't change.") +
      field("Description", textarea("sedit.description", d.description, { rows: 3 })) +
      field("Owner", select("sedit.owner", d.owner, S.OWNERS)) +
      '<div class="section"><h3 class="section-title">Who can connect?</h3><p class="caption">Freshworks\' central roles. Each customer\'s own roles map to these.</p><div class="check-grid is-3">' +
      S.ROLES.map(function (r) { return checkbox('data-act="sedit-role" data-value="' + r.id + '"', d.roles.indexOf(r.id) !== -1, r.name, r.sub); }).join("") + "</div>" +
      (!d.roles.length ? '<p class="field-help is-error">Pick at least one role.</p>' : "") + "</div></div>";
    return railShell({ body: body, footer: btn("Cancel", { href: "#/servers?server=" + s.id }) + btn("Save changes", { kind: "primary", act: "save-server", data: ' data-id="' + s.id + '"', disabled: !!nameErr || !d.roles.length }) });
  }
  function serverRejectRail(s) {
    if (!ui.sreject || ui.sreject.id !== s.id) ui.sreject = { id: s.id, reason: "" };
    var body = railHead("Ask for changes", s.name + " · sent by " + (s.maker || ""), "");
    body += '<div class="form">' + field("What should change?", textarea("sreject.reason", ui.sreject.reason, { rows: 4, placeholder: "Requesters shouldn't be able to create tickets through this server." }), "The maker sees this on the server and can send it again after editing.") + "</div>";
    return railShell({ body: body, footer: btn("Cancel", { href: "#/servers?server=" + s.id }) + btn("Send back", { kind: "primary", act: "send-back-server", data: ' data-id="' + s.id + '"', disabled: ui.sreject.reason.trim().length < 3 }) });
  }

  /* =====================================================================
     Create new MCP server (U6.3 to U6.11). Full page, three steps.
     ===================================================================== */
  var SERVER_STEPS = [{ id: "details", label: "Details" }, { id: "tools", label: "Tools" }, { id: "access", label: "Access" }];
  function serverWizard() {
    if (!wiz.server) wiz.server = { resume: null, name: "", description: "", owner: "ITSM Platform", audience: "public", toolIds: [], showAll: false, readOnly: false, removed: [], roles: ["admin", "agent", "requester"], roleMode: "recommended", matrix: {}, narrow: false, products: null, plans: null, reviewer: "", note: "", touched: false };
    return wiz.server;
  }
  function startServerWizard(params) {
    wiz.server = null;
    var sw = serverWizard();
    var src = params.resume ? serverById(params.resume) : null;
    if (src) {
      Object.assign(sw, { resume: src.id, name: src.name, description: src.description || "", owner: src.owner, audience: src.audience, toolIds: src.toolIds.slice(), roles: src.roles.slice(), products: src.products ? src.products.slice() : null, plans: src.plans ? src.plans.slice() : null, narrow: !!src.products });
    }
    if (params.tool && toolById(params.tool)) {
      var t = toolById(params.tool);
      sw.toolIds = [t.id];
      if (t.access === "internal") sw.audience = "internal";
    }
  }
  function serverNameError(sw) {
    var n = sw.name.trim();
    if (!n) return sw.touched ? "Add a server name." : "";
    var dup = state.servers.filter(function (s) { return s.id !== sw.resume && s.status !== "draft" && (s.name.trim().toLowerCase() === n.toLowerCase() || s.id === slug(n)); })[0];
    return dup ? "A server with this name already exists. Try something more specific, like “ITSM ticket resolver”." : "";
  }
  function eligible(t, audience) { return audience === "public" ? t.access !== "internal" : t.access !== "external"; }
  function recommended(t, roles) {
    var base = t.safety === "read" ? ["admin", "agent", "requester"] : t.safety === "write" ? ["admin", "agent"] : ["admin"];
    if (t.roleCeiling && t.roleCeiling[t.safety]) base = base.filter(function (r) { return t.roleCeiling[t.safety].indexOf(r) !== -1; });
    return base.filter(function (r) { return roles.indexOf(r) !== -1; });
  }
  function rolesPhrase(ids) {
    var names = roleNames(ids).map(function (n) { return n.toLowerCase() + "s"; });
    if (!names.length) return "Nobody";
    if (names.length === 3) return "Everyone: " + listPhrase(names);
    if (names.length === 1) return names[0].charAt(0).toUpperCase() + names[0].slice(1) + " only";
    var p = listPhrase(names);
    return p.charAt(0).toUpperCase() + p.slice(1);
  }
  function roleSummary(roles) {
    var probe = function (safety) { return recommended({ safety: safety }, roles); };
    return '<div class="summary-box">' + [["Read tools", "read"], ["Write tools", "write"], ["Delete tools", "delete"]].map(function (r) {
      return '<span class="strong">' + r[0] + "</span><span>" + esc(rolesPhrase(probe(r[1]))) + "</span>";
    }).join("") + "</div>";
  }
  function availableWhere(ids) {
    var tools = ids.map(toolById).filter(function (t) { return t && t.access !== "internal"; });
    if (!tools.length) return { products: [], plans: [] };
    var inter = function (key) { return tools.reduce(function (acc, t) { return acc.filter(function (x) { return (t[key] || []).indexOf(x) !== -1; }); }, tools[0][key].slice()); };
    return { products: inter("products"), plans: inter("plans") };
  }
  function cellOn(src, t) {
    return src.roleMode === "custom" && src.matrix[t.id] ? src.matrix[t.id] : recommended(t, src.roles);
  }
  function roleSection(src, scope, ids) {
    var html = '<div class="section"><h3 class="section-title">Who can connect?</h3><p class="caption">Freshworks\' central roles. Each customer\'s own roles map to these.</p><div class="check-grid is-3">' +
      S.ROLES.map(function (r) { return checkbox('data-act="role-pick" data-scope="' + scope + '" data-value="' + r.id + '"', src.roles.indexOf(r.id) !== -1, r.name, r.sub); }).join("") + "</div>" +
      (!src.roles.length ? '<p class="field-help is-error">Pick at least one role.</p>' : "") + "</div>";
    var custom = src.roleMode === "custom";
    html += '<div class="section"><div class="row-between"><div class="inline-flex"><h3 class="section-title">Which roles can call each tool?</h3>' + tag(custom ? "Customized" : "Recommended", custom ? "orange" : "green") + "</div>" +
      btn(custom ? "Reset to recommended" : "Customize", { kind: "link", act: custom ? "role-reset" : "role-custom", data: ' data-scope="' + scope + '"' }) + "</div>";
    if (!custom) html += roleSummary(src.roles);
    else {
      html += '<div class="table-card"><table class="matrix"><thead><tr><th>Tool</th><th>Hint</th>' + S.ROLES.map(function (r) { return '<th class="c">' + r.name + "</th>"; }).join("") + "</tr></thead><tbody>" +
        ids.map(toolById).filter(Boolean).map(function (t) {
          var on = cellOn(src, t);
          var ceiling = recommended(Object.assign({}, t, { safety: "read" }), src.roles);
          if (t.roleCeiling && t.roleCeiling[t.safety]) ceiling = ceiling.filter(function (r) { return t.roleCeiling[t.safety].indexOf(r) !== -1; });
          return "<tr><td>" + esc(t.name) + "</td><td>" + hintTag(t.safety) + "</td>" + S.ROLES.map(function (r) {
            var allowed = src.roles.indexOf(r.id) !== -1 && (!t.roleCeiling || ceiling.indexOf(r.id) !== -1);
            return '<td class="c">' + (allowed ? '<input type="checkbox" data-act="matrix-cell" data-scope="' + scope + '" data-tool="' + t.id + '" data-role="' + r.id + '" aria-label="' + esc(r.name + " can call " + t.name) + '"' + (on.indexOf(r.id) !== -1 ? " checked" : "") + ">" : '<span class="lock" title="Not allowed for this role">' + ico("Lock") + "</span>") + "</td>";
          }).join("") + "</tr>";
        }).join("") + "</tbody></table></div>";
    }
    return html + "</div>";
  }
  function whereSection(src, scope, ids) {
    var w = availableWhere(ids);
    var html = '<div class="section"><div class="row-between"><div class="section" style="gap:0"><h3 class="section-title">Where customers can use it</h3><p class="caption">Worked out from the tools you picked: wherever all of them are available.</p></div>' +
      (w.products.length && !src.narrow ? btn("Narrow it down", { kind: "link", act: "narrow", data: ' data-scope="' + scope + '"' }) : "") + "</div>";
    if (!w.products.length || !w.plans.length) return html + inline("warning", "The tools you picked don't share a product and plan, so customers couldn't use this server anywhere. Go back to Tools and change your picks.") + "</div>";
    if (!src.narrow) return html + '<div class="tags">' + w.products.map(function (p) { return tag(productName(p), "blue"); }).join("") + w.plans.map(function (p) { return tag(planName(p), "blue"); }).join("") + "</div></div>";
    var products = (src.products || w.products).filter(function (p) { return w.products.indexOf(p) !== -1; });
    var plans = (src.plans || w.plans).filter(function (p) { return w.plans.indexOf(p) !== -1; });
    html += '<div class="check-grid">' + w.products.map(function (p) { return checkbox('data-act="where-product" data-scope="' + scope + '" data-value="' + p + '"', products.indexOf(p) !== -1, productName(p)); }).join("") + "</div>" +
      '<div class="check-grid">' + w.plans.map(function (p) { return checkbox('data-act="where-plan" data-scope="' + scope + '" data-value="' + p + '"', plans.indexOf(p) !== -1, planName(p)); }).join("") + "</div>" +
      (!products.length || !plans.length ? '<p class="field-help is-error">Pick at least one product and one plan.</p>' : "");
    return html + "</div>";
  }
  function serverIssues(sw) {
    return sw.toolIds.map(toolById).filter(Boolean).map(function (t) {
      if (t.status === "deprecated") return t.name + " was deprecated by its owner, so this server can't be sent yet. Go back to Tools to remove or replace it.";
      if (t.status === "draft") return t.name + " is still a draft, so this server can't be sent yet. Run validation on it, or go back to Tools to remove it.";
      return "";
    }).filter(Boolean);
  }

  function viewServerWizard(step, params) {
    var sw = serverWizard();
    var nameErr = serverNameError(sw);
    var detailsOk = sw.name.trim() && !nameErr;
    if (step !== "details" && !detailsOk) step = "details";
    if (step === "access" && !sw.toolIds.length) step = "tools";
    var sub = step === "tools" && !sw.readOnly ? "Pick the tools this server exposes. Click any tool to review its settings and role access." : "Bundle registry tools into one endpoint for a use case, audience and set of roles.";
    var head = '<div class="page-head"><h1 class="page-title">Create new MCP server</h1><p class="page-sub">' + sub + "</p></div>";
    var v = step === "tools" ? serverTools(sw, params) : step === "access" ? serverAccess(sw) : serverDetails(sw, nameErr);
    return { crumbs: [{ label: "MCP Self-serve Studio", href: "#/tools" }, { label: "Virtual MCP servers", href: "#/servers" }, { label: "Create new MCP server" }], body: head + '<div class="wizard">' + stepper(SERVER_STEPS, step, function (id) { return "#/servers/new/" + id; }) + v.body + "</div>", footer: v.footer, rail: v.rail || "" };
  }
  function serverDetails(sw, nameErr) {
    var html = '<div class="form" style="max-width:724px">' +
      field("Server name", input("srv.name", sw.name, { placeholder: "Ticket resolver", error: nameErr }), "Shown to people. Keep it short and specific.", nameErr) +
      field("Endpoint", input("srv.endpoint", "mcp.freshworks.com/v/" + (slug(sw.name) || "your-server"), { locked: true }), "Generated from the name. AI clients connect here.") +
      field("Description", textarea("srv.description", sw.description, { rows: 3, placeholder: "What this server helps AI agents do." })) +
      field("Owner", select("srv.owner", sw.owner, S.OWNERS)) + "</div>" +
      '<div class="section"><h2 class="section-title">Who will connect to this server?</h2><p class="caption">This decides which tools you can add in the next step.</p></div>' +
      '<div class="choices is-2" role="radiogroup" aria-label="Who will connect to this server?">' +
      choice(sw.audience === "internal", "srv-audience", "internal", "aud-internal", "Internal", "Freshworks AI agents, like Freddy and digital workers. Uses internal tools.") +
      choice(sw.audience === "public", "srv-audience", "public", "aud-external", "Public", "Customers' own AI clients, like Claude or Cursor. Uses external tools only.") + "</div>";
    var ok = sw.name.trim() && !nameErr;
    return { body: html, footer: { note: "Step 1 of 3", actions: btn("Cancel", { href: "#/servers" }) + btn("Continue", { kind: "primary", act: "srv-continue", disabled: !ok && sw.touched }) } };
  }
  function serverTools(sw, params) {
    var pool = orderedTools().filter(function (t) { return sw.showAll || (eligible(t, sw.audience) && t.status !== "deprecated"); });
    var html = "";
    if (sw.readOnly && sw.removed.length) html += inline("info", "Read-only mode is on. Tools that change data can't be added, so " + esc(listPhrase(sw.removed.map(function (id) { var t = toolById(id); return t ? t.name : id; }))) + (sw.removed.length === 1 ? " was" : " were") + " removed.");
    html += '<div class="row-between"><div class="section" style="gap:0"><h2 class="section-title">Pick tools</h2><p class="caption">Showing tools you can use in ' + (sw.audience === "public" ? "a public" : "an internal") + " server. Each one you select is added to this server.</p></div></div>";
    html += '<div class="table-card"><div class="table-toolbar"><label class="search is-sm">' + ico("Search") + '<input id="f-tq" data-model="tq" placeholder="Filter tools" aria-label="Filter tools" value="' + esc(ui.tq) + '"></label><div class="table-actions">' +
      checkbox('data-act="srv-showall"', sw.showAll, "Show tools not available to this audience") +
      '<label class="toggle"><input type="checkbox" data-act="srv-readonly"' + (sw.readOnly ? " checked" : "") + '><span class="toggle-track"></span><span>Read-only mode</span></label></div></div>';
    var q = ui.tq.trim().toLowerCase();
    var rows = pool.filter(function (t) { return !q || (t.name + " " + t.id + " " + t.module).toLowerCase().indexOf(q) !== -1; });
    html += '<table class="dt"><colgroup><col style="width:52px"><col style="width:38%"><col style="width:14%"><col style="width:18%"><col></colgroup><thead><tr><th class="col-check"><span class="sr-only">Select</span></th>' + ["Tool", "Hint", "Module", "Access"].map(sortHead).join("") + "</tr></thead><tbody>" +
      (rows.length ? rows.map(function (t) {
        var notFor = !eligible(t, sw.audience) || t.status === "deprecated";
        var changes = sw.readOnly && t.safety !== "read";
        var off = notFor || changes;
        var accessCell = changes ? tag("Changes data", "orange") : !eligible(t, sw.audience) ? tag("Not for " + (sw.audience === "public" ? "public" : "internal") + " servers", "grey") : t.status === "deprecated" ? statusTag("deprecated") : esc(ACCESS[t.access]);
        return '<tr data-href="' + (off ? "" : "#/servers/new/tools?tool=" + t.id) + '" class="' + (off ? "is-off is-static" : "") + (params.tool === t.id ? " is-selected" : "") + '"><td class="col-check"><input type="checkbox" data-act="srv-tool" data-id="' + t.id + '" aria-label="Add ' + esc(t.name) + '"' + (sw.toolIds.indexOf(t.id) !== -1 ? " checked" : "") + (off ? " disabled" : "") + '></td><td><span class="cell-title">' + esc(t.name) + '</span><div class="cell-sub">' + esc(t.id) + "</div></td><td>" + hintTag(t.safety) + "</td><td>" + esc(t.module) + "</td><td>" + accessCell + "</td></tr>";
      }).join("") : '<tr class="is-static"><td colspan="5" class="muted">No tools match this filter.</td></tr>') + "</tbody></table></div>";
    var n = sw.toolIds.length, mix = safetyMix(sw.toolIds);
    var rail = "";
    if (params.tool && toolById(params.tool)) rail = serverToolRail(sw, toolById(params.tool), params);
    return { body: html, rail: rail, footer: { note: n ? plural(n, "tool", "tools") + " selected · " + mix : "No tools selected", actions: btn("Back", { href: "#/servers/new/details" }) + btn(n ? "Continue with " + plural(n, "tool", "tools") : "Continue", { kind: "primary", href: "#/servers/new/access", disabled: !n }) } };
  }
  function serverToolRail(sw, t, params) {
    if (!ui.roleDraft || ui.roleDraft.tool !== t.id) ui.roleDraft = { tool: t.id, roles: sw.roles.slice(), roleMode: sw.roleMode, matrix: clone(sw.matrix), narrow: sw.narrow, products: sw.products ? sw.products.slice() : null, plans: sw.plans ? sw.plans.slice() : null };
    var d = ui.roleDraft;
    var inServer = sw.toolIds.indexOf(t.id) !== -1;
    var ids = inServer ? sw.toolIds : sw.toolIds.concat([t.id]);
    var tab = params.rtab || "details";
    var base = "#/servers/new/tools?tool=" + t.id;
    var body = railHead(t.name, t.id + " · " + HINT[t.safety][0] + " · " + (inServer ? "in this server" : "not in this server yet"), toolTags(t));
    body += tabs([{ id: "details", label: "Details", href: base }, { id: "roles", label: "Role access", href: base + "&rtab=roles" }], tab);
    if (tab === "roles") {
      body += roleSection(d, "rail", ids);
      if (sw.audience === "public") body += whereSection(d, "rail", ids);
    } else {
      body += toolFacts(t) + '<div class="rail-section"><h3 class="section-title">Description AI clients see</h3>' + ((t.description || "").trim() ? '<div class="text-box">' + esc(t.description) + "</div>" : '<div class="text-box muted">Not set yet.</div>') + "</div>" +
        '<div class="rail-section"><h3 class="section-title">Inputs</h3>' + inputsTable(t.inputs, null) + "</div>";
    }
    return railShell({ body: body, footer: btn("Cancel", { href: "#/servers/new/tools" }) + btn("Apply to server", { kind: "primary", act: "apply-roles", data: ' data-id="' + t.id + '"', disabled: !d.roles.length }) });
  }
  function serverAccess(sw) {
    var issues = serverIssues(sw);
    var html = issues.map(function (m) { return inline("error", esc(m), btn("Go to Tools", { kind: "link", href: "#/servers/new/tools" })); }).join("");
    html += roleSection(sw, "wiz", sw.toolIds);
    var w = availableWhere(sw.toolIds);
    var whereOk = true;
    if (sw.audience === "public") {
      html += whereSection(sw, "wiz", sw.toolIds);
      whereOk = w.products.length && w.plans.length;
      if (sw.narrow) {
        var pr = (sw.products || w.products).filter(function (p) { return w.products.indexOf(p) !== -1; });
        var pl = (sw.plans || w.plans).filter(function (p) { return w.plans.indexOf(p) !== -1; });
        whereOk = whereOk && pr.length && pl.length;
      }
      var options = S.REVIEWERS.filter(function (r) { return r.name !== me(); });
      if (!sw.reviewer || !options.some(function (r) { return r.name === sw.reviewer; })) sw.reviewer = options[0].name;
      html += '<div class="section"><h3 class="section-title">Approval</h3><p class="caption">Public servers need a second person\'s approval before customers can use them.</p></div><div class="form" style="max-width:724px">' +
        field("Reviewer", select("srv.reviewer", sw.reviewer, options.map(function (r) { return { value: r.name, label: r.name + " · " + r.team }; }))) +
        field("Note for the reviewer (optional)", textarea("srv.note", sw.note, { rows: 2, placeholder: "Ticket resolution tools. Requesters can only read." })) + "</div>";
    }
    var ok = !issues.length && sw.roles.length && whereOk;
    var note = issues.length ? plural(issues.length, "issue", "issues") + " to fix" : "Step 3 of 3 · " + (sw.audience === "public" ? "Public server" : "Internal server");
    return { body: html, footer: { note: note, actions: btn("Back", { href: "#/servers/new/tools" }) + btn(sw.audience === "public" ? "Send for approval" : "Publish server", { kind: "primary", act: "srv-send", disabled: !ok }) } };
  }
  function sendServer() {
    var sw = serverWizard();
    var draftTwin = state.servers.filter(function (x) { return x.status === "draft" && (x.id === slug(sw.name) || x.name.trim().toLowerCase() === sw.name.trim().toLowerCase()); })[0];
    var id = sw.resume || (draftTwin ? draftTwin.id : slug(sw.name));
    var w = availableWhere(sw.toolIds);
    var pub = sw.audience === "public";
    var s = {
      id: id, name: sw.name.trim(), audience: sw.audience, owner: sw.owner, description: sw.description, toolIds: sw.toolIds.slice(), roles: sw.roles.slice(), roleMode: sw.roleMode, matrix: clone(sw.matrix),
      products: pub ? (sw.narrow && sw.products ? sw.products.filter(function (p) { return w.products.indexOf(p) !== -1; }) : w.products) : [],
      plans: pub ? (sw.narrow && sw.plans ? sw.plans.filter(function (p) { return w.plans.indexOf(p) !== -1; }) : w.plans) : [],
      status: pub ? "waiting" : "published", usage: pub ? "Not live" : "Just went live", updated: "Just now", maker: me(), reviewer: pub ? sw.reviewer : null, note: sw.note
    };
    var idx = state.servers.map(function (x) { return x.id; }).indexOf(id);
    if (idx === -1) state.servers.push(s); else state.servers[idx] = s;
    wiz.server = null;
    if (pub) toast({ kind: "info", title: "Sent for approval", text: s.reviewer + " will review " + s.name + ". Changes are locked until they respond.", link: { label: "View request", href: "#/servers?server=" + s.id } });
    else toast({ title: "Server is live", text: "Freshworks AI agents can connect at " + endpointOf(s) + ".", link: { label: "View server", href: "#/servers?server=" + s.id } });
    go("#/servers");
  }

  /* =====================================================================
     Router, render, events
     ===================================================================== */
  var editUsed = false;
  function routeView(r) {
    var p = r.parts, params = r.params;
    if (params.fresh || params.status) {
      if (params.fresh && p[0] === "tools") wiz.tool = null;
      if (params.fresh && p[0] === "servers") startServerWizard(params);
      if (params.status) { ui.status = STATUS[params.status] ? params.status : "all"; ui.page = 1; }
      var clean = Object.assign({}, params); delete clean.fresh; delete clean.status; delete clean.resume; delete clean.tool;
      var qs = new URLSearchParams(clean).toString();
      history.replaceState(null, "", "#/" + p.join("/") + (qs ? "?" + qs : ""));
      return routeView(route());
    }
    if (p[0] === "tools" && p[1] === "new") return viewToolWizard(p[2] || "source", params);
    if (p[0] === "servers" && p[1] === "new") return viewServerWizard(p[2] || "details", params);
    if (p[0] === "servers") return viewServers(params);
    return viewTools(params);
  }
  var lastHash = null;
  function render() {
    var r = route();
    var hash = location.hash;
    var active = document.activeElement;
    var focusId = active && active.id ? active.id : null;
    var selStart = null, selEnd = null;
    try { if (focusId) { selStart = active.selectionStart; selEnd = active.selectionEnd; } } catch (e) { /* not a text field */ }
    var panel = document.querySelector(".panel-body"), railBody = document.querySelector(".rail-body");
    var keep = hash === lastHash;
    var samePage = lastHash && hash.split("?")[0] === lastHash.split("?")[0];
    var scroll = { panel: panel ? panel.scrollTop : 0, rail: railBody ? railBody.scrollTop : 0 };
    editUsed = false;
    var view = routeView(r);
    if (!editUsed) { ui.draft = null; ui.inputDraft = null; }
    if (!r.params.tool || (r.parts[0] === "servers" && r.parts[1] === "new" && !r.params.tool)) { if (!(r.parts[1] === "new" && r.params.tool)) ui.roleDraft = null; }
    if (!(r.params.mode === "edit" && r.params.server)) ui.serverDraft = null;
    document.getElementById("app").innerHTML = shell(view);
    document.body.classList.toggle("has-rail", !!view.rail);
    Array.prototype.forEach.call(document.querySelectorAll("[data-indeterminate]"), function (el) { el.indeterminate = true; });
    var np = document.querySelector(".panel-body"), nr = document.querySelector(".rail-body");
    if (np && (keep || samePage)) np.scrollTop = scroll.panel;
    if (nr && keep) nr.scrollTop = scroll.rail;
    if (focusId) {
      var el = document.getElementById(focusId);
      if (el) { el.focus(); try { if (selStart != null) el.setSelectionRange(selStart, selEnd); } catch (e) { /* ignore */ } }
    } else if (view.rail && !keep) {
      var title = document.getElementById("rail-title");
      if (title) { title.setAttribute("tabindex", "-1"); title.focus({ preventScroll: true }); }
    }
    lastHash = hash;
    persist();
  }
  function closeRailHref() {
    var r = route();
    var drop = { tool: null, mode: null, tab: null, etab: null, input: null, edit: null, server: null, rtab: null };
    if (r.parts[0] === "tools" && r.parts[1] === "new") drop.tool = undefined;
    return hrefWith(drop);
  }

  function setModel(path, value) {
    var bits = path.split("."), root = bits[0], key = bits[1];
    var tw = wiz.tool, sw = wiz.server;
    if (root === "q") { ui.q = value; ui.page = 1; }
    else if (root === "sq") ui.sq = value;
    else if (root === "tq") ui.tq = value;
    else if (root === "opfilter" && tw) tw.filter = value;
    else if (root === "ep" && tw) { tw.ep[key] = value; tw.epError = ""; }
    else if (root === "draft" && ui.draft) ui.draft.data[key] = value;
    else if (root === "input" && ui.inputDraft) { ui.inputDraft.data[key] = value; ui.inputDraft.data.touched = true; if (key === "in" && value === "path") ui.inputDraft.data.required = true; }
    else if (root === "request" && ui.request) ui.request[key] = value;
    else if (root === "reject" && ui.reject) ui.reject[key] = value;
    else if (root === "sreject" && ui.sreject) ui.sreject[key] = value;
    else if (root === "sedit" && ui.serverDraft && key !== "endpoint") ui.serverDraft.data[key] = value;
    else if (root === "srv" && sw && key !== "endpoint") { sw[key] = value; if (key === "name") sw.touched = true; }
    else return false;
    return true;
  }
  function toggleIn(list, v) { var i = list.indexOf(v); if (i === -1) list.push(v); else list.splice(i, 1); return list; }
  function roleSrc(scope) { return scope === "rail" ? ui.roleDraft : serverWizard(); }
  function ensureMatrix(src, ids) {
    if (src.roleMode === "custom") return;
    src.roleMode = "custom";
    ids.map(toolById).filter(Boolean).forEach(function (t) { src.matrix[t.id] = recommended(t, src.roles); });
  }
  function currentIds(scope) {
    var sw = serverWizard();
    if (scope === "rail" && ui.roleDraft && sw.toolIds.indexOf(ui.roleDraft.tool) === -1) return sw.toolIds.concat([ui.roleDraft.tool]);
    return sw.toolIds;
  }
  var currentEdit = null;
  var _editRail = editRail;
  editRail = function (ctx, params) { editUsed = true; currentEdit = ctx; return _editRail(ctx, params); };

  function handleAct(el, ev) {
    var act = el.getAttribute("data-act");
    var id = el.getAttribute("data-id");
    var value = el.getAttribute("data-value");
    var scope = el.getAttribute("data-scope");
    var t = id ? toolById(id) : null;
    var tw = wiz.tool, sw = wiz.server;
    switch (act) {
      case "rail-close": go(closeRailHref()); return;
      case "toast-close": ui.toast = null; if (el.tagName === "A") return; break;
      case "persona": state.persona = (state.persona + 1) % S.PERSONAS.length; toast({ kind: "info", title: "Signed in as " + me(), text: persona().role + ". Click the avatar to switch back." }); break;
      case "menu": ui.menu = !ui.menu; break;
      case "filter": ui.status = value; ui.page = 1; ui.menu = false; break;
      case "sfilter": ui.sstatus = value; ui.menu = false; break;
      case "clear-filters": ui.status = "all"; ui.q = ""; ui.page = 1; break;
      case "clear-sfilters": ui.sstatus = "all"; ui.sq = ""; break;
      case "page": ui.page = Number(el.getAttribute("data-page")); break;
      case "validate-tool": t.status = "validated"; t.history.validated = "Just now"; t.updated = "Just now"; toast({ title: "Validation passed", text: "All 4 checks passed. Promote " + t.name + " to staging to test it." }); break;
      case "promote-tool": t.status = "staging"; t.history.staging = "Today"; t.updated = "Just now"; toast({ title: "Promoted to staging", text: t.name + " is in staging." }); break;
      case "promote-internal": t.status = "production"; t.history.production = "Today"; t.updated = "Just now"; t.justApproved = null; toast({ title: "In production", text: t.name + " is live for internal servers. Changes reach the gateway in about 2 minutes." }); break;
      case "send-request": {
        var rv = S.REVIEWERS.filter(function (r) { return r.name === ui.request.reviewer; })[0];
        t.review = { status: "pending", reviewer: rv.name, team: rv.team, maker: me(), when: "just now", note: ui.request.note.trim() };
        ui.request = null;
        toast({ kind: "info", title: "Sent for approval", text: rv.name + " will review " + t.name + ". You'll be notified when they respond." });
        go("#/tools?tool=" + t.id); return;
      }
      case "approve-tool": t.status = "production"; t.history.production = "Today"; t.justApproved = me(); t.review = null; t.updated = "Just now"; toast({ title: "Approved", text: t.name + " is in Production." }); break;
      case "withdraw-tool": t.review = null; toast({ kind: "info", title: "Request withdrawn", text: t.name + " stays in staging." }); break;
      case "send-back": t.review.status = "changes"; t.review.reason = ui.reject.reason.trim(); ui.reject = null; toast({ kind: "info", title: "Sent back", text: t.review.maker + " will see your feedback on " + t.name + "." }); go("#/tools?tool=" + t.id); return;
      case "draft-safety": ui.draft.data.safety = value; break;
      case "draft-access": ui.draft.data.access = value; break;
      case "save-draft": {
        var ctx = currentEdit;
        if (!ctx) return;
        var d = clone(ui.draft.data);
        ctx.save(d); ui.draft = null; go(ctx.cancel); return;
      }
      case "save-input": {
        var ctx2 = currentEdit, idx = Number(el.getAttribute("data-index"));
        var inp = clone(ui.inputDraft.data);
        if (!(inp.name || "").trim()) { ui.inputDraft.data.touched = true; break; }
        delete inp.touched;
        if (idx >= ui.draft.data.inputs.length) ui.draft.data.inputs.push(inp); else ui.draft.data.inputs[idx] = inp;
        ui.inputDraft = null; go(ctx2.base + "&etab=inputs"); return;
      }
      case "remove-input": ui.draft.data.inputs.splice(Number(el.getAttribute("data-index")), 1); ui.inputDraft = null; go(currentEdit.base + "&etab=inputs"); return;
      case "source": tw.source = value; break;
      case "mode": tw.mode = value; break;
      case "sample-spec": sampleSpec(tw); break;
      case "add-endpoint": addEndpoint(tw); break;
      case "remove-endpoint": tw.endpoints.splice(Number(el.getAttribute("data-index")), 1); break;
      case "pick-op": tw.selected = el.getAttribute("data-key"); go(hrefWith({ edit: null, etab: null, input: null })); return;
      case "wiz-access": tw.access = value; break;
      case "create-tools": createTools(); return;
      case "copy-url": {
        var url = el.getAttribute("data-url");
        if (navigator.clipboard) navigator.clipboard.writeText(url).catch(function () {});
        toast({ title: "URL copied", text: url }); break;
      }
      case "approve-server": {
        var s = serverById(id);
        s.status = "published"; s.approvedBy = me(); s.approvedToday = true; s.usage = "Just went live"; s.updated = "Just now"; s.changes = null;
        toast({ title: "Server is live", text: s.name + " is published." }); break;
      }
      case "withdraw-server": { var s2 = serverById(id); s2.status = "draft"; s2.usage = "Not live"; toast({ kind: "info", title: "Request withdrawn", text: s2.name + " is back to draft." }); break; }
      case "send-back-server": { var s3 = serverById(id); s3.changes = { reviewer: me(), reason: ui.sreject.reason.trim() }; s3.status = "draft"; s3.usage = "Not live"; ui.sreject = null; toast({ kind: "info", title: "Sent back", text: s3.maker + " will see your feedback on " + s3.name + "." }); go("#/servers?server=" + s3.id); return; }
      case "save-server": {
        var s4 = serverById(id), sd = ui.serverDraft.data;
        s4.name = sd.name.trim(); s4.description = sd.description; s4.owner = sd.owner; s4.roles = sd.roles.slice(); s4.updated = "Just now";
        ui.serverDraft = null; toast({ title: "Server updated", text: s4.name + " is saved." }); go("#/servers?server=" + s4.id); return;
      }
      case "srv-audience": sw.audience = value; sw.toolIds = sw.toolIds.filter(function (x) { var tt = toolById(x); return tt && eligible(tt, value); }); break;
      case "srv-continue": sw.touched = true; if (sw.name.trim() && !serverNameError(sw)) { go("#/servers/new/tools"); return; } break;
      case "role-custom": ensureMatrix(roleSrc(scope), currentIds(scope)); break;
      case "role-reset": { var rs = roleSrc(scope); rs.roleMode = "recommended"; rs.matrix = {}; break; }
      case "narrow": roleSrc(scope).narrow = true; break;
      case "apply-roles": {
        var rd = ui.roleDraft;
        sw.roles = rd.roles.slice(); sw.roleMode = rd.roleMode; sw.matrix = clone(rd.matrix); sw.narrow = rd.narrow; sw.products = rd.products; sw.plans = rd.plans;
        var tool = toolById(rd.tool);
        if (sw.toolIds.indexOf(rd.tool) === -1 && !(sw.readOnly && tool.safety !== "read")) sw.toolIds.push(rd.tool);
        ui.roleDraft = null; toast({ title: "Applied to server", text: tool.name + " and its role access are saved in this server." }); go("#/servers/new/tools"); return;
      }
      case "srv-send": sendServer(); return;
      default: return;
    }
    render();
  }
  function handleCheck(el) {
    var act = el.getAttribute("data-act");
    var value = el.getAttribute("data-value");
    var scope = el.getAttribute("data-scope");
    var tw = wiz.tool, sw = wiz.server;
    switch (act) {
      case "pick-product": case "pick-plan": {
        var key = act === "pick-product" ? "products" : "plans";
        var target = scope === "wiz" ? tw : ui.draft.data;
        toggleIn(target[key], value); break;
      }
      case "input-required": ui.inputDraft.data.required = el.checked; break;
      case "op": { var op = tw.ops.filter(function (o) { return o.key === el.getAttribute("data-key"); })[0]; if (op) op.selected = el.checked; break; }
      case "ops-all": {
        var q = tw.filter.trim().toLowerCase();
        tw.ops.forEach(function (o) { if (!o.existing && (!q || (o.method + " " + o.path + " " + o.summary).toLowerCase().indexOf(q) !== -1)) o.selected = el.checked; });
        break;
      }
      case "sedit-role": toggleIn(ui.serverDraft.data.roles, value); break;
      case "srv-tool": { toggleIn(sw.toolIds, el.getAttribute("data-id")); break; }
      case "srv-showall": sw.showAll = el.checked; break;
      case "srv-readonly": {
        sw.readOnly = el.checked;
        if (sw.readOnly) {
          sw.removed = sw.toolIds.filter(function (x) { var tt = toolById(x); return tt && tt.safety !== "read"; });
          sw.toolIds = sw.toolIds.filter(function (x) { return sw.removed.indexOf(x) === -1; });
        } else sw.removed = [];
        break;
      }
      case "role-pick": {
        var src = roleSrc(scope);
        toggleIn(src.roles, value);
        if (src.roleMode === "custom") Object.keys(src.matrix).forEach(function (k) { src.matrix[k] = src.matrix[k].filter(function (r) { return src.roles.indexOf(r) !== -1; }); });
        break;
      }
      case "matrix-cell": {
        var src2 = roleSrc(scope);
        ensureMatrix(src2, currentIds(scope));
        var tid = el.getAttribute("data-tool");
        if (!src2.matrix[tid]) src2.matrix[tid] = recommended(toolById(tid), src2.roles);
        toggleIn(src2.matrix[tid], el.getAttribute("data-role"));
        break;
      }
      case "where-product": case "where-plan": {
        var src3 = roleSrc(scope);
        var w = availableWhere(currentIds(scope));
        var k2 = act === "where-product" ? "products" : "plans";
        if (!src3[k2]) src3[k2] = w[k2].slice();
        toggleIn(src3[k2], value); break;
      }
      default: return;
    }
    render();
  }
  function readSpec(file) {
    var tw = toolWizard();
    if (!file) return;
    if (file.size > 40 * 1024 * 1024) { tw.parseError = file.name + " is larger than 40MB. Upload a smaller spec."; render(); return; }
    var reader = new FileReader();
    reader.onload = function () { parseSpecFile(tw, file, String(reader.result || "")); render(); };
    reader.onerror = function () { tw.parseError = "We couldn't read " + file.name + ". Try again."; render(); };
    reader.readAsText(file);
  }

  document.addEventListener("click", function (ev) {
    var target = ev.target;
    if (ui.menu && !target.closest(".menu") && !target.closest('[data-act="menu"]')) { ui.menu = false; render(); }
    if (target.matches('input[type="checkbox"], input[type="file"]')) return;
    var el = target.closest("[data-act]");
    if (el && !el.disabled) {
      if (el.tagName === "LABEL" || el.matches('input[type="checkbox"]')) return;
      if (el.tagName !== "A") ev.preventDefault();
      handleAct(el, ev);
      return;
    }
    var row = target.closest("tr[data-href]");
    if (row && row.getAttribute("data-href") && !target.closest("a, button, input, label")) go(row.getAttribute("data-href"));
  });
  document.addEventListener("change", function (ev) {
    var el = ev.target;
    if (el.matches('input[type="file"][data-act="spec-file"]')) { readSpec(el.files && el.files[0]); return; }
    if (el.matches('input[type="checkbox"][data-act]')) { handleCheck(el); return; }
    if (el.matches("select[data-model]")) { if (setModel(el.getAttribute("data-model"), el.value)) render(); }
  });
  document.addEventListener("input", function (ev) {
    var el = ev.target;
    if (el.matches("input[data-model], textarea[data-model]")) { if (setModel(el.getAttribute("data-model"), el.value)) render(); }
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") {
      if (ui.menu) { ui.menu = false; render(); return; }
      if (document.querySelector(".rail-panel")) go(closeRailHref());
    }
    if (ev.key === "Enter" && ev.target.matches('[data-model="ep.path"]')) { ev.preventDefault(); addEndpoint(toolWizard()); render(); }
  });
  ["dragover", "dragleave", "drop"].forEach(function (type) {
    document.addEventListener(type, function (ev) {
      var zone = ev.target.closest && ev.target.closest("[data-drop]");
      if (!zone) return;
      ev.preventDefault();
      zone.classList.toggle("is-over", type === "dragover");
      if (type === "drop") readSpec(ev.dataTransfer.files && ev.dataTransfer.files[0]);
    });
  });
  window.addEventListener("hashchange", function () { ui.menu = false; render(); });
  if (!location.hash) history.replaceState(null, "", "#/tools");
  render();
})();
