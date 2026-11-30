/* MCP Studio — static prototype. Hash router, no build step. */
(function () {
  var S = window.STUDIO;
  var KEY = "mcp-studio-v1";
  var WKEY = "mcp-studio-wizard-v1";
  var PAGE = 6;

  var state = loadState();
  var wizard = loadWizard();
  var ui = {
    toast: null,
    lastKey: "",
    listq: "",
    rejectOpen: false,
    rejectReason: "",
    wider: null,
    widerReturn: "",
    review: null,
    pane: "details",
    filters: defaultFilters()
  };
  var toastTimer = null;
  var scheduled = false;

  function defaultFilters() {
    return {
      tools: { q: "", status: "all", module: "all", access: "all", owner: "all", mine: false, page: 1 },
      servers: { q: "", status: "all", audience: "all", page: 1 }
    };
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.tools && parsed.servers && parsed.reviews) return parsed;
      }
    } catch (e) { /* use seed */ }
    return S.seed();
  }

  function loadWizard() {
    try {
      var raw = sessionStorage.getItem(WKEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* ignore */ }
    return { tool: null, server: null, edit: null };
  }

  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      sessionStorage.setItem(WKEY, JSON.stringify(wizard));
    } catch (e) { /* ignore quota */ }
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function uid(prefix) {
    return prefix + "-" + Math.random().toString(36).slice(2, 8);
  }

  function persona() {
    return S.PERSONAS[state.persona] || S.PERSONAS.nithin;
  }

  function toolById(id) {
    return state.tools.filter(function (t) { return t.id === id; })[0] || null;
  }

  function serverById(id) {
    return state.servers.filter(function (s) { return s.id === id; })[0] || null;
  }

  function reviewById(id) {
    return state.reviews.filter(function (r) { return r.id === id; })[0] || null;
  }

  function pendingFor(type, id) {
    return state.reviews.filter(function (r) {
      return r.status === "pending" && r.targetType === type && r.targetId === id;
    })[0] || null;
  }

  function serversUsing(toolId) {
    return state.servers.filter(function (s) { return s.toolIds.indexOf(toolId) !== -1; });
  }

  function targetOf(review) {
    return review.targetType === "tool" ? toolById(review.targetId) : serverById(review.targetId);
  }

  function isCamel(id) {
    return /^[a-z]+(?:[A-Z][A-Za-z0-9]*)+$/.test(id || "");
  }

  function readiness(op) {
    var checks = [
      { label: "Tool ID follows verbNoun form", pass: isCamel(op.id) },
      { label: "Description is 40 or more characters", pass: (op.description || "").trim().length >= 40 },
      { label: "Every required input has a description", pass: (op.inputs || []).every(function (input) {
        return !input.required || (input.description || "").trim().length > 0;
      }) },
      { label: "Safety hint is set (" + safetyLabel(op.safety) + ")", pass: op.safety === "read" || op.safety === "write" || op.safety === "delete" }
    ];
    return { checks: checks, ok: checks.every(function (c) { return c.pass; }) };
  }

  function hasRead(matrix) {
    return S.ROLES.some(function (role) { return matrix && matrix.read && matrix.read[role]; });
  }

  function withinCeiling(grant, ceiling) {
    return S.PERMS.every(function (perm) {
      return S.ROLES.every(function (role) {
        return !(grant[perm] && grant[perm][role]) || (ceiling[perm] && ceiling[perm][role]);
      });
    });
  }

  function isNarrowed(grant, ceiling) {
    return S.PERMS.some(function (perm) {
      return S.ROLES.some(function (role) {
        return ceiling[perm] && ceiling[perm][role] && !(grant[perm] && grant[perm][role]);
      });
    });
  }

  function lockedCells(matrix) {
    var out = [];
    S.PERMS.forEach(function (perm) {
      S.ROLES.forEach(function (role) {
        if (!(matrix[perm] && matrix[perm][role])) out.push({ perm: perm, role: role });
      });
    });
    return out;
  }

  function clampGrant(grant, ceiling) {
    var next = S.clone(ceiling);
    S.PERMS.forEach(function (perm) {
      S.ROLES.forEach(function (role) {
        next[perm][role] = !!(ceiling[perm][role] && grant && grant[perm] && grant[perm][role]);
      });
    });
    return next;
  }

  function applyModule(op) {
    var product = op.module === "Assets" ? "itam" : "itsm";
    op.products = [product];
    op.plans = {};
    op.plans[product] = S.PRODUCTS[product].plans.slice();
  }

  function derivedAvailability(toolIds) {
    var sets = {};
    toolIds.forEach(function (id) {
      var tool = toolById(id);
      if (!tool) return;
      (tool.products || []).forEach(function (product) {
        if (!sets[product]) sets[product] = [];
        sets[product].push((tool.plans && tool.plans[product]) || []);
      });
    });
    var result = {};
    Object.keys(sets).forEach(function (product) {
      var order = S.PRODUCTS[product] ? S.PRODUCTS[product].plans : [];
      result[product] = order.filter(function (plan) {
        return sets[product].every(function (list) { return list.indexOf(plan) !== -1; });
      });
    });
    return result;
  }

  function syncServerPlans(sw) {
    var derived = derivedAvailability(sw.toolIds);
    if (!sw.plansTouched) {
      sw.plans = S.clone(derived);
    } else {
      var next = {};
      Object.keys(derived).forEach(function (product) {
        var prev = sw.plans && sw.plans[product];
        next[product] = prev ? prev.filter(function (plan) { return derived[product].indexOf(plan) !== -1; }) : derived[product].slice();
      });
      sw.plans = next;
    }
    sw.derived = derived;
  }

  function toolAllowed(tool, audience) {
    if (!tool || tool.status === "deprecated") return false;
    if (audience === "public" && tool.access !== "both") return false;
    return true;
  }

  function slugify(name) {
    return (name || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }

  function endpointFor(sw) {
    if (sw.mode === "edit" && sw.endpointLocked) return sw.endpointLocked;
    return "mcp.freshworks.com/v/" + (slugify(sw.name) || "server");
  }

  function opProblems(op) {
    var issues = readiness(op).checks.filter(function (c) { return !c.pass; }).map(function (c) { return c.label; });
    if (!(op.name || "").trim()) issues.unshift("Display name is required");
    if (!hasRead(op.matrix)) issues.push("At least one role needs Read");
    var plansOk = (op.products || []).every(function (product) { return op.plans[product] && op.plans[product].length; });
    if (!plansOk) issues.push("Choose at least one plan");
    return issues;
  }

  function serverProblems(sw) {
    var issues = [];
    if ((sw.name || "").trim().length < 3) issues.push("Name needs at least 3 characters");
    if ((sw.description || "").trim().length < 20) issues.push("Description needs at least 20 characters");
    if (!sw.toolIds || !sw.toolIds.length) issues.push("Add at least one tool");
    (sw.toolIds || []).forEach(function (id) {
      var tool = toolById(id);
      if (!tool) { issues.push("A selected tool is missing"); return; }
      if (!toolAllowed(tool, sw.audience)) issues.push(tool.name + " is not available on a " + (sw.audience === "public" ? "public" : "internal") + " server");
      var grant = (sw.grants && sw.grants[id]) || tool.matrix;
      if (!hasRead(grant)) issues.push(tool.name + " needs Read for at least one role");
      if (!withinCeiling(grant, tool.matrix)) issues.push(tool.name + " grants more than the tool allows");
    });
    var derived = derivedAvailability(sw.toolIds || []);
    var selected = 0;
    Object.keys(derived).forEach(function (product) {
      if (!derived[product].length) issues.push("Selected tools share no " + S.PRODUCTS[product].name + " plan");
      selected += ((sw.plans && sw.plans[product]) || []).length;
    });
    if ((sw.toolIds || []).length && Object.keys(derived).length && selected === 0) issues.push("Choose at least one plan");
    return issues;
  }

  function configureProblems(ops) {
    var issues = [];
    var included = ops.filter(function (op) { return op.include; });
    if (!included.length) issues.push("Include at least one operation");
    included.forEach(function (op) {
      readiness(op).checks.forEach(function (check) {
        if (!check.pass) issues.push(op.name + ": " + check.label);
      });
      if (!(op.name || "").trim()) issues.push("Display name is required");
    });
    return issues;
  }

  function statusLabel(status) {
    return { draft: "Draft", validated: "Validated", staging: "Staging", production: "Production", deprecated: "Deprecated" }[status] || status;
  }

  function safetyLabel(safety) {
    return { read: "Read", write: "Write", delete: "Delete" }[safety] || "Read";
  }

  function accessLabel(access) {
    return access === "both" ? "Internal + external" : "Internal";
  }

  function audienceLabel(audience) {
    return audience === "public" ? "Public" : "Internal";
  }

  function usedLabel(toolId) {
    var count = serversUsing(toolId).length;
    if (!count) return "Not used yet";
    return count === 1 ? "1 server" : count + " servers";
  }

  function planPhrase(list) {
    return (list || []).map(function (plan) { return S.PLAN_LABEL[plan] || plan; }).join(", ");
  }

  function offeredPhrase(plans) {
    var parts = [];
    Object.keys(S.PRODUCTS).forEach(function (product) {
      var list = plans && plans[product];
      if (!list || !list.length) return;
      parts.push(S.PRODUCTS[product].name + " · " + planPhrase(list));
    });
    return parts.join(" · ") || "No plans selected";
  }

  function describeMatrix(matrix) {
    return S.PERMS.map(function (perm) {
      var roles = S.ROLES.filter(function (role) { return matrix[perm] && matrix[perm][role]; }).map(function (role) { return S.ROLE_LABEL[role]; });
      if (!roles.length) return "";
      return S.PERM_LABEL[perm] + " for " + roles.join(", ");
    }).filter(Boolean).join(" · ");
  }

  function svg(inner) {
    return '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + "</svg>";
  }

  function icon(name) {
    var paths = {
      tools: '<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/><rect x="9" y="9" width="4.5" height="4.5" rx="1"/>',
      servers: '<rect x="2" y="2.5" width="12" height="4" rx="1"/><rect x="2" y="9.5" width="12" height="4" rx="1"/><path d="M4.5 4.5h.01M4.5 11.5h.01"/>',
      reviews: '<circle cx="8" cy="8" r="5.5"/><path d="M5.5 8.2l1.8 1.8 3.4-3.6"/>',
      search: '<circle cx="7" cy="7" r="4.25"/><path d="M10.5 10.5L14 14"/>',
      plus: '<path d="M8 3.5v9M3.5 8h9"/>',
      chevron: '<path d="M6 3.5L10.5 8 6 12.5"/>',
      copy: '<rect x="6" y="6" width="7.5" height="7.5" rx="1.2"/><path d="M10 6V3.2H2.7V10.5H6"/>',
      file: '<path d="M4 2h5.2L12.5 5.3V14H4z"/><path d="M9 2.2V5.5h3.2"/>'
    };
    return svg(paths[name] || "");
  }

  function badge(text, kind) {
    return '<span class="badge badge-' + kind + '">' + esc(text) + "</span>";
  }

  function fieldId(model) {
    return "m-" + String(model).replace(/[^a-zA-Z0-9_-]/g, "-");
  }

  function textField(model, label, value, opts) {
    opts = opts || {};
    var id = fieldId(model);
    var control = opts.area
      ? '<textarea class="control" id="' + id + '" data-model="' + esc(model) + '">' + esc(value || "") + "</textarea>"
      : '<input class="control" id="' + id + '" data-model="' + esc(model) + '" value="' + esc(value || "") + '"' + (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : "") + (opts.read ? " readonly" : "") + ">";
    return '<label class="field"><span class="field-label" id="' + id + '-l">' + esc(label) + "</span>" + control + (opts.hint || "") + (opts.help ? '<span class="fine">' + opts.help + "</span>" : "") + "</label>";
  }

  function selectField(model, label, value, options, help) {
    var id = fieldId(model);
    var html = options.map(function (option) {
      var val = typeof option === "string" ? option : option.value;
      var text = typeof option === "string" ? option : option.label;
      return '<option value="' + esc(val) + '"' + (String(val) === String(value) ? " selected" : "") + ">" + esc(text) + "</option>";
    }).join("");
    return '<label class="field"><span class="field-label">' + esc(label) + '</span><select class="control" id="' + id + '" data-model="' + esc(model) + '">' + html + "</select>" + (help ? '<span class="fine">' + help + "</span>" : "") + "</label>";
  }

  function charHint(value) {
    var count = (value || "").trim().length;
    return '<span class="fine ' + (count >= 40 ? "count-ok" : "count-bad") + '">' + count + " / 40 characters minimum</span>";
  }

  function checklist(checks) {
    var passed = checks.filter(function (c) { return c.pass; }).length;
    return '<div class="field"><span class="field-label">Readiness checks</span><span class="fine">' + passed + " of " + checks.length + ' passed</span><ul class="checks">' + checks.map(function (check) {
      return '<li><span class="' + (check.pass ? "mark-pass" : "mark-fail") + '">' + (check.pass ? "✓" : "!") + "</span><span>" + esc(check.label) + "</span></li>";
    }).join("") + "</ul></div>";
  }

  function crumbHtml(items) {
    var bits = ['<a class="crumb link" href="#/tools">Admin</a>'];
    items.forEach(function (item, index) {
      if (!item) return;
      if (item.label === "MCP Studio" || item.label === "Tools" && index === 0) return;
      bits.push('<img class="crumb-sep" src="icons/top-chevron-right.svg" alt="">');
      var last = index === items.length - 1;
      if (last || !item.href) bits.push('<span class="crumb here">' + esc(item.label) + "</span>");
      else bits.push('<a class="crumb link" href="' + item.href + '">' + esc(item.label) + "</a>");
    });
    if (bits.length === 1) {
      bits.push('<img class="crumb-sep" src="icons/top-chevron-right.svg" alt=""><span class="crumb here">MCP Self-serve Studio</span>');
    }
    return '<nav class="crumbs" aria-label="Breadcrumb">' + bits.join("") + "</nav>";
  }

  function topCrumbs() {
    var p = parseRoute().parts;
    var studio = '<a class="crumb link" href="#/tools">MCP Self-serve Studio</a>';
    var here = '<span class="crumb here">MCP Self-serve Studio</span>';
    var sep = '<img class="crumb-sep" src="icons/top-chevron-right.svg" alt="">';
    var tail = here;
    if (p[0] === "tools" && (p[1] === "new" || p[2] === "edit" || p[2] === "request-approval" || p[2] === "wider-access")) {
      tail = studio + sep + '<span class="crumb here">' + (p[2] === "request-approval" ? "Create new tool" : p[2] === "wider-access" ? "Create new tool" : "Create new tool") + "</span>";
    } else if (p[0] === "servers" && (p[1] === "new" || p[2] === "edit" || p[2] === "request-approval")) {
      tail = studio + sep + '<span class="crumb here">Create new MCP server</span>';
    }
    return '<nav class="crumbs" aria-label="Breadcrumb"><a class="crumb link" href="#/tools">Admin</a>' + sep + tail + "</nav>";
  }

  function page(crumbs, body, footer, overlay) {
    return { crumbs: crumbs, body: body, footer: footer || "", overlay: overlay || "" };
  }

  function footerBar(note, actions) {
    return '<div class="footer-note">' + note + '</div><div class="footer-actions">' + actions + "</div>";
  }

  function disabledPrimary(label) {
    return '<span class="btn btn-primary is-disabled">' + label + "</span>";
  }

  function linkBtn(href, label, kind) {
    return '<a class="btn btn-' + (kind || "secondary") + '" href="' + href + '">' + label + "</a>";
  }

  function matrixTable(matrix, ceiling, scope, id) {
    var locked = [];
    var head = "<thead><tr><th>Permission</th>" + S.ROLES.map(function (role) {
      return "<th>" + S.ROLE_LABEL[role] + "</th>";
    }).join("") + "</tr></thead>";
    var body = S.PERMS.map(function (perm) {
      var cells = S.ROLES.map(function (role) {
        var allowed = !ceiling || !!(ceiling[perm] && ceiling[perm][role]);
        var on = allowed && !!(matrix && matrix[perm] && matrix[perm][role]);
        if (ceiling && !allowed) locked.push(S.PERM_LABEL[perm] + " for " + S.ROLE_LABEL[role]);
        var editable = scope !== "readonly";
        var disabled = !editable || (ceiling && !allowed);
        return '<td><input type="checkbox" aria-label="' + esc(S.PERM_LABEL[perm] + " " + S.ROLE_LABEL[role]) + '"' + (editable ? ' data-action="matrix" data-scope="' + scope + '" data-id="' + esc(id) + '" data-perm="' + perm + '" data-role="' + role + '"' : "") + (on ? " checked" : "") + (disabled ? " disabled" : "") + "></td>";
      }).join("");
      return "<tr><td>" + S.PERM_LABEL[perm] + "</td>" + cells + "</tr>";
    }).join("");
    return { html: '<table class="matrix">' + head + "<tbody>" + body + "</tbody></table>", locked: locked };
  }

  function plansEditor(plans, scope, id, derived) {
    var products = derived ? Object.keys(derived) : Object.keys(plans || {});
    if (!products.length) return '<p class="fine">Add a tool to derive where this server can run.</p>';
    return products.map(function (product) {
      var spec = S.PRODUCTS[product];
      var allowed = derived ? derived[product] : spec.plans;
      var selected = (plans && plans[product]) || [];
      if (!allowed.length) {
        return '<div class="plan-block"><div class="plan-name">' + esc(spec.name) + '</div><p class="fine count-bad">These tools do not share a plan here. Remove a tool, or widen one tool’s plans.</p></div>';
      }
      var boxes = allowed.map(function (plan) {
        var on = selected.indexOf(plan) !== -1;
        return '<label class="checkline"><input type="checkbox" data-action="plan" data-scope="' + scope + '" data-id="' + esc(id) + '" data-product="' + product + '" data-plan="' + plan + '"' + (on ? " checked" : "") + "> " + esc(S.PLAN_LABEL[plan]) + "</label>";
      }).join("");
      var help = derived ? "" : "Uncheck a plan to narrow where this tool is allowed to run.";
      return '<div class="plan-block"><div class="plan-name">' + esc(spec.name) + "</div>" + (help ? '<p class="fine">' + help + "</p>" : "") + '<div class="plan-row">' + boxes + "</div></div>";
    }).join("");
  }

  function aiBlock(op) {
    var annotation = op.safety === "delete" ? "destructiveHint = true" : op.safety === "read" ? "readOnlyHint = true" : "readOnlyHint = false";
    var description = (op.description || "").trim();
    if (description.length > 140) description = description.slice(0, 137) + "...";
    return '<div class="field"><span class="field-label">How AI clients see this tool</span><div class="preview"><div>name: ' + esc(op.id || "") + "</div><div>description: " + esc(description || "—") + "</div><div>annotations: " + esc(annotation) + "</div></div></div>";
  }

  function inputsTable(inputs) {
    if (!inputs || !inputs.length) return '<p class="fine">This tool takes no inputs.</p>';
    var rows = inputs.map(function (input) {
      return "<tr><td class=\"mono\">" + esc(input.name || "—") + "</td><td>" + esc(input.in) + "</td><td>" + esc(input.type) + "</td><td>" + (input.required ? "Required" : "Optional") + "</td><td>" + esc(input.description || "—") + "</td></tr>";
    }).join("");
    return '<table class="table table-static"><thead><tr><th>Name</th><th>In</th><th>Type</th><th>Required</th><th>Description</th></tr></thead><tbody>' + rows + "</tbody></table>";
  }

  function inputEditor(inputs, scope, ownerId) {
    var cards = (inputs || []).map(function (input, index) {
      var prefix = scope === "edit" ? "tin." + index : "in." + ownerId + "." + index;
      return '<div class="input-card"><div class="input-card-head"><span class="strong">Input ' + (index + 1) + '</span><button type="button" class="btn btn-ghost" data-action="remove-input" data-scope="' + scope + '" data-id="' + esc(ownerId) + '" data-index="' + index + '">Remove</button></div><div class="grid-2">'
        + textField(prefix + ".name", "Name", input.name, { placeholder: "ticket_id" })
        + selectField(prefix + ".in", "In", input.in, ["path", "query", "body"])
        + "</div><div class=\"grid-2\">"
        + selectField(prefix + ".type", "Type", input.type, ["string", "integer", "boolean"])
        + '<label class="field"><span class="field-label">Required</span><span class="checkline"><input type="checkbox" data-model="' + esc(prefix + ".required") + '"' + (input.required ? " checked" : "") + "> Required to call this tool</span></label>"
        + "</div>" + textField(prefix + ".description", "Description the model reads", input.description, { area: true }) + "</div>";
    }).join("");
    return (cards || '<p class="fine">No inputs yet.</p>') + '<div class="mt16"><button type="button" class="btn btn-secondary" data-action="add-input" data-scope="' + scope + '" data-id="' + esc(ownerId) + '">' + icon("plus") + " Add input</button></div>";
  }

  function lifecycle(record, pending) {
    if (!record || record.status === "deprecated") return "";
    var order = ["draft", "validated", "staging", "production"];
    var index = order.indexOf(record.status);
    return '<div class="lifecycle" aria-label="Lifecycle">' + order.map(function (step, stepIndex) {
      var cls = stepIndex < index ? "is-done" : stepIndex === index ? "is-current" : "";
      var when = (record.history && record.history[step]) || "";
      if (step === "production" && pending && record.status === "staging") when = "Waiting";
      if (step === "production" && record.status === "production") when = "Live";
      return '<div class="life-step ' + cls + '"><div class="life-track"><span class="life-dot"></span><span class="life-line"></span></div><div class="life-label">' + statusLabel(step) + '</div><div class="life-when">' + esc(when) + "</div></div>";
    }).join("") + "</div>";
  }

  function pick(selected, select, id, title, meta) {
    return '<button type="button" class="pick-item' + (selected ? " is-selected" : "") + '" data-action="select" data-select="' + select + '" data-id="' + esc(id) + '"><span class="pick-body"><span class="pick-title">' + esc(title) + '</span><span class="pick-meta">' + meta + '</span></span>' + icon("chevron") + "</button>";
  }

  function stepper(steps, current, hrefFor) {
    var index = steps.findIndex(function (step) { return step.id === current; });
    return '<ol class="stepper">' + steps.map(function (step, stepIndex) {
      var cls = stepIndex < index ? "is-done" : stepIndex === index ? "is-current" : "";
      var mark = stepIndex < index ? "✓" : String(stepIndex + 1);
      var inner = '<span class="step-index">' + mark + "</span>" + esc(step.label);
      var body = stepIndex < index && hrefFor ? '<a href="' + hrefFor(step.id) + '">' + inner + "</a>" : inner;
      return '<li class="' + cls + '">' + body + "</li>";
    }).join("") + "</ol>";
  }

  function tabs(links, current) {
    return '<div class="tabs" role="tablist">' + links.map(function (link) {
      return '<a class="tab' + (link.id === current ? " is-active" : "") + '" href="' + link.href + '">' + esc(link.label) + "</a>";
    }).join("") + "</div>";
  }

  function pager(which, info) {
    if (info.total === 0) return "";
    var buttons = '<button type="button" data-action="page" data-which="' + which + '" data-page="' + (info.page - 1) + '"' + (info.page === 1 ? " disabled" : "") + ">Previous</button>";
    for (var i = 1; i <= info.pages; i++) {
      buttons += '<button type="button" data-action="page" data-which="' + which + '" data-page="' + i + '" class="' + (i === info.page ? "is-current" : "") + '">' + i + "</button>";
    }
    buttons += '<button type="button" data-action="page" data-which="' + which + '" data-page="' + (info.page + 1) + '"' + (info.page === info.pages ? " disabled" : "") + ">Next</button>";
    return '<div class="pager">' + buttons + "</div>";
  }

  function slicePage(items, page) {
    var pages = Math.max(1, Math.ceil(items.length / PAGE) || 1);
    var current = Math.min(Math.max(1, page || 1), pages);
    var start = (current - 1) * PAGE;
    return { items: items.slice(start, start + PAGE), page: current, pages: pages, total: items.length, start: start };
  }

  function ensureToolWizard() {
    if (!wizard.tool) wizard.tool = { source: null, file: null, selectedId: null, accessSelectedId: null, ops: [] };
    return wizard.tool;
  }

  function prepareOps(ops) {
    ops.forEach(function (op) {
      if (toolById(op.id)) op.include = false;
    });
    return ops;
  }

  function ensureEdit(id) {
    var tool = toolById(id);
    if (!tool) return null;
    if (!wizard.edit || wizard.edit.id !== id) wizard.edit = S.clone(tool);
    return wizard.edit;
  }

  function blankServer() {
    return {
      mode: "create",
      serverId: null,
      endpointLocked: "",
      name: "Ticket resolver",
      description: "Helps customers' AI agents resolve tickets: create tickets, find similar past tickets and search solution articles.",
      owner: "ITSM Platform",
      audience: "public",
      selectedId: null,
      accessSelectedId: null,
      toolIds: [],
      grants: {},
      plans: {},
      plansTouched: false
    };
  }

  function ensureServerWizard(mode, serverId) {
    if (mode === "edit") {
      var existing = serverById(serverId);
      if (!existing) return null;
      if (!wizard.server || wizard.server.mode !== "edit" || wizard.server.serverId !== serverId) {
        wizard.server = {
          mode: "edit",
          serverId: existing.id,
          endpointLocked: existing.endpoint,
          name: existing.name,
          description: existing.description,
          owner: existing.owner,
          audience: existing.audience,
          selectedId: existing.toolIds[0] || null,
          accessSelectedId: existing.toolIds[0] || null,
          toolIds: existing.toolIds.slice(),
          grants: S.clone(existing.grants),
          plans: S.clone(existing.plans),
          plansTouched: true
        };
      }
      return wizard.server;
    }
    if (!wizard.server || wizard.server.mode !== "create") wizard.server = blankServer();
    return wizard.server;
  }

  function findOp(localId) {
    if (!wizard.tool) return null;
    return wizard.tool.ops.filter(function (op) { return op.localId === localId; })[0] || null;
  }

  function parseRoute() {
    var raw = (location.hash || "#/tools").replace(/^#/, "");
    var bits = raw.split("?");
    var parts = bits[0].split("/").filter(Boolean);
    var params = {};
    new URLSearchParams(bits[1] || "").forEach(function (value, key) { params[key] = value; });
    return { parts: parts, params: params };
  }

  function handleFresh(route) {
    if (route.params.fresh !== "1") return;
    if (route.parts[0] === "tools" && route.parts[1] === "new") wizard.tool = null;
    if (route.parts[0] === "servers" && route.parts[1] === "new") wizard.server = null;
    if (route.parts[0] === "tools" && route.parts[2] === "edit") wizard.edit = null;
    if (route.parts[0] === "servers" && route.parts[2] === "edit") wizard.server = null;
    var clean = location.hash.replace(/([?&])fresh=1&?/, "$1").replace(/[?&]$/, "");
    history.replaceState(null, "", clean);
  }

  function navLink(href, name, label, active, count) {
    return '<a class="nav-link' + (active ? " is-active" : "") + '" href="' + href + '">' + icon(name) + "<span>" + label + "</span>" + (count ? '<span class="nav-count">' + count + "</span>" : "") + "</a>";
  }

  function railItem(file, label, active, submenu) {
    return '<a class="nav-item' + (active ? " is-active" : "") + '" href="#/tools" title="' + esc(label) + '"><img src="icons/' + file + '" alt="">' +
      (ui.navExpanded ? '<span class="nav-label">' + esc(label) + "</span>" : "") +
      (submenu ? '<img class="nav-more" src="icons/nav-more-vertical.svg" alt="">' : "") + "</a>";
  }

  function shell(view) {
    var items = [
      ["nav-ai-insights.svg", "AI Insights & Reporting", true],
      ["nav-dashboard.svg", "Dashboard", false],
      ["nav-tickets.svg", "Tickets", true],
      ["nav-employee-journey.svg", "Employee Journeys", true],
      ["nav-problems.svg", "Problems", false],
      ["nav-changes.svg", "Changes", false],
      ["nav-releases.svg", "Release", false],
      ["nav-tasks.svg", "Tasks", false],
      ["nav-it-operations.svg", "IT Operations", true],
      ["nav-assets.svg", "Assets", true],
      ["nav-projects.svg", "Projects", true],
      ["nav-workload.svg", "Workload", false],
      ["nav-solution.svg", "Solutions", true],
      ["nav-analytics.svg", "Reporting", true]
    ];
    var navItems = items.map(function (item) { return railItem(item[0], item[1], false, item[2]); }).join("");
    navItems += railItem("nav-settings-selected.svg", "Admin", true, false);
    var rail = '<aside class="rail"><div class="rail-logo"><img src="icons/logo-freshservice-mark.svg" width="32" height="32" alt="Freshservice">' +
      (ui.navExpanded ? '<span class="rail-word">Freshservice</span>' : "") + '</div><nav class="rail-menu">' + navItems + '</nav><div class="rail-foot"><div class="rail-rule"></div>' +
      railItem("nav-apps-placeholder.svg", "Apps Placeholder", false, false) +
      railItem("nav-switcher.svg", "Freshworks Switcher", false, false) + "</div></aside>" +
      '<button type="button" class="rail-knob" data-action="nav" aria-label="Expand navigation"><img src="icons/nav-expand-collapse-button.svg" alt=""></button>';
    var route = parseRoute();
    var reviewOpen = route.parts[0] === "reviews" && route.parts[1];
    var createBtn = reviewOpen
      ? '<button type="button" class="btn btn-secondary" data-action="open-reject">Reject with reason</button>'
      : '<a class="btn btn-secondary" href="#/tools/new/source?fresh=1"><img src="icons/top-circle-plus.svg" alt="">Create</a>';
    var top = '<header class="topbar"><div class="top-left"><img src="icons/top-menu.svg" width="16" height="16" alt="">' + topCrumbs() + '</div><div class="top-right">' +
      '<label class="global-search"><img src="icons/top-search.svg" alt=""><input placeholder="Search" aria-label="Search"><span class="kbd">/</span></label>' +
      createBtn +
      '<div class="top-icons"><img src="icons/top-help.svg" alt=""><span class="bell"><img src="icons/top-notification.svg" alt=""><span class="dot"></span></span><img src="icons/top-marketplace.svg" alt=""></div>' +
      '<button type="button" class="avatar-btn" data-action="cycle-persona" title="Acting as ' + esc(persona().name) + '"><img class="avatar" src="avatar.png" alt="' + esc(persona().name) + '"></button></div></header>';
    var foot = view.footer ? '<div class="panel-foot">' + view.footer + "</div>" : "";
    var toast = ui.toast ? '<div class="toast" role="status"><div class="toast-strip"></div><div class="toast-body"><div><div class="toast-title">' + esc(ui.toast) + "</div></div></div></div>" : "";
    return '<div class="app' + (ui.navExpanded ? " is-expanded" : "") + '">' + rail + '<div class="workspace">' + top +
      '<div class="panel"><div class="panel-body" id="content">' + view.body + "</div>" + foot + "</div></div></div>" + (view.overlay || "") + toast;
  }

  function notFound(crumbs) {
    return page(crumbs, '<div class="empty"><strong>That record is not in the studio.</strong><p class="mt8">Reset demo data if you were in the middle of an older session.</p><p class="mt16"><a class="btn btn-secondary" href="#/tools">Back to tools</a></p></div>');
  }

  function banners(record, type) {
    var html = "";
    var pending = pendingFor(type, record.id);
    var me = persona().name;
    if (pending) {
      var text;
      if (pending.maker === me) text = "You asked " + pending.reviewer + " to approve production. A different person has to sign off.";
      else if (me === pending.reviewer) text = pending.maker + " asked to move this to production. You are the reviewer: someone other than the maker must approve. Check the description, safety hint, and inputs.";
      else text = pending.maker + " asked " + pending.reviewer + " to approve production.";
      html += '<div class="banner banner-info"><p>' + esc(text) + ' <a href="#/reviews/' + pending.id + '">View request</a></p></div>';
    }
    if (record.rejection && record.status !== "production") {
      html += '<div class="banner banner-warning"><p>' + esc(record.rejection.by) + " sent this back: " + esc(record.rejection.reason) + "</p></div>";
    }
    if (record.status === "deprecated") {
      html += '<div class="banner banner-warning"><p>This tool is deprecated. It stays in the registry for history and cannot be added to a server.</p></div>';
    }
    return html;
  }

  function tag(text, kind) {
    if (kind === "white") return '<span class="tag tag-white">' + esc(text) + "</span>";
    return '<span class="tag tag-' + kind + '">' + esc(text) + "</span>";
  }

  function statusTag(status) {
    var map = { production: ["Production", "green"], published: ["Published", "green"], staging: ["Staging", "blue"], draft: ["Draft", "grey"], deprecated: ["Deprecated", "red"], validated: ["Validated", "white"], waiting: ["Waiting for approval", "orange"] };
    var pair = map[status] || [statusLabel(status), "grey"];
    return tag(pair[0], pair[1]);
  }

  function sortHead(label) {
    return '<th><div class="th"><span>' + label + '</span><img src="icons/ui-sorting.svg" alt=""></div></th>';
  }

  function pagerBar() {
    var pages = [1, 2, 3, 4, 5, 6, 7, 8];
    var html = '<div class="pager"><button type="button" class="pg-arrow is-off" disabled>‹</button>';
    pages.forEach(function (n) {
      html += '<button type="button" class="' + (n === 1 ? "is-current" : "") + '" data-action="page" data-which="tools" data-page="' + n + '">' + n + "</button>";
    });
    html += '<span>…</span><button type="button" data-action="page" data-which="tools" data-page="16">16</button><button type="button" class="pg-arrow">›</button></div>';
    return html;
  }

  var REGISTRY_ROWS = [
    ["createTicket", "Create ticket", "Tickets", "Internal + external", "ITSM Platform", "production", "3 servers", "2 days ago"],
    ["findSimilarTickets", "Find similar tickets", "Tickets", "Internal", "Freddy AI", "validated", "Not used yet", "Today"],
    ["getTicketActivities", "Get ticket activities", "Tickets", "Internal", "ITSM Platform", "staging", "1 server", "5 days ago"],
    ["getAssetDependencies", "Get asset dependencies", "Assets", "Internal + external", "ITAM", "production", "2 servers", "1 week ago"],
    ["updateChangeRequest", "Update change request", "Changes", "Internal", "ITOM", "draft", "Not used yet", "Today"],
    ["getRequesterV1", "Get requester (v1)", "Requesters", "Internal", "ITSM Platform", "deprecated", "Not used yet", "3 months ago"]
  ];

  function registryTable(rows) {
    return '<table class="table"><colgroup><col style="width:330px"><col style="width:140px"><col style="width:170px"><col style="width:170px"><col style="width:150px"><col style="width:130px"><col style="width:198px"></colgroup><thead><tr>' +
      ["Tool", "Module", "Access", "Owner", "Status", "Used in", "Last updated"].map(sortHead).join("") +
      "</tr></thead><tbody>" + rows.map(function (row) {
        return '<tr data-href="#/tools/' + row[0] + '"><td><a class="rowlink" href="#/tools/' + row[0] + '"><div class="cell-title">' + esc(row[1]) + '</div><div class="cell-sub">' + esc(row[0]) + "</div></a></td><td>" + esc(row[2]) + "</td><td>" + esc(row[3]) + "</td><td>" + esc(row[4]) + "</td><td>" + statusTag(row[5]) + "</td><td>" + esc(row[6]) + "</td><td>" + esc(row[7]) + "</td></tr>";
      }).join("") + "</tbody></table>";
  }

  function kpiRow(cards) {
    return '<div class="kpis">' + cards.map(function (card) {
      return '<div class="kpi"><div class="k">' + esc(card[0]) + '</div><div class="v">' + esc(card[1]) + '</div><div class="s">' + esc(card[2]) + "</div></div>";
    }).join("") + "</div>";
  }

  function studioHead(tab) {
    return '<div><h1 class="page-title">MCP Self-serve Studio</h1><p class="page-sub">Register APIs as MCP tools, then bundle them into virtual MCP servers for Freshworks AI agents and customers.</p></div>' +
      '<div class="tabs"><a class="tab' + (tab === "tools" ? " is-active" : "") + '" href="#/tools">Tools</a><a class="tab' + (tab === "servers" ? " is-active" : "") + '" href="#/servers">Virtual MCP servers</a></div>';
  }

  function viewTools() {
    var q = (ui.filters.tools.q || "").trim().toLowerCase();
    var rows = REGISTRY_ROWS.filter(function (row) {
      if (!q) return true;
      return (row[0] + " " + row[1] + " " + row[3] + " " + row[4]).toLowerCase().indexOf(q) !== -1 || (q.indexOf("post /api/v2/tickets") !== -1 && row[0] === "createTicket");
    });
    var empty = q === "reset password" || (q && !rows.length);
    if (q.indexOf("post /api/v2/tickets") !== -1) rows = REGISTRY_ROWS.filter(function (row) { return row[0] === "createTicket"; });
    var body = studioHead("tools");
    body += kpiRow([
      ["Total tools", "92", "All tools in the studio"],
      ["In production", "71", "77% of 92 tools"],
      ["Available to internal servers", "64", "70% of 92 tools"],
      ["Available to public servers", "38", "41% of 92 tools"]
    ]);
    if (q.indexOf("post /api/v2/tickets") !== -1) {
      body += '<div class="inline inline-info"><span class="inline-ico">i</span><p>A tool for POST /api/v2/tickets already exists: Create ticket (createTicket). Open it and reuse it instead of adding a duplicate.</p></div>';
    }
    body += '<div class="table-card"><div class="table-toolbar"><label class="table-search"><img src="icons/ui-search.svg" alt=""><input id="m-flt-tools-q" data-model="flt.tools.q" placeholder="Search by tool name, ID, owner or endpoint" value="' + esc(ui.filters.tools.q) + '"></label><div class="table-actions"><button type="button" class="btn btn-secondary" data-action="mine">Filter <img src="icons/ui-chevron-down.svg" alt=""></button><a class="btn btn-primary" href="#/tools/new/source?fresh=1"><img src="icons/ui-circle-plus.svg" alt="">Add tool</a></div></div>';
    if (empty) {
      body += '<div class="empty"><strong>No tools match these filters</strong><p class="hint-12">Try a different search or clear the filters. If the tool doesn\'t exist yet, you can add it.</p><p class="mt16"><button type="button" class="btn btn-secondary" data-action="clear-search">Clear filters</button></p></div>';
    } else {
      body += registryTable(rows) + pagerBar();
    }
    body += "</div>";
    return page(crumbHtml([{ label: "MCP Self-serve Studio" }]), body);
  }

  function viewTool(id, tab, params) {
    var tool = toolById(id);
    if (!tool) return notFound(crumbHtml([{ label: "MCP Studio", href: "#/tools" }, { label: "Tools", href: "#/tools" }, { label: "Not found" }]));
    var pending = pendingFor("tool", tool.id);
    var actions = [];
    if (tool.status === "draft" || tool.status === "validated" || tool.status === "staging") actions.push(linkBtn("#/tools/" + tool.id + "/edit?fresh=1", "Edit"));
    if (tool.status === "draft") {
      actions.push(opProblems(tool).length ? disabledPrimary("Validate") : '<button type="button" class="btn btn-primary" data-action="validate" data-type="tool" data-id="' + tool.id + '">Validate</button>');
    }
    if (tool.status === "validated") actions.push('<button type="button" class="btn btn-primary" data-action="promote" data-type="tool" data-id="' + tool.id + '">Promote to staging</button>');
    if (tool.status === "staging" && !pending) actions.push(linkBtn("#/tools/" + tool.id + "/request-approval", "Request production approval", "primary"));
    if (pending) actions.push(linkBtn("#/reviews/" + pending.id, "View request", "primary"));
    var body = banners(tool, "tool");
    if (params.just === "1") body += '<div class="banner banner-success"><p>Approved and now live in production. Servers can include it, within the role ceiling and the plans below.</p></div>';
    body += '<div class="kicker">' + badge(statusLabel(tool.status), tool.status) + badge(safetyLabel(tool.safety), tool.safety) + badge(accessLabel(tool.access), "neutral") + "</div>";
    body += '<div class="page-head"><div><h1 class="page-title">' + esc(tool.name) + '</h1><div class="pathline"><span class="method method-' + esc(tool.method) + '">' + esc(tool.method) + '</span><span class="mono">' + esc(tool.path) + "</span></div></div><div class=\"head-actions\">" + actions.join("") + "</div></div>";
    body += lifecycle(tool, pending);
    var base = "#/tools/" + tool.id;
    body += tabs([
      { id: "overview", label: "Overview", href: base },
      { id: "inputs", label: "Inputs (" + tool.inputs.length + ")", href: base + "?tab=inputs" },
      { id: "access", label: "Access", href: base + "?tab=access" },
      { id: "availability", label: "Availability", href: base + "?tab=availability" },
      { id: "used", label: "Used in", href: base + "?tab=used" }
    ], tab);
    if (tab === "inputs") {
      body += inputsTable(tool.inputs);
    } else if (tab === "access") {
      var matrix = matrixTable(tool.matrix, null, "readonly", tool.id);
      var requests = state.wider.filter(function (item) { return item.toolId === tool.id; });
      body += '<div class="block stack-wide"><p class="prose">This matrix is the ceiling. Read defaults to every role, Write to Admin and Agent, and Delete to Admin only. A virtual server can turn a permission off. It cannot turn one on.</p><p class="fine mt16">' + esc(describeMatrix(tool.matrix)) + "</p></div>";
      body += '<div class="block">' + matrix.html + "</div>";
      body += '<div class="block"><h2 class="section-title">Wider access requests</h2>' + (requests.length ? requests.map(function (item) {
        var what = item.kind === "audience" ? "Allow this tool on public servers" : "Allow " + S.PERM_LABEL[item.perm] + " for " + S.ROLE_LABEL[item.role];
        var decide = item.status === "pending" && item.maker !== persona().name
          ? '<div class="cluster mt16"><button type="button" class="btn btn-primary" data-action="approve-wider" data-id="' + item.id + '">Approve wider access</button><button type="button" class="btn btn-secondary" data-action="decline-wider" data-id="' + item.id + '">Decline</button></div>'
          : "";
        return '<div class="input-card"><div class="strong">' + esc(what) + "</div><p class=\"fine mt8\">" + esc(item.maker) + " · " + esc(item.created) + " · " + esc(statusLabel(item.status === "approved" ? "production" : item.status === "declined" ? "deprecated" : "staging")).replace("Production", "Approved").replace("Deprecated", "Declined").replace("Staging", "Pending") + "</p>" + (item.note ? '<p class="mt8">' + esc(item.note) + "</p>" : "") + decide + "</div>";
      }).join("") : '<p class="fine">No open requests. A server asks here when it needs a permission this ceiling does not allow.</p>') + "</div>";
    } else if (tab === "availability") {
      body += '<div class="stack"><p class="prose">Derived from the module. Servers that include this tool can only be offered on these products and plans, and they can narrow further.</p><p class="strong">' + esc(offeredPhrase(tool.plans)) + "</p></div>";
    } else if (tab === "used") {
      var users = serversUsing(tool.id);
      body += users.length ? '<table class="table"><thead><tr><th>Server</th><th>Audience</th><th>Status</th><th>Endpoint</th></tr></thead><tbody>' + users.map(function (server) {
        return '<tr data-href="#/servers/' + server.id + '"><td><a class="rowlink" href="#/servers/' + server.id + '"><div class="name">' + esc(server.name) + "</div></a></td><td>" + esc(audienceLabel(server.audience)) + "</td><td>" + badge(statusLabel(server.status), server.status) + '</td><td class="mono">' + esc(server.endpoint) + "</td></tr>";
      }).join("") + "</tbody></table>" : '<div class="empty"><strong>Not used yet.</strong><p>Add it to a virtual server when you are ready to expose it.</p></div>';
    } else {
      var report = readiness(tool);
      body += '<div class="facts"><div class="fact"><span class="k">Tool ID</span><span class="v mono">' + esc(tool.id) + '</span></div><div class="fact"><span class="k">Module</span><span class="v">' + esc(tool.module) + '</span></div><div class="fact"><span class="k">Owner</span><span class="v">' + esc(tool.owner) + '</span></div><div class="fact"><span class="k">Version</span><span class="v">' + esc(tool.version) + (tool.status === "staging" ? " · in staging since " + esc((tool.history && tool.history.staging) || "today") : "") + "</span></div></div>";
      body += '<div class="block"><h2 class="section-title">Description the AI reads</h2><p class="prose">' + esc(tool.description) + "</p></div>";
      body += '<div class="block">' + aiBlock(tool) + "</div>";
      body += '<div class="block">' + checklist(report.checks) + "</div>";
      if (tool.approvedBy) body += '<p class="fine mt24">Approved by ' + esc(tool.approvedBy) + " · " + esc(tool.approvedOn) + "</p>";
    }
    return page(crumbHtml([{ label: "MCP Studio", href: "#/tools" }, { label: "Tools", href: "#/tools" }, { label: tool.name }]), body);
  }

  function sourceChoices(tw) {
    var tiles = ["API", "Knowledge Graph", "Search", "Skill", "Workflow", "Composite"].map(function (name) {
      return '<button type="button" class="tile' + (name === "API" ? " is-selected" : "") + '" data-action="choose-source"><span class="tile-ico">' + esc(name.slice(0, 1)) + "</span>" + esc(name) + "</button>";
    }).join("");
    var drop = tw.file
      ? '<div class="drop"><strong>' + esc(tw.file.name) + "</strong>&nbsp;" + esc(tw.file.size) + "</div>"
      : '<button type="button" class="drop" data-action="attach-zip"><strong>Upload spec</strong>&nbsp;or drop a file here</button>';
    return '<div><div class="section-title">What are you exposing?</div><div class="tiles">' + tiles + "</div></div>" +
      '<div class="segment"><button type="button" class="is-on">Upload Spec</button><button type="button" data-action="manual-endpoint">Enter endpoint</button></div>' +
      '<p class="hint-12">OpenAPI or Swagger spec (OpenAPI 3.x or Swagger 2.0 JSON, up to 40MB)</p>' + drop +
      '<div class="link-row"><button type="button" class="btn btn-link" data-action="attach-zip">Try a sample spec</button><button type="button" class="btn btn-link" data-action="manual-endpoint">Enter an endpoint manually</button></div>';
  }

  function viewToolWizard(step) {
    var tw = ensureToolWizard();
    var crumbs = crumbHtml([{ label: "MCP Studio", href: "#/tools" }, { label: "Tools", href: "#/tools" }, { label: "Create tool" }]);
    var steps = [{ id: "source", label: "Source" }, { id: "configure", label: "Configure" }, { id: "access", label: "Access" }];
    var head = '<div><h1 class="page-title">Create new tool</h1><p class="page-sub">Turn an API into an MCP tool. Each operation you select becomes its own tool.</p></div>';
    head += stepper(steps, step, function (id) { return "#/tools/new/" + id; });
    if ((step === "configure" || step === "access") && !tw.ops.length) {
      tw.ops = S.zipOps();
      tw.ops.forEach(function (op) { op.include = true; });
      tw.selectedId = tw.ops[0].localId;
      tw.source = "zip";
      tw.file = { name: "freshservice-api-spec-draft.zip", size: "2.4 MB" };
    }
    if (step === "source") {
      var ready = tw.source === "api" || (tw.source === "zip" && tw.file);
      return page(crumbs, head + sourceChoices(tw), footerBar("Step 1 of 3", linkBtn("#/tools", "Cancel") + (ready ? linkBtn("#/tools/new/configure", "Continue", "primary") : disabledPrimary("Continue"))));
    }
    if (step === "configure") {
      if (!tw.selectedId || !findOp(tw.selectedId)) tw.selectedId = tw.ops[0].localId;
      var selected = findOp(tw.selectedId);
      var problems = configureProblems(tw.ops);
      var list = '<div class="tool-list"><h2>Selected tools (' + tw.ops.filter(function (op) { return op.include; }).length + ")</h2>"
        + (tw.ops.length > 6 ? '<div class="list-search"><input class="control" id="m-listq" data-model="listq" placeholder="Filter operations" value="' + esc(ui.listq) + '"></div>' : "")
        + tw.ops.filter(function (op) {
          var q = ui.listq.trim().toLowerCase();
          return !q || (op.name + " " + op.path + " " + op.id).toLowerCase().indexOf(q) !== -1;
        }).map(function (op) {
          var ready = readiness(op);
          var hint = tag(safetyLabel(op.safety), op.safety === "write" ? "orange" : op.safety === "delete" ? "red" : "blue");
          var stateTag = !op.include ? tag("Excluded", "grey") : ready.ok ? tag("Ready", "green") : tag("Needs a fix", "orange");
          var meta = esc(op.method) + " " + esc(op.path) + "<br>" + hint + stateTag + " <span>· " + op.inputs.length + " inputs</span>";
          return pick(op.localId === selected.localId, "op", op.localId, op.name, meta);
        }).join("") + "</div>";
      var detail = '<div class="tool-detail"><div class="detail-head"><h2>' + esc(selected.name) + '</h2><a class="btn btn-secondary" href="#/tools/' + esc(selected.id) + '/edit?fresh=1">Edit details</a></div>';
      detail += '<div class="tabs"><button type="button" class="tab' + (ui.pane !== "inputs" ? " is-active" : "") + '" data-action="pane" data-pane="details">Details</button><button type="button" class="tab' + (ui.pane === "inputs" ? " is-active" : "") + '" data-action="pane" data-pane="inputs">Inputs (' + selected.inputs.length + ")</button></div>";
      if (ui.pane === "inputs") {
        detail += inputEditor(selected.inputs, "op", selected.localId);
      } else {
        var shown = selected.id === "findSimilarTickets"
          ? "Finds tickets similar to a given ticket, based on its subject and description. Use it to suggest past resolutions. Returns up to 10 tickets with their IDs and subjects."
          : ((selected.description || "").trim().length >= 40 ? selected.description : "Not set yet. The spec has no summary for this operation.");
        var aiDesc = selected.id === "findSimilarTickets" ? "Finds tickets similar to a given ticket… Returns up to 10 tickets." : (shown === "Not set yet. The spec has no summary for this operation." ? "(missing)" : shown);
        detail += '<div class="kv">'
          + '<div class="kv-row"><div class="k">Tool ID</div><div class="v">' + esc(selected.id) + "</div></div>"
          + '<div class="kv-row"><div class="k">Display name</div><div class="v">' + esc(selected.name) + "</div></div>"
          + '<div class="kv-row"><div class="k">Description the AI reads</div><div class="v">' + esc(shown) + "</div></div>"
          + '<div class="kv-row"><div class="k">Module</div><div class="v">' + esc(selected.module) + "</div></div>"
          + '<div class="kv-row"><div class="k">Owner</div><div class="v">ITSM Platform</div></div>'
          + '<div class="kv-row"><div class="k">Safety hint</div><div class="v">' + tag(safetyLabel(selected.safety), selected.safety === "write" ? "orange" : "blue") + "</div></div>"
          + "</div><div><div class=\"section-title\">How AI clients see this tool</div><div class=\"ai-box\">name: " + esc(selected.id) + "<br>description: " + esc(aiDesc) + "<br>annotations: " + (selected.safety === "read" ? "readOnlyHint = true" : "readOnlyHint = false") + "</div></div>";
      }
      detail += "</div>";
      var next = linkBtn("#/tools/new/access", "Continue", "primary");
      return page(crumbs, head + '<div class="master">' + list + detail + "</div>", footerBar("", linkBtn("#/tools/new/source", "Back") + next));
    }
    var included = tw.ops.filter(function (op) { return op.include; });
    if (!tw.accessSelectedId || !included.some(function (op) { return op.localId === tw.accessSelectedId; })) tw.accessSelectedId = included[0] ? included[0].localId : null;
    var current = included.filter(function (op) { return op.localId === tw.accessSelectedId; })[0];
    var listAccess = '<div class="split-list"><div class="split-head"><h2>Selected tools (' + included.length + ')</h2></div>' + included.map(function (op) {
      var meta = '<span class="method method-' + esc(op.method) + '">' + esc(op.method) + '</span><span class="pick-path">' + esc(op.path) + "</span>";
      return pick(current && op.localId === current.localId, "op-access", op.localId, op.name, meta);
    }).join("") + "</div>";
    var detailAccess = '<div class="split-detail">';
    if (!current) {
      detailAccess += '<div class="empty"><strong>No operations included.</strong><p>Go back and include at least one.</p></div>';
    } else {
      var matrix = matrixTable(current.matrix, null, "op", current.localId);
      detailAccess += '<div class="stack stack-wide"><div><h2 class="section-title">' + esc(current.name) + '</h2><p class="prose">Who can call this tool, and where it may be offered. Servers can only narrow these choices.</p></div>';
      detailAccess += '<div class="field"><span class="field-label">Visibility</span><button type="button" class="choice' + (current.access === "internal" ? " is-selected" : "") + '" data-action="access-set" data-scope="op" data-id="' + esc(current.localId) + '" data-value="internal"><span class="dot"></span><span class="choice-body"><span class="choice-title">Internal</span><span class="fine">Freshworks AI agents only, such as Freddy and digital workers.</span></span></button><button type="button" class="choice' + (current.access === "both" ? " is-selected" : "") + '" data-action="access-set" data-scope="op" data-id="' + esc(current.localId) + '" data-value="both"><span class="dot"></span><span class="choice-body"><span class="choice-title">Internal + external</span><span class="fine">Also available to customers’ own clients, such as Claude or Cursor.</span></span></button></div>';
      detailAccess += '<div class="field"><span class="field-label">Role ceiling</span><p class="fine">Defaults: Read for every role, Write for Admin and Agent, Delete for Admin only.</p>' + matrix.html + "</div>";
      detailAccess += '<div class="field"><span class="field-label">Availability</span>' + plansEditor(current.plans, "op", current.localId, null) + "</div></div>";
    }
    detailAccess += "</div>";
    var saveIssues = [];
    included.forEach(function (op) { opProblems(op).forEach(function (issue) { saveIssues.push(op.name + ": " + issue); }); });
    if (!included.length) saveIssues.push("Include at least one operation");
    var saveBtn = saveIssues.length ? disabledPrimary("Save as draft") : '<button type="button" class="btn btn-primary" data-action="save-tools">Save as draft</button>';
    return page(crumbs, head + '<div class="split">' + listAccess + detailAccess + "</div>", footerBar(saveIssues[0] ? esc(saveIssues[0]) : "Step 3 of 3", linkBtn("#/tools/new/configure", "Back") + saveBtn));
  }

  function viewToolEdit(id) {
    var edit = ensureEdit(id);
    var crumbs = crumbHtml([{ label: "MCP Studio", href: "#/tools" }, { label: "Tools", href: "#/tools" }, { label: id, href: "#/tools/" + id }, { label: "Edit" }]);
    if (!edit) return notFound(crumbs);
    if (edit.status === "production" || edit.status === "deprecated") {
      return page(crumbs, '<div class="empty"><strong>This tool can’t be edited in place.</strong><p>' + (edit.status === "production" ? "It is live. The published contract stays as approved." : "Deprecated tools stay as history.") + '</p><p class="mt16"><a class="btn btn-secondary" href="#/tools/' + id + '">Back to tool</a></p></div>');
    }
    var body = '<div class="page-head"><div><h1 class="page-title">Edit ' + esc(edit.name) + '</h1><p class="page-sub">Saving a validated or staging tool returns it to draft and withdraws an open review.</p></div></div>';
    body += '<div class="stack">'
      + '<div class="field"><span class="field-label">Tool ID</span><input class="control" readonly value="' + esc(edit.id) + '"><span class="fine">The id is the contract servers already reference.</span></div>'
      + textField("tool.name", "Display name", edit.name)
      + textField("tool.description", "Description the AI reads", edit.description, { area: true, hint: charHint(edit.description) })
      + selectField("tool.module", "Module", edit.module, S.MODULES)
      + selectField("tool.owner", "Owner", edit.owner, S.OWNERS)
      + selectField("tool.safety", "Safety hint", edit.safety, [{ value: "read", label: "Read" }, { value: "write", label: "Write" }, { value: "delete", label: "Delete" }])
      + "</div>";
    body += '<div class="block"><h2 class="section-title">Inputs</h2>' + inputEditor(edit.inputs, "edit", edit.id) + "</div>";
    var matrix = matrixTable(edit.matrix, null, "edit", edit.id);
    body += '<div class="block stack"><div class="field"><span class="field-label">Visibility</span>'
      + '<button type="button" class="choice' + (edit.access === "internal" ? " is-selected" : "") + '" data-action="access-set" data-scope="edit" data-value="internal"><span class="dot"></span><span class="choice-body"><span class="choice-title">Internal</span><span class="fine">Freshworks AI agents only.</span></span></button>'
      + '<button type="button" class="choice' + (edit.access === "both" ? " is-selected" : "") + '" data-action="access-set" data-scope="edit" data-value="both"><span class="dot"></span><span class="choice-body"><span class="choice-title">Internal + external</span><span class="fine">Also available on public servers.</span></span></button></div>'
      + '<div class="field"><span class="field-label">Role ceiling</span>' + matrix.html + "</div>"
      + '<div class="field"><span class="field-label">Availability</span>' + plansEditor(edit.plans, "edit", edit.id, null) + "</div></div>";
    var issues = opProblems(edit);
    return page(crumbs, body, footerBar(issues[0] ? esc(issues[0]) : "Draft edits stay on this tool", linkBtn("#/tools/" + id, "Cancel") + (issues.length ? disabledPrimary("Save") : '<button type="button" class="btn btn-primary" data-action="save-edit">Save</button>')));
  }

  function viewRequest(id, type) {
    var record = type === "tool" ? toolById(id) : serverById(id);
    var back = (type === "tool" ? "#/tools/" : "#/servers/") + id;
    var crumbs = crumbHtml([{ label: "MCP Studio", href: "#/tools" }, { label: type === "tool" ? "Tools" : "Virtual servers", href: type === "tool" ? "#/tools" : "#/servers" }, { label: record ? record.name : "Missing", href: record ? back : "" }, { label: "Request approval" }]);
    if (!record) return notFound(crumbs);
    if (record.status !== "staging") {
      return page(crumbs, '<div class="page-head"><div><h1 class="page-title">Request production approval</h1><p class="page-sub">Promote this to staging before you ask a reviewer to sign off.</p></div></div>', footerBar("", linkBtn(back, "Back")));
    }
    var pending = pendingFor(type, id);
    if (pending) {
      return page(crumbs, '<div class="page-head"><div><h1 class="page-title">Request production approval</h1><p class="page-sub">A request is already with ' + esc(pending.reviewer) + ".</p></div></div>", footerBar("", linkBtn("#/reviews/" + pending.id, "View request", "primary")));
    }
    if (!ui.review || ui.review.targetId !== type + ":" + id) ui.review = { targetId: type + ":" + id, reviewer: "", note: "" };
    var options = S.REVIEWERS.filter(function (reviewer) { return reviewer.name !== persona().name; });
    if (!options.some(function (reviewer) { return reviewer.name === ui.review.reviewer; })) ui.review.reviewer = options[0].name;
    var lead = esc(record.name) + " will be offered on " + esc(offeredPhrase(record.plans)) + ". Choose who should review it. Only a different person can sign off a customer-facing tool or server.";
    var body = '<div class="page-head"><div><h1 class="page-title">Request production approval</h1><p class="page-sub">' + lead + "</p></div></div>";
    body += '<div class="stack">' + selectField("rev.reviewer", "Reviewer", ui.review.reviewer, options.map(function (reviewer) {
      return { value: reviewer.name, label: reviewer.name + " · " + reviewer.team };
    }), "Only approved reviewers can sign off customer-facing tools.")
      + textField("rev.note", "Note for the reviewer (optional)", ui.review.note, { area: true, placeholder: "Tested in staging with 40 sample tickets. Results look accurate." })
      + "</div>";
    return page(crumbs, body, footerBar("The maker cannot approve their own request", linkBtn(back, "Cancel") + '<button type="button" class="btn btn-primary" data-action="send-review" data-type="' + type + '" data-id="' + esc(id) + '">Send request</button>'));
  }

  function viewWider(id, params) {
    var tool = toolById(id);
    var crumbs = crumbHtml([{ label: "MCP Studio", href: "#/tools" }, { label: "Tools", href: "#/tools" }, { label: tool ? tool.name : "Tool", href: tool ? "#/tools/" + id : "#/tools" }, { label: "Request wider access" }]);
    if (!tool) return notFound(crumbs);
    var kind = params.kind === "audience" ? "audience" : "role";
    var back = params["return"] || ("#/tools/" + id + "?tab=access");
    ensureWider(tool, kind, back);
    var body = '<div class="page-head"><div><h1 class="page-title">Request wider access</h1><p class="page-sub">The tool ceiling is the maximum a server can grant. Raising it is a separate approval, so a server can never quietly widen a tool.</p></div></div>';
    body += '<div class="stack"><p class="prose"><span class="strong">' + esc(tool.name) + "</span> currently allows " + esc(describeMatrix(tool.matrix)) + ". Visibility is " + esc(accessLabel(tool.access)) + ".</p>";
    if (kind === "audience") {
      body += tool.access === "both"
        ? '<p class="prose">This tool is already allowed on public servers.</p>'
        : textField("wide.note", "Note for the owner", ui.wider.note, { area: true, placeholder: "The employee portal needs this tool for customer AI clients." });
    } else {
      var locked = lockedCells(tool.matrix);
      if (!locked.length) body += "<p class=\"prose\">Every role already has Read, Write, and Delete. There is nothing to widen.</p>";
      else {
        body += selectField("wide.cell", "Permission to add", ui.wider.cell, locked.map(function (cell) {
          return { value: cell.perm + "|" + cell.role, label: S.PERM_LABEL[cell.perm] + " for " + S.ROLE_LABEL[cell.role] };
        }));
        body += textField("wide.note", "Note for the owner", ui.wider.note, { area: true, placeholder: "Requesters need to update their own ticket from the employee portal." });
      }
    }
    body += "</div>";
    var canSend = kind === "audience" ? tool.access !== "both" : lockedCells(tool.matrix).length > 0;
    return page(crumbs, body, footerBar("A reviewer other than you has to approve the new ceiling", '<a class="btn btn-secondary" href="' + esc(back) + '">Back</a>' + (canSend ? '<button type="button" class="btn btn-primary" data-action="send-wider" data-id="' + esc(id) + '">Send request</button>' : "")));
  }

  function ensureWider(tool, kind, ret) {
    ui.widerReturn = ret;
    if (!ui.wider || ui.wider.toolId !== tool.id || ui.wider.kind !== kind) {
      var locked = lockedCells(tool.matrix);
      ui.wider = { toolId: tool.id, kind: kind, cell: locked[0] ? locked[0].perm + "|" + locked[0].role : "", note: "" };
    }
  }

  function viewServers() {
    var servers = [
      ["fs-itsm", "Freshservice ITSM for customers", "mcp.freshworks.com/v/fs-itsm", "Public", "18 tools", "ITSM Platform", "published", "1,240 calls", "3 days ago"],
      ["copilot-insights", "Freddy Copilot Insights", "mcp.freshworks.com/v/copilot-insights", "Internal", "9 tools", "Freddy AI", "published", "6,410 calls", "1 week ago"],
      ["requester-self-service", "Requester self-service", "mcp.freshworks.com/v/requester-self-service", "Public", "5 tools", "ITSM Platform", "published", "310 calls", "2 weeks ago"],
      ["asset-impact", "Asset impact analyst", "mcp.freshworks.com/v/asset-impact", "Public", "6 tools", "ITAM", "waiting", "Not live", "Yesterday"],
      ["change-advisor", "Change advisor", "mcp.freshworks.com/v/change-advisor", "Internal", "4 tools", "ITOM", "published", "95 calls", "1 month ago"],
      ["ticket-resolver", "Ticket resolver", "mcp.freshworks.com/v/ticket-resolver", "Public", "4 tools", "ITSM Platform", "draft", "Not live", "Today"]
    ];
    var q = (ui.filters.servers.q || "").trim().toLowerCase();
    var shown = servers.filter(function (row) { return !q || (row[1] + " " + row[2] + " " + row[5]).toLowerCase().indexOf(q) !== -1; });
    var body = studioHead("servers");
    body += kpiRow([
      ["Servers", "6", "All servers in the studio"],
      ["Published", "4", "67% of 6 servers"],
      ["Internal", "2", "33% of 6 servers"],
      ["Public", "4", "67% of 6 servers"]
    ]);
    body += '<div class="table-card"><div class="table-toolbar"><label class="table-search"><img src="icons/ui-search.svg" alt=""><input id="m-flt-servers-q" data-model="flt.servers.q" placeholder="Search by server name, endpoint or owner" value="' + esc(ui.filters.servers.q) + '"></label><div class="table-actions"><button type="button" class="btn btn-secondary">Filter <img src="icons/ui-chevron-down.svg" alt=""></button><a class="btn btn-primary" href="#/servers/new/details?fresh=1"><img src="icons/ui-circle-plus.svg" alt="">New virtual MCP server</a></div></div>';
    body += '<table class="table"><thead><tr>' + ["Server", "Audience", "Tools", "Owner", "Status", "Usage today", "Last updated"].map(sortHead).join("") + "</tr></thead><tbody>";
    body += shown.map(function (row) {
      var href = serverById(row[0]) ? "#/servers/" + row[0] : "#/servers/ticket-resolver";
      return '<tr data-href="' + href + '"><td><a class="rowlink" href="' + href + '"><div class="cell-title">' + esc(row[1]) + '</div><div class="cell-sub">' + esc(row[2]) + "</div></a></td><td>" + esc(row[3]) + "</td><td>" + esc(row[4]) + "</td><td>" + esc(row[5]) + "</td><td>" + statusTag(row[6]) + "</td><td>" + esc(row[7]) + "</td><td>" + esc(row[8]) + "</td></tr>";
    }).join("");
    body += "</tbody></table>" + pagerBar() + "</div>";
    return page(crumbHtml([{ label: "MCP Self-serve Studio" }]), body);
  }

  function viewServersLegacy() {
    var f = ui.filters.servers;
    var q = f.q.trim().toLowerCase();
    var rows = state.servers.filter(function (server) {
      if (f.status !== "all" && server.status !== f.status) return false;
      if (f.audience !== "all" && server.audience !== f.audience) return false;
      if (!q) return true;
      return (server.name + " " + server.endpoint + " " + server.owner).toLowerCase().indexOf(q) !== -1;
    });
    var info = slicePage(rows, f.page);
    f.page = info.page;
    var stats = {
      total: state.servers.length,
      prod: state.servers.filter(function (s) { return s.status === "production"; }).length,
      internal: state.servers.filter(function (s) { return s.audience === "internal"; }).length,
      pub: state.servers.filter(function (s) { return s.audience === "public"; }).length
    };
    function mini(model, value, options) {
      return '<select class="control control-auto" data-model="' + model + '">' + options.map(function (pair) {
        return '<option value="' + esc(pair[0]) + '"' + (value === pair[0] ? " selected" : "") + ">" + esc(pair[1]) + "</option>";
      }).join("") + "</select>";
    }
    var body = '<div class="page-head"><div><h1 class="page-title">Virtual MCP servers</h1><p class="page-sub">Bundle registry tools into one endpoint for a use case, an audience, and a set of roles.</p></div><div class="head-actions"><a class="btn btn-primary" href="#/servers/new/details?fresh=1">' + icon("plus") + " Add server</a></div></div>";
    body += '<div class="stats"><div><div class="stat-value">' + stats.total + '</div><div class="stat-label">Total servers</div></div><div><div class="stat-value">' + stats.prod + '</div><div class="stat-label">In production</div></div><div><div class="stat-value">' + stats.internal + '</div><div class="stat-label">Internal</div></div><div><div class="stat-value">' + stats.pub + '</div><div class="stat-label">Public</div></div></div>';
    body += '<div class="toolbar"><label class="search">' + icon("search") + '<input class="control" id="m-flt-servers-q" data-model="flt.servers.q" placeholder="Name, endpoint, or owner" value="' + esc(f.q) + '"></label>'
      + mini("flt.servers.status", f.status, [["all", "Status"], ["draft", "Draft"], ["validated", "Validated"], ["staging", "Staging"], ["production", "Production"]])
      + mini("flt.servers.audience", f.audience, [["all", "Audience"], ["internal", "Internal"], ["public", "Public"]])
      + '<span class="spacer">' + (info.total ? "Showing " + (info.start + 1) + "–" + (info.start + info.items.length) + " of " + info.total : "No matches") + "</span></div>";
    if (!info.total) body += '<div class="empty"><strong>No servers match these filters.</strong></div>';
    else {
      body += '<table class="table"><thead><tr><th>Server</th><th>Audience</th><th>Tools</th><th>Availability</th><th>Owner</th><th>Status</th><th>Updated</th></tr></thead><tbody>'
        + info.items.map(function (server) {
          var pending = pendingFor("server", server.id);
          return '<tr data-href="#/servers/' + server.id + '"><td><a class="rowlink" href="#/servers/' + server.id + '"><div class="name">' + esc(server.name) + '</div><div class="sub">' + esc(server.endpoint) + "</div></a></td><td>" + esc(audienceLabel(server.audience)) + "</td><td>" + server.toolIds.length + "</td><td>" + esc(offeredPhrase(server.plans)) + "</td><td>" + esc(server.owner) + "</td><td>" + badge(statusLabel(server.status), server.status) + (pending ? '<div class="fine mt8">In review</div>' : "") + "</td><td>" + esc(server.updated) + "</td></tr>";
        }).join("") + "</tbody></table>" + pager("servers", info);
    }
    return page(crumbHtml([{ label: "MCP Studio", href: "#/tools" }, { label: "Virtual servers" }]), body);
  }

  function viewServer(id, tab, params) {
    var server = serverById(id);
    if (!server) return notFound(crumbHtml([{ label: "MCP Studio", href: "#/tools" }, { label: "Virtual servers", href: "#/servers" }, { label: "Not found" }]));
    var pending = pendingFor("server", server.id);
    var actions = [];
    if (server.status !== "production") actions.push(linkBtn("#/servers/" + server.id + "/edit/details?fresh=1", "Edit"));
    if (server.status === "draft") actions.push(serverProblems(server).length ? disabledPrimary("Validate") : '<button type="button" class="btn btn-primary" data-action="validate" data-type="server" data-id="' + server.id + '">Validate</button>');
    if (server.status === "validated") actions.push('<button type="button" class="btn btn-primary" data-action="promote" data-type="server" data-id="' + server.id + '">Promote to staging</button>');
    if (server.status === "staging" && !pending) actions.push(linkBtn("#/servers/" + server.id + "/request-approval", "Request production approval", "primary"));
    if (pending) actions.push(linkBtn("#/reviews/" + pending.id, "View request", "primary"));
    var body = banners(server, "server");
    if (params.just === "1") body += '<div class="banner banner-success"><p>Approved and now live. AI clients connect to the endpoint below.</p></div>';
    body += '<div class="kicker">' + badge(statusLabel(server.status), server.status) + badge(audienceLabel(server.audience), "neutral") + (server.status === "production" ? badge("Live", "production") : "") + "</div>";
    body += '<div class="page-head"><div><h1 class="page-title">' + esc(server.name) + '</h1><div class="pathline"><span class="mono">' + esc(server.endpoint) + '</span><button type="button" class="btn btn-ghost" data-action="copy" data-value="' + esc(server.endpoint) + '">' + icon("copy") + " Copy</button></div></div><div class=\"head-actions\">" + actions.join("") + "</div></div>";
    body += '<p class="prose mb32">' + esc(server.description) + "</p>";
    body += lifecycle(server, pending);
    var item = params.item || server.toolIds[0] || "";
    function href(nextTab) {
      var qs = [];
      if (nextTab !== "overview") qs.push("tab=" + nextTab);
      if ((nextTab === "tools" || nextTab === "access") && item) qs.push("item=" + encodeURIComponent(item));
      return "#/servers/" + server.id + (qs.length ? "?" + qs.join("&") : "");
    }
    body += tabs([
      { id: "overview", label: "Overview", href: href("overview") },
      { id: "tools", label: "Tools", href: href("tools") },
      { id: "access", label: "Access", href: href("access") },
      { id: "availability", label: "Availability", href: href("availability") }
    ], tab);
    if (tab === "tools" || tab === "access") {
      if (!server.toolIds.length) body += '<div class="empty"><strong>No tools on this server.</strong></div>';
      else {
        if (server.toolIds.indexOf(item) === -1) item = server.toolIds[0];
        var tool = toolById(item);
        var list = '<div class="split-list"><div class="split-head"><h2>Tools (' + server.toolIds.length + ")</h2></div>" + server.toolIds.map(function (toolId) {
          var entry = toolById(toolId);
          if (!entry) return "";
          var grant = server.grants[toolId] || entry.matrix;
          var meta = '<span class="method method-' + esc(entry.method) + '">' + esc(entry.method) + '</span><span class="pick-path">' + esc(entry.path) + "</span>";
          if (isNarrowed(grant, entry.matrix)) meta += '</span><span class="pick-meta">Narrowed';
          return '<a class="pick-item' + (toolId === item ? " is-selected" : "") + '" href="#/servers/' + server.id + "?tab=" + tab + "&item=" + encodeURIComponent(toolId) + '"><span class="pick-body"><span class="pick-title">' + esc(entry.name) + '</span><span class="pick-meta">' + meta + "</span></span>" + icon("chevron") + "</a>";
        }).join("") + "</div>";
        var detail = '<div class="split-detail">';
        if (tool) {
          var grantNow = server.grants[tool.id] || tool.matrix;
          detail += "<h2 class=\"section-title\">" + esc(tool.name) + "</h2><p class=\"pathline\"><span class=\"method method-" + esc(tool.method) + "\">" + esc(tool.method) + "</span><span class=\"mono\">" + esc(tool.path) + "</span></p>";
          if (tab === "tools") {
            detail += '<p class="prose mt16">' + esc(tool.description) + "</p>";
            detail += '<div class="cluster mt16">' + badge(safetyLabel(tool.safety), tool.safety) + badge(accessLabel(tool.access), "neutral") + "</div>";
            detail += '<p class="mt16"><a class="btn btn-secondary" href="#/tools/' + tool.id + '">Open tool</a></p>';
          } else {
            var matrix = matrixTable(grantNow, tool.matrix, "readonly", tool.id);
            detail += '<p class="prose mt16">Grant for this server. ' + (isNarrowed(grantNow, tool.matrix) ? "Narrowed from the tool ceiling." : "Same as the tool ceiling.") + "</p>";
            detail += '<p class="fine mt8">Ceiling: ' + esc(describeMatrix(tool.matrix)) + "</p>";
            detail += '<div class="mt16">' + matrix.html + "</div>";
          }
        }
        detail += "</div>";
        body += '<div class="split">' + list + detail + "</div>";
      }
    } else if (tab === "availability") {
      var derived = derivedAvailability(server.toolIds);
      var lines = Object.keys(derived).map(function (product) {
        var offered = (server.plans && server.plans[product]) || [];
        var extra = derived[product].filter(function (plan) { return offered.indexOf(plan) === -1; });
        return '<div class="plan-block"><div class="plan-name">' + esc(S.PRODUCTS[product].name) + '</div><p class="fine">Derived from tools: ' + esc(planPhrase(derived[product]) || "none") + "</p><p>Offered on this server: " + esc(planPhrase(offered) || "none") + "</p>" + (extra.length ? '<p class="fine">Narrowed off: ' + esc(planPhrase(extra)) + "</p>" : "") + "</div>";
      }).join("");
      body += '<div class="stack"><p class="prose">Availability is derived from the tools and is read-only here. A server can be narrower than that set. It cannot add a product or plan the tools do not share.</p>' + (lines || "<p>No tools yet.</p>") + "</div>";
    } else {
      body += '<div class="facts"><div class="fact"><span class="k">Audience</span><span class="v">' + esc(audienceLabel(server.audience)) + '</span></div><div class="fact"><span class="k">Owner</span><span class="v">' + esc(server.owner) + '</span></div><div class="fact"><span class="k">Tools</span><span class="v">' + server.toolIds.length + '</span></div><div class="fact"><span class="k">Offered on</span><span class="v">' + esc(offeredPhrase(server.plans)) + "</span></div></div>";
      if (server.approvedBy) body += '<p class="fine mt24">Approved by ' + esc(server.approvedBy) + " · " + esc(server.approvedOn) + "</p>";
      var issues = server.status === "draft" ? serverProblems(server) : [];
      if (issues.length) body += '<div class="block"><h2 class="section-title">Before validation</h2><ul class="checks">' + issues.map(function (issue) { return '<li><span class="mark-fail">!</span><span>' + esc(issue) + "</span></li>"; }).join("") + "</ul></div>";
    }
    return page(crumbHtml([{ label: "MCP Studio", href: "#/tools" }, { label: "Virtual servers", href: "#/servers" }, { label: server.name }]), body);
  }

  function viewServerWizard(step, editId) {
    var sw = ensureServerWizard(editId ? "edit" : "create", editId);
    var crumbs = crumbHtml([
      { label: "MCP Studio", href: "#/tools" },
      { label: "Virtual servers", href: "#/servers" },
      editId ? { label: (serverById(editId) || {}).name || "Server", href: "#/servers/" + editId } : null,
      { label: editId ? "Edit server" : "Create server" }
    ].filter(Boolean));
    if (!sw) return notFound(crumbs);
    if (editId) {
      var live = serverById(editId);
      if (live && live.status === "production") {
        return page(crumbs, '<div class="empty"><strong>This server is live.</strong><p>The published endpoint, tools, and grants stay as approved. Create a new server to offer a different contract.</p><p class="mt16"><a class="btn btn-secondary" href="#/servers/' + editId + '">Back to server</a></p></div>');
      }
    }
    syncServerPlans(sw);
    var base = editId ? "#/servers/" + editId + "/edit/" : "#/servers/new/";
    var steps = [{ id: "details", label: "Details" }, { id: "tools", label: "Tools" }, { id: "access", label: "Access" }];
    var head = '<div><h1 class="page-title">' + (editId ? "Edit MCP server" : "Create new MCP server") + '</h1><p class="page-sub">Bundle registry tools into one endpoint for a use case, audience and set of roles.</p></div>';
    head += stepper(steps, step, function (id) { return base + id; });
    if (step === "details") {
      var detailsOk = (sw.name || "").trim().length >= 3 && (sw.description || "").trim().length >= 20;
      var nameTaken = (sw.name || "").trim().toLowerCase() === "freshservice itsm for customers";
      var body = head + '<div class="form-row">'
        + textField("sw.name", "Server name", sw.name, { help: nameTaken ? "" : "Shown to people. Keep it short and specific." })
        + '<div class="field"><span class="field-label">Endpoint</span><input class="control" readonly value="' + esc(endpointFor(sw)) + '"><span class="fine">Generated from the name. AI clients connect here.</span></div></div>'
        + (nameTaken ? '<p class="fine" style="color:#cd2629">A server with this name already exists. Try something more specific, like "ITSM ticket resolver".</p>' : "")
        + textField("sw.description", "Description", sw.description, { area: true })
        + selectField("sw.owner", "Owner", sw.owner, S.OWNERS)
        + '<div class="field"><span class="field-label" style="font-size:14px;font-weight:600;color:#12334c">Who will connect to this server?</span><span class="fine">This decides which tools you can add in the next step.</span><div class="choices">'
        + '<button type="button" class="choice' + (sw.audience === "internal" ? " is-selected" : "") + '" data-action="audience" data-value="internal"><span class="choice-top"><span class="choice-ico">▦</span><span class="radio"></span></span><span class="choice-title">Internal</span><span class="fine">Freshworks AI agents, like Freddy and digital workers. Uses internal tools.</span></button>'
        + '<button type="button" class="choice' + (sw.audience === "public" ? " is-selected" : "") + '" data-action="audience" data-value="public"><span class="choice-top"><span class="choice-ico">⌖</span><span class="radio"></span></span><span class="choice-title">Public</span><span class="fine">Customers’ own AI clients, like Claude or Cursor. Uses external tools only.</span></button></div></div>';
      var cancel = editId ? "#/servers/" + editId : "#/servers";
      return page(crumbs, body, footerBar(detailsOk ? "Step 1 of 3" : "Add a name and a description of at least 20 characters", linkBtn(cancel, "Cancel") + (detailsOk ? linkBtn(base + "tools", "Continue", "primary") : disabledPrimary("Continue"))));
    }
    var candidates = state.tools.filter(function (tool) { return tool.status !== "deprecated"; });
    var q = ui.listq.trim().toLowerCase();
    var visible = candidates.filter(function (tool) {
      return !q || (tool.name + " " + tool.id + " " + tool.path).toLowerCase().indexOf(q) !== -1;
    });
    if (!visible.some(function (tool) { return tool.id === sw.selectedId; })) sw.selectedId = visible[0] ? visible[0].id : null;
    var selected = toolById(sw.selectedId);
    if (step === "tools") {
      var list = '<div class="split-list"><div class="split-head"><h2>Registry</h2><span class="fine">' + sw.toolIds.length + ' on this server</span></div><div class="list-search"><input class="control" id="m-listq" data-model="listq" placeholder="Filter tools" value="' + esc(ui.listq) + '"></div>'
        + visible.map(function (tool) {
          var allowed = toolAllowed(tool, sw.audience);
          var meta = '<span class="method method-' + esc(tool.method) + '">' + esc(tool.method) + '</span><span class="pick-path">' + esc(tool.path) + "</span>";
          if (!allowed) meta += '</span><span class="pick-meta">Internal only';
          else if (sw.toolIds.indexOf(tool.id) !== -1) meta += '</span><span class="pick-meta">Included';
          return pick(tool.id === sw.selectedId, "sw-tool", tool.id, tool.name, meta);
        }).join("") + "</div>";
      var detail = '<div class="split-detail">';
      if (!selected) detail += '<div class="empty"><strong>No tools in the registry.</strong></div>';
      else {
        var allowedNow = toolAllowed(selected, sw.audience);
        var included = sw.toolIds.indexOf(selected.id) !== -1;
        detail += "<h2 class=\"section-title\">" + esc(selected.name) + "</h2><p class=\"pathline\"><span class=\"method method-" + esc(selected.method) + "\">" + esc(selected.method) + "</span><span class=\"mono\">" + esc(selected.path) + "</span></p>";
        detail += '<p class="prose mt16">' + esc(selected.description) + "</p>";
        detail += '<div class="cluster mt16">' + badge(statusLabel(selected.status), selected.status) + badge(accessLabel(selected.access), "neutral") + badge(safetyLabel(selected.safety), selected.safety) + "</div>";
        if (!allowedNow) {
          detail += '<div class="banner banner-warning mt24"><p>This tool is internal only, so a public server cannot include it. Ask to raise the ceiling, or switch this server to internal.</p></div><a class="btn btn-secondary" href="' + widerHref(selected.id, "audience") + '">Request wider access</a>';
        } else {
          detail += '<div class="switch-row"><div><div class="strong">Include on this server</div><p class="fine">You can narrow its roles in the next step.</p></div><button type="button" class="switch' + (included ? " is-on" : "") + '" data-action="include-server-tool" data-id="' + esc(selected.id) + '" role="switch" aria-checked="' + (included ? "true" : "false") + '"><span></span></button></div>';
        }
      }
      detail += "</div>";
      var toolOk = sw.toolIds.length > 0;
      return page(crumbs, head + '<div class="split">' + list + detail + "</div>", footerBar(toolOk ? "Step 2 of 3" : "Include at least one tool", linkBtn(base + "details", "Back") + (toolOk ? linkBtn(base + "access", "Continue", "primary") : disabledPrimary("Continue"))));
    }
    var chosen = sw.toolIds.map(toolById).filter(Boolean);
    if (!chosen.some(function (tool) { return tool.id === sw.accessSelectedId; })) sw.accessSelectedId = chosen[0] ? chosen[0].id : null;
    var current = toolById(sw.accessSelectedId);
    var listAccess = '<div class="split-list"><div class="split-head"><h2>Selected tools (' + chosen.length + ")</h2></div>" + chosen.map(function (tool) {
      var grant = sw.grants[tool.id] || tool.matrix;
      var meta = '<span class="method method-' + esc(tool.method) + '">' + esc(tool.method) + '</span><span class="pick-path">' + esc(tool.path) + "</span>";
      if (isNarrowed(grant, tool.matrix)) meta += '</span><span class="pick-meta">Narrowed';
      return pick(current && tool.id === current.id, "sw-access", tool.id, tool.name, meta);
    }).join("") + "</div>";
    var detailAccess = '<div class="split-detail">';
    if (!current) detailAccess += '<div class="empty"><strong>Include a tool first.</strong></div>';
    else {
      if (!sw.grants[current.id]) sw.grants[current.id] = S.clone(current.matrix);
      var matrix = matrixTable(sw.grants[current.id], current.matrix, "grant", current.id);
      detailAccess += '<div class="stack stack-wide"><div><h2 class="section-title">' + esc(current.name) + '</h2><p class="prose">Checked permissions are granted by this server. You can uncheck anything the tool allows. Locked boxes are off on the tool, which is the ceiling.</p><p class="fine">Ceiling: ' + esc(describeMatrix(current.matrix)) + "</p></div>";
      detailAccess += '<div class="field"><span class="field-label">Role grant</span>' + matrix.html;
      if (matrix.locked.length) {
        detailAccess += '<div class="lock-note"><p class="fine">' + esc(matrix.locked.join(" · ")) + " is off on this tool.</p><a class=\"btn btn-secondary\" href=\"" + widerHref(current.id, "role") + "\">Request wider access</a></div>";
      }
      detailAccess += "</div></div>";
    }
    detailAccess += '<div class="block stack"><h2 class="section-title">Availability</h2><p class="prose">Derived from the selected tools. This list is read-only. Uncheck a plan to narrow. You cannot add a product or plan the tools do not already share.</p>' + plansEditor(sw.plans, "server", "server", sw.derived) + "</div></div>";
    var issues = serverProblems(sw);
    var save = issues.length ? disabledPrimary("Save server") : '<button type="button" class="btn btn-primary" data-action="save-server">Save server</button>';
    return page(crumbs, head + '<div class="split">' + listAccess + detailAccess + "</div>", footerBar(issues[0] ? esc(issues[0]) : "Step 3 of 3", linkBtn(base + "tools", "Back") + save));
  }

  function widerHref(toolId, kind) {
    return "#/tools/" + toolId + "/wider-access?kind=" + kind + "&return=" + encodeURIComponent(location.hash || "#/servers");
  }

  function viewReviews() {
    var rows = state.reviews.filter(function (review) { return review.status !== "withdrawn"; });
    var body = '<div class="page-head"><div><h1 class="page-title">Reviews</h1><p class="page-sub">Production is maker-checker. The person who asks cannot be the person who approves. Switch “Acting as” to review a request you submitted.</p></div></div>';
    if (!rows.length) body += '<div class="empty"><strong>No reviews yet.</strong><p>Promote a staging tool or server and request production approval.</p></div>';
    else {
      body += '<table class="table"><thead><tr><th>Request</th><th>Type</th><th>Maker</th><th>Reviewer</th><th>Status</th><th>Submitted</th></tr></thead><tbody>' + rows.map(function (review) {
        var record = targetOf(review);
        var name = record ? record.name : review.targetId;
        var kind = review.status === "approved" ? "production" : review.status === "rejected" ? "deprecated" : "staging";
        var label = review.status === "approved" ? "Approved" : review.status === "rejected" ? "Rejected" : "Pending";
        return '<tr data-href="#/reviews/' + review.id + '"><td><a class="rowlink" href="#/reviews/' + review.id + '"><div class="name">' + esc(name) + '</div><div class="sub">' + esc(review.id) + "</div></a></td><td>" + (review.targetType === "tool" ? "Tool" : "Server") + "</td><td>" + esc(review.maker) + "</td><td>" + esc(review.reviewer) + "</td><td>" + badge(label, kind) + "</td><td>" + esc(review.created) + "</td></tr>";
      }).join("") + "</tbody></table>";
    }
    return page(crumbHtml([{ label: "MCP Studio", href: "#/tools" }, { label: "Reviews" }]), body);
  }

  function viewReview(id) {
    var review = reviewById(id);
    var crumbs = crumbHtml([{ label: "MCP Studio", href: "#/tools" }, { label: "Reviews", href: "#/reviews" }, { label: review ? "Review" : "Not found" }]);
    if (!review) return notFound(crumbs);
    var record = targetOf(review);
    if (!record) return notFound(crumbs);
    var base = viewTools();
    var hint = tag(safetyLabel(record.safety || "read"), "blue");
    var stage = tag(record.status === "production" ? "Production" : "Staging", record.status === "production" ? "green" : "blue");
    var drawer = '<div class="backdrop"></div><aside class="drawer"><a class="drawer-x" href="#/tools" aria-label="Close">×</a><div class="drawer-body">' +
      '<h1 class="page-title">' + esc(record.name) + '</h1><p class="hint-12">' + esc(record.id) + " · " + esc(record.method || "GET") + " " + esc(record.path || "") + "</p>" +
      '<div class="kicker">' + stage + hint + tag("Internal + external", "grey") + "</div>" +
      '<div class="tabs"><span class="tab is-active">Overview</span><span class="tab">Inputs</span><span class="tab">Availability</span><span class="tab">Used in</span></div>' +
      '<div class="life"><div class="life-step is-done"><div class="life-track"><span class="life-dot"></span><span class="life-line"></span></div><div class="life-label">Draft</div><div class="life-when">Today</div></div>' +
      '<div class="life-step is-done"><div class="life-track"><span class="life-dot"></span><span class="life-line"></span></div><div class="life-label">Validated</div><div class="life-when">Today</div></div>' +
      '<div class="life-step is-done"><div class="life-track"><span class="life-dot"></span><span class="life-line"></span></div><div class="life-label">Staging</div><div class="life-when">Today</div></div>' +
      '<div class="life-step is-current"><div class="life-track"><span class="life-dot"></span></div><div class="life-label">Production</div><div class="life-when">Waiting</div></div></div>' +
      '<div class="inline inline-info"><span class="inline-ico">i</span><p>' + esc(review.maker) + " asked to move this tool to Production. You are the reviewer: someone other than the maker must approve. Changes reach the gateway in about 2 minutes after approval.</p></div>" +
      '<div class="kv"><div class="kv-row"><div class="k">Tool ID</div><div class="v">' + esc(record.id) + '</div></div><div class="kv-row"><div class="k">Source</div><div class="v">' + esc((record.method || "GET") + " " + (record.path || "")) + '</div></div><div class="kv-row"><div class="k">Module</div><div class="v">' + esc(record.module || "Tickets") + '</div></div><div class="kv-row"><div class="k">Hint for the LLM</div><div class="v">Read</div></div><div class="kv-row"><div class="k">Owner</div><div class="v">' + "ITSM Platform" + '</div></div><div class="kv-row"><div class="k">Version</div><div class="v">v1.0 · in staging since today</div></div></div>' +
      '<div><div class="section-title">Readiness checks <span class="tag tag-green">4 of 4 passed</span></div><ul class="checks"><li><span class="mark-pass">✓</span> Tool ID follows verbNoun format</li><li><span class="mark-pass">✓</span> Description is 40 or more characters</li><li><span class="mark-pass">✓</span> Every required input has a description</li><li><span class="mark-pass">✓</span> Safety hint is set (Read)</li></ul></div>' +
      (ui.rejectOpen ? textField("reject.reason", "Reason for the maker", ui.rejectReason, { area: true }) : "") +
      '</div><div class="drawer-foot"><button type="button" class="btn btn-secondary" data-action="open-reject">Withdraw request</button><button type="button" class="btn btn-primary" data-action="approve-review" data-id="' + review.id + '">Approve</button></div></aside>';
    base.overlay = drawer;
    base.footer = "";
    return base;
    var me = persona().name;
    var pending = review.status === "pending";
    var can = pending && me === review.reviewer && me !== review.maker;
    var why = "";
    if (pending && me === review.maker) why = "You submitted this. A different person has to approve it.";
    else if (pending && me !== review.reviewer) why = "Assigned to " + review.reviewer + ".";
    else if (review.status === "approved") why = "Approved by " + review.reviewer + ".";
    else if (review.status === "rejected") why = "Rejected by " + review.reviewer + ".";
    var body = '<div class="kicker">' + badge(review.targetType === "tool" ? "Tool" : "Server", "neutral") + badge(statusLabel(record.status), record.status) + "</div>";
    var showSub = !(pending && me === review.reviewer);
    body += '<div class="page-head"><div><h1 class="page-title">' + esc(record.name) + '</h1>' + (showSub && why ? '<p class="page-sub">' + esc(why) + "</p>" : "") + "</div></div>";
    if (pending && me === review.reviewer) {
      body += '<div class="banner banner-info"><p>' + esc(review.maker) + " asked to move this to production. You are the reviewer: someone other than the maker must approve. Check the description, safety hint, and inputs.</p></div>";
    }
    body += lifecycle(record, pending);
    if (review.note) body += '<div class="block"><h2 class="section-title">Note from ' + esc(review.maker) + '</h2><p class="prose">' + esc(review.note) + "</p></div>";
    if (review.reason) body += '<div class="banner banner-warning"><p>' + esc(review.reason) + "</p></div>";
    if (review.targetType === "tool") {
      body += '<div class="facts"><div class="fact"><span class="k">Tool ID</span><span class="v mono">' + esc(record.id) + '</span></div><div class="fact"><span class="k">Source</span><span class="v mono">' + esc(record.method) + " " + esc(record.path) + '</span></div><div class="fact"><span class="k">Module</span><span class="v">' + esc(record.module) + '</span></div><div class="fact"><span class="k">Owner</span><span class="v">' + esc(record.owner) + '</span></div><div class="fact"><span class="k">Safety hint</span><span class="v">' + esc(safetyLabel(record.safety)) + '</span></div><div class="fact"><span class="k">Offered on</span><span class="v">' + esc(offeredPhrase(record.plans)) + "</span></div></div>";
      body += '<div class="block"><h2 class="section-title">Description</h2><p class="prose">' + esc(record.description) + "</p></div>";
      body += '<div class="block"><h2 class="section-title">Inputs</h2>' + inputsTable(record.inputs) + "</div>";
      body += '<div class="block"><h2 class="section-title">Role ceiling</h2><p class="fine mb16">' + esc(describeMatrix(record.matrix)) + "</p>" + matrixTable(record.matrix, null, "readonly", record.id).html + "</div>";
      body += '<div class="block">' + checklist(readiness(record).checks) + "</div>";
    } else {
      body += '<div class="facts"><div class="fact"><span class="k">Endpoint</span><span class="v mono">' + esc(record.endpoint) + '</span></div><div class="fact"><span class="k">Audience</span><span class="v">' + esc(audienceLabel(record.audience)) + '</span></div><div class="fact"><span class="k">Owner</span><span class="v">' + esc(record.owner) + '</span></div><div class="fact"><span class="k">Offered on</span><span class="v">' + esc(offeredPhrase(record.plans)) + "</span></div></div>";
      body += '<div class="block"><h2 class="section-title">Description</h2><p class="prose">' + esc(record.description) + "</p></div>";
      body += '<div class="block"><h2 class="section-title">Tools and grants</h2>' + record.toolIds.map(function (toolId) {
        var tool = toolById(toolId);
        if (!tool) return "";
        var grant = record.grants[toolId] || tool.matrix;
        return '<div class="input-card"><div class="strong">' + esc(tool.name) + '</div><p class="fine mt8">' + esc(describeMatrix(grant)) + (isNarrowed(grant, tool.matrix) ? " · Narrowed" : "") + "</p></div>";
      }).join("") + "</div>";
    }
    if (ui.rejectOpen && can) {
      body += '<div class="block stack">' + textField("reject.reason", "Reason for the maker", ui.rejectReason, { area: true, placeholder: "Description is too vague for a customer-facing tool." }) + "</div>";
    }
    var actions = linkBtn(review.targetType === "tool" ? "#/tools/" + record.id : "#/servers/" + record.id, "Open record");
    if (can && !ui.rejectOpen) {
      actions += '<button type="button" class="btn btn-danger" data-action="open-reject">Reject with reason</button><button type="button" class="btn btn-primary" data-action="approve-review" data-id="' + review.id + '">Approve</button>';
    } else if (can && ui.rejectOpen) {
      var reasonOk = (ui.rejectReason || "").trim().length >= 3;
      actions += '<button type="button" class="btn btn-ghost" data-action="cancel-reject">Cancel</button>' + (reasonOk ? '<button type="button" class="btn btn-danger" data-action="confirm-reject" data-id="' + review.id + '">Confirm reject</button>' : disabledPrimary("Confirm reject").replace("btn-primary", "btn-danger"));
    }
    return page(crumbs, body, footerBar(why ? esc(why) : "Review", actions));
  }

  function routeView(route) {
    var p = route.parts;
    if (!p.length || (p[0] === "tools" && !p[1])) return viewTools();
    if (p[0] === "tools" && p[1] === "new") return viewToolWizard(p[2] || "source");
    if (p[0] === "tools" && p[2] === "edit") return viewToolEdit(p[1]);
    if (p[0] === "tools" && p[2] === "request-approval") return viewRequest(p[1], "tool");
    if (p[0] === "tools" && p[2] === "wider-access") return viewWider(p[1], route.params);
    if (p[0] === "tools" && p[1]) return viewTool(p[1], route.params.tab || "overview", route.params);
    if (p[0] === "servers" && !p[1]) return viewServers();
    if (p[0] === "servers" && p[1] === "new") return viewServerWizard(p[2] || "details");
    if (p[0] === "servers" && p[2] === "edit") return viewServerWizard(p[3] || "details", p[1]);
    if (p[0] === "servers" && p[2] === "request-approval") return viewRequest(p[1], "server");
    if (p[0] === "servers" && p[1]) return viewServer(p[1], route.params.tab || "overview", route.params);
    if (p[0] === "reviews" && !p[1]) return viewReviews();
    if (p[0] === "reviews" && p[1]) return viewReview(p[1]);
    return viewTools();
  }

  function captureFocus() {
    var el = document.activeElement;
    if (!el || !el.id || el === document.body) return null;
    return { id: el.id, start: el.selectionStart, end: el.selectionEnd };
  }

  function restoreFocus(snap) {
    if (!snap) return;
    var next = document.getElementById(snap.id);
    if (!next) return;
    next.focus();
    if (snap.start != null && next.setSelectionRange) {
      try { next.setSelectionRange(snap.start, snap.end); } catch (e) { /* number inputs */ }
    }
  }

  function render() {
    var route = parseRoute();
    handleFresh(route);
    route = parseRoute();
    var key = route.parts.join("/");
    var preserve = key === ui.lastKey;
    if (!preserve) {
      ui.listq = "";
      ui.rejectOpen = false;
      ui.pane = "details";
    }
    ui.lastKey = key;
    var content = document.querySelector(".content");
    var scroll = preserve && content ? content.scrollTop : 0;
    var focus = preserve ? captureFocus() : null;
    var view;
    try {
      view = routeView(route);
    } catch (err) {
      document.getElementById("app").innerHTML = '<pre style="padding:32px;white-space:pre-wrap">' + esc(err && err.stack ? err.stack : String(err)) + "</pre>";
      return;
    }
    document.getElementById("app").innerHTML = shell(view);
    restoreFocus(focus);
    var next = document.querySelector(".content");
    if (next) next.scrollTop = scroll;
    persist();
  }

  function requestRender() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(function () {
      scheduled = false;
      render();
    });
  }

  function toast(message) {
    ui.toast = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      ui.toast = null;
      requestRender();
    }, 2800);
    requestRender();
  }

  function setModel(path, value) {
    var p = path.split(".");
    if (p[0] === "flt") {
      ui.filters[p[1]][p[2]] = value;
      ui.filters[p[1]].page = 1;
      return;
    }
    if (p[0] === "listq") { ui.listq = value; return; }
    if (p[0] === "op") {
      var op = findOp(p[1]);
      if (!op) return;
      op[p[2]] = value;
      if (p[2] === "module") applyModule(op);
      return;
    }
    if (p[0] === "in") {
      var owner = findOp(p[1]);
      if (!owner || !owner.inputs[Number(p[2])]) return;
      owner.inputs[Number(p[2])][p[3]] = value;
      return;
    }
    if (p[0] === "tin") {
      if (!wizard.edit || !wizard.edit.inputs[Number(p[1])]) return;
      wizard.edit.inputs[Number(p[1])][p[2]] = value;
      return;
    }
    if (p[0] === "tool") {
      if (!wizard.edit) return;
      wizard.edit[p[1]] = value;
      if (p[1] === "module") applyModule(wizard.edit);
      return;
    }
    if (p[0] === "sw") {
      if (!wizard.server) return;
      wizard.server[p[1]] = value;
      return;
    }
    if (p[0] === "rev") {
      if (!ui.review) return;
      ui.review[p[1]] = value;
      return;
    }
    if (p[0] === "wide") {
      if (!ui.wider) return;
      ui.wider[p[1]] = value;
      return;
    }
    if (p[0] === "reject") ui.rejectReason = value;
  }

  function uniqueToolId(base) {
    var id = isCamel(base) ? base : "importedTool";
    var n = id;
    var i = 2;
    var taken = {};
    while (toolById(n) || taken[n]) {
      n = id + "V" + i;
      i += 1;
      if (i > 20) break;
    }
    return n;
  }

  function saveTools() {
    var tw = wizard.tool;
    var included = tw.ops.filter(function (op) { return op.include; });
    var blocked = [];
    included.forEach(function (op) { opProblems(op).forEach(function (issue) { blocked.push(issue); }); });
    if (blocked.length) { toast(blocked[0]); return; }
    var reserved = {};
    var made = [];
    included.forEach(function (op) {
      var id = op.id;
      if (toolById(id) || reserved[id]) {
        id = uniqueToolId(op.id);
        while (reserved[id] || toolById(id)) id = uniqueToolId(id + "X");
      }
      reserved[id] = true;
      state.tools.unshift({
        id: id,
        name: op.name.trim(),
        method: op.method,
        path: op.path,
        module: op.module,
        access: op.access,
        owner: op.owner,
        status: "draft",
        safety: op.safety,
        updated: "Today",
        version: "v1.0",
        description: op.description.trim(),
        products: op.products.slice(),
        plans: S.clone(op.plans),
        matrix: S.clone(op.matrix),
        history: { draft: "Today" },
        approvedBy: "",
        approvedOn: "",
        rejection: null,
        inputs: S.clone(op.inputs)
      });
      made.push(op.name);
    });
    wizard.tool = null;
    ui.filters.tools.page = 1;
    location.hash = "#/tools";
    toast("Saved " + made.length + " draft tool" + (made.length === 1 ? "" : "s"));
  }

  function saveEdit() {
    var edit = wizard.edit;
    var issues = opProblems(edit);
    if (issues.length) { toast(issues[0]); return; }
    var tool = toolById(edit.id);
    ["name", "description", "module", "owner", "safety", "access", "products", "plans", "matrix", "inputs"].forEach(function (key) {
      tool[key] = S.clone(edit[key]);
    });
    tool.updated = "Today";
    var demoted = tool.status === "validated" || tool.status === "staging";
    if (demoted) {
      tool.status = "draft";
      tool.rejection = null;
      withdraw("tool", tool.id);
    }
    wizard.edit = null;
    location.hash = "#/tools/" + tool.id;
    toast(demoted ? "Saved. Validate this tool again before it can move on." : "Tool saved");
  }

  function saveServer() {
    var sw = wizard.server;
    syncServerPlans(sw);
    var issues = serverProblems(sw);
    if (issues.length) { toast(issues[0]); return; }
    var grants = {};
    sw.toolIds.forEach(function (id) {
      var tool = toolById(id);
      grants[id] = clampGrant(sw.grants[id] || tool.matrix, tool.matrix);
    });
    if (sw.mode === "edit") {
      var server = serverById(sw.serverId);
      server.name = sw.name.trim();
      server.description = sw.description.trim();
      server.owner = sw.owner;
      server.audience = sw.audience;
      server.toolIds = sw.toolIds.slice();
      server.grants = grants;
      server.plans = S.clone(sw.plans);
      server.updated = "Today";
      var demoted = server.status === "validated" || server.status === "staging";
      if (demoted) {
        server.status = "draft";
        server.rejection = null;
        withdraw("server", server.id);
      }
      wizard.server = null;
      location.hash = "#/servers/" + server.id;
      toast(demoted ? "Saved. Validate this server again before it can move on." : "Server saved");
      return;
    }
    var base = slugify(sw.name) || "server";
    var id = base;
    var n = 2;
    while (serverById(id)) { id = base + "-" + n; n += 1; }
    state.servers.unshift({
      id: id,
      name: sw.name.trim(),
      endpoint: endpointFor(sw),
      description: sw.description.trim(),
      owner: sw.owner,
      audience: sw.audience,
      status: "draft",
      updated: "Today",
      history: { draft: "Today" },
      approvedBy: "",
      approvedOn: "",
      rejection: null,
      toolIds: sw.toolIds.slice(),
      grants: grants,
      plans: S.clone(sw.plans)
    });
    wizard.server = null;
    location.hash = "#/servers/" + id;
    toast("Server saved as a draft");
  }

  function withdraw(type, id) {
    state.reviews.forEach(function (review) {
      if (review.targetType === type && review.targetId === id && review.status === "pending") {
        review.status = "withdrawn";
        review.reason = "Withdrawn because the record was edited.";
      }
    });
  }

  function validate(type, id) {
    var record = type === "tool" ? toolById(id) : serverById(id);
    var issues = type === "tool" ? opProblems(record) : serverProblems(record);
    if (issues.length) { toast(issues[0]); return; }
    record.status = "validated";
    record.history = record.history || {};
    record.history.validated = "Today";
    record.updated = "Today";
    record.rejection = null;
    toast("Marked as validated");
    requestRender();
  }

  function promote(type, id) {
    var record = type === "tool" ? toolById(id) : serverById(id);
    if (!record || record.status !== "validated") { toast("Validate it before staging"); return; }
    record.status = "staging";
    record.history = record.history || {};
    record.history.staging = "Today";
    record.updated = "Today";
    toast("Promoted to staging");
    requestRender();
  }

  function sendReview(type, id) {
    var record = type === "tool" ? toolById(id) : serverById(id);
    if (!record || record.status !== "staging") { toast("Promote to staging first"); return; }
    if (pendingFor(type, id)) { toast("A review is already open"); return; }
    state.reviews.unshift({
      id: uid("rev"),
      targetType: type,
      targetId: id,
      maker: persona().name,
      reviewer: ui.review.reviewer,
      note: (ui.review.note || "").trim(),
      status: "pending",
      reason: "",
      created: "Today"
    });
    record.rejection = null;
    ui.review = null;
    location.hash = (type === "tool" ? "#/tools/" : "#/servers/") + id;
    toast("Approval requested from " + state.reviews[0].reviewer);
  }

  function approveReview(id) {
    var review = reviewById(id);
    var record = targetOf(review);
    if (!review || !record || persona().name !== review.reviewer || persona().name === review.maker) {
      toast("A different person has to approve this");
      return;
    }
    review.status = "approved";
    record.status = "production";
    record.history = record.history || {};
    record.history.production = "Today";
    record.approvedBy = persona().name;
    record.approvedOn = "Today";
    record.updated = "Today";
    record.rejection = null;
    location.hash = (review.targetType === "tool" ? "#/tools/" : "#/servers/") + review.targetId + "?just=1";
    toast(record.name + " is live in production");
  }

  function confirmReject(id) {
    var review = reviewById(id);
    var reason = (ui.rejectReason || "").trim();
    if (reason.length < 3) { toast("Add a short reason"); return; }
    if (!review || persona().name !== review.reviewer || persona().name === review.maker) {
      toast("A different person has to reject this");
      return;
    }
    var record = targetOf(review);
    review.status = "rejected";
    review.reason = reason;
    record.rejection = { by: persona().name, reason: reason, when: "Today" };
    record.updated = "Today";
    ui.rejectOpen = false;
    ui.rejectReason = "";
    location.hash = (review.targetType === "tool" ? "#/tools/" : "#/servers/") + review.targetId;
    toast("Sent back to " + review.maker);
  }

  function sendWider(toolId) {
    var tool = toolById(toolId);
    var draft = ui.wider;
    if (!tool || !draft) return;
    var req = {
      id: uid("wide"),
      toolId: toolId,
      kind: draft.kind,
      maker: persona().name,
      note: (draft.note || "").trim(),
      status: "pending",
      created: "Today"
    };
    if (draft.kind === "audience") {
      if (tool.access === "both") { toast("Already available on public servers"); return; }
    } else {
      var bits = (draft.cell || "").split("|");
      if (!bits[0] || !bits[1] || (tool.matrix[bits[0]] && tool.matrix[bits[0]][bits[1]])) {
        toast("Choose a permission the tool does not already allow");
        return;
      }
      req.perm = bits[0];
      req.role = bits[1];
    }
    state.wider.unshift(req);
    var back = ui.widerReturn || ("#/tools/" + toolId + "?tab=access");
    ui.wider = null;
    location.hash = back;
    toast("Wider access requested");
  }

  function decideWider(id, approve) {
    var req = state.wider.filter(function (item) { return item.id === id; })[0];
    if (!req || req.status !== "pending") return;
    if (req.maker === persona().name) { toast("Someone else has to approve this"); return; }
    var tool = toolById(req.toolId);
    if (approve) {
      if (req.kind === "audience") tool.access = "both";
      else tool.matrix[req.perm][req.role] = true;
      req.status = "approved";
      tool.updated = "Today";
      toast("Ceiling updated");
    } else {
      req.status = "declined";
      toast("Request declined");
    }
    requestRender();
  }

  function copyText(value) {
    var done = function () { toast("Endpoint copied"); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(value).then(done).catch(function () {
        fallbackCopy(value);
        done();
      });
    } else {
      fallbackCopy(value);
      done();
    }
  }

  function fallbackCopy(value) {
    var area = document.createElement("textarea");
    area.value = value;
    document.body.appendChild(area);
    area.select();
    try { document.execCommand("copy"); } catch (e) { /* ignore */ }
    area.remove();
  }

  function onField(event) {
    var target = event.target;
    if (!target || !target.dataset || !target.dataset.model) return;
    if (event.type === "input" && (target.type === "checkbox" || target.tagName === "SELECT")) return;
    if (event.type === "change" && (target.type === "text" || target.type === "search" || target.tagName === "TEXTAREA")) return;
    var value = target.type === "checkbox" ? target.checked : target.value;
    setModel(target.dataset.model, value);
    requestRender();
  }

  function onAction(el) {
    var action = el.dataset.action;
    if (action === "plan" || action === "matrix" || action === "persona") return;
    if (action === "select") {
      var id = el.dataset.id;
      if (el.dataset.select === "op") wizard.tool.selectedId = id;
      if (el.dataset.select === "op-access") wizard.tool.accessSelectedId = id;
      if (el.dataset.select === "sw-tool") wizard.server.selectedId = id;
      if (el.dataset.select === "sw-access") wizard.server.accessSelectedId = id;
      requestRender();
      return;
    }
    if (action === "choose-source") {
      var tw = ensureToolWizard();
      tw.source = "api";
      tw.file = null;
      tw.ops = prepareOps(S.apiOps());
      tw.selectedId = tw.ops[0].localId;
      tw.accessSelectedId = null;
      requestRender();
      return;
    }
    if (action === "attach-zip") {
      var zip = ensureToolWizard();
      zip.source = "zip";
      zip.file = { name: "freshservice-api-spec-draft.zip", size: "2.4 MB" };
      zip.ops = prepareOps(S.zipOps());
      zip.selectedId = zip.ops[0].localId;
      zip.accessSelectedId = null;
      requestRender();
      return;
    }
    if (action === "remove-zip") {
      wizard.tool.source = null;
      wizard.tool.file = null;
      wizard.tool.ops = [];
      wizard.tool.selectedId = null;
      requestRender();
      return;
    }
    if (action === "include-op") {
      var op = findOp(el.dataset.id);
      if (op) op.include = !op.include;
      requestRender();
      return;
    }
    if (action === "include-server-tool") {
      var sw = wizard.server;
      var tool = toolById(el.dataset.id);
      if (!toolAllowed(tool, sw.audience)) return;
      if (sw.toolIds.indexOf(tool.id) === -1) {
        sw.toolIds.push(tool.id);
        if (!sw.grants[tool.id]) sw.grants[tool.id] = S.clone(tool.matrix);
      } else sw.toolIds = sw.toolIds.filter(function (item) { return item !== tool.id; });
      requestRender();
      return;
    }
    if (action === "access-set") {
      var scope = el.dataset.scope;
      var record = scope === "edit" ? wizard.edit : findOp(el.dataset.id);
      if (record) record.access = el.dataset.value;
      requestRender();
      return;
    }
    if (action === "audience") {
      wizard.server.audience = el.dataset.value;
      wizard.server.toolIds = wizard.server.toolIds.filter(function (toolId) {
        return toolAllowed(toolById(toolId), wizard.server.audience);
      });
      requestRender();
      return;
    }
    if (action === "pane") { ui.pane = el.dataset.pane; requestRender(); return; }
    if (action === "add-input") {
      var bucket = el.dataset.scope === "edit" ? wizard.edit : findOp(el.dataset.id);
      bucket.inputs.push({ name: "", type: "string", in: "query", required: false, description: "" });
      requestRender();
      return;
    }
    if (action === "remove-input") {
      var holder = el.dataset.scope === "edit" ? wizard.edit : findOp(el.dataset.id);
      holder.inputs.splice(Number(el.dataset.index), 1);
      requestRender();
      return;
    }
    if (action === "save-tools") return saveTools();
    if (action === "save-edit") return saveEdit();
    if (action === "save-server") return saveServer();
    if (action === "validate") return validate(el.dataset.type, el.dataset.id);
    if (action === "promote") return promote(el.dataset.type, el.dataset.id);
    if (action === "send-review") return sendReview(el.dataset.type, el.dataset.id);
    if (action === "approve-review") return approveReview(el.dataset.id);
    if (action === "open-reject") { ui.rejectOpen = true; requestRender(); return; }
    if (action === "cancel-reject") { ui.rejectOpen = false; requestRender(); return; }
    if (action === "confirm-reject") return confirmReject(el.dataset.id);
    if (action === "send-wider") return sendWider(el.dataset.id);
    if (action === "approve-wider") return decideWider(el.dataset.id, true);
    if (action === "decline-wider") return decideWider(el.dataset.id, false);
    if (action === "copy") return copyText(el.dataset.value);
    if (action === "mine") { ui.filters.tools.mine = !ui.filters.tools.mine; ui.filters.tools.page = 1; requestRender(); return; }
    if (action === "page") {
      ui.filters[el.dataset.which].page = Number(el.dataset.page);
      requestRender();
      return;
    }
    if (action === "nav") { ui.navExpanded = !ui.navExpanded; requestRender(); return; }
    if (action === "cycle-persona") {
      state.persona = state.persona === "nithin" ? "arjun" : "nithin";
      toast("Acting as " + persona().name);
      return;
    }
    if (action === "clear-search") { ui.filters.tools.q = ""; requestRender(); return; }
    if (action === "reset") {
      state = S.seed();
      wizard = { tool: null, server: null, edit: null };
      ui.filters = defaultFilters();
      ui.wider = null;
      ui.review = null;
      try { localStorage.removeItem(KEY); sessionStorage.removeItem(WKEY); } catch (e) { /* ignore */ }
      if ((location.hash || "") !== "#/tools") location.hash = "#/tools";
      else render();
      toast("Demo data reset");
    }
  }

  function onChange(event) {
    var target = event.target;
    if (!target || !target.dataset) return;
    if (target.dataset.action === "persona") {
      state.persona = target.value;
      ui.filters.tools.page = 1;
      requestRender();
      return;
    }
    if (target.dataset.action === "matrix") {
      var scope = target.dataset.scope;
      var matrix;
      if (scope === "op") matrix = findOp(target.dataset.id).matrix;
      else if (scope === "edit") matrix = wizard.edit.matrix;
      else {
        var tool = toolById(target.dataset.id);
        if (!tool.matrix[target.dataset.perm][target.dataset.role]) return;
        if (!wizard.server.grants[tool.id]) wizard.server.grants[tool.id] = S.clone(tool.matrix);
        matrix = wizard.server.grants[tool.id];
      }
      matrix[target.dataset.perm][target.dataset.role] = target.checked;
      requestRender();
      return;
    }
    if (target.dataset.action === "plan") {
      var plans;
      if (target.dataset.scope === "op") plans = findOp(target.dataset.id).plans;
      else if (target.dataset.scope === "edit") plans = wizard.edit.plans;
      else {
        wizard.server.plansTouched = true;
        syncServerPlans(wizard.server);
        plans = wizard.server.plans;
      }
      var product = target.dataset.product;
      if (!plans[product]) plans[product] = [];
      var index = plans[product].indexOf(target.dataset.plan);
      if (target.checked && index === -1) plans[product].push(target.dataset.plan);
      if (!target.checked && index !== -1) plans[product].splice(index, 1);
      requestRender();
    }
  }

  document.addEventListener("click", function (event) {
    var actionEl = event.target.closest("[data-action]");
    if (actionEl) {
      onAction(actionEl);
      return;
    }
    var row = event.target.closest("[data-href]");
    if (row && !event.target.closest("a,button,input,select,textarea,label")) {
      location.hash = row.getAttribute("data-href").replace(/^#/, "");
    }
  });
  document.addEventListener("input", onField);
  document.addEventListener("change", function (event) {
    onChange(event);
    onField(event);
  });
  window.addEventListener("hashchange", render);

  if (!location.hash) location.hash = "#/tools";
  else render();
})();
