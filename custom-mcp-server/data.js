/* Freshservice sample catalog for the MCP Studio prototype. */
(function () {
  var PRODUCTS = {
    itsm: { id: "itsm", name: "Freshservice ITSM", plans: ["starter", "growth", "pro", "enterprise"] },
    itam: { id: "itam", name: "Freshservice ITAM", plans: ["growth", "pro", "enterprise"] }
  };

  var PLAN_LABEL = {
    starter: "Starter",
    growth: "Growth",
    pro: "Pro",
    enterprise: "Enterprise"
  };

  var ROLES = ["admin", "agent", "requester"];
  var ROLE_LABEL = { admin: "Admin", agent: "Agent", requester: "Requester" };
  var PERMS = ["read", "write", "delete"];
  var PERM_LABEL = { read: "Read", write: "Write", delete: "Delete" };

  var OWNERS = ["ITSM Platform", "Freddy AI", "ITAM", "ITOM"];
  var REVIEWERS = [
    { name: "Arjun Mehta", team: "MCP platform team" },
    { name: "Priya Shah", team: "ITSM security" },
    { name: "Devika Rao", team: "ITAM governance" }
  ];

  var PERSONAS = {
    nithin: { id: "nithin", name: "Nithin Kumar", role: "Maker", team: "ITSM Platform", initials: "NK" },
    arjun: { id: "arjun", name: "Arjun Mehta", role: "Reviewer", team: "MCP platform team", initials: "AM" }
  };

  var MODULES = ["Tickets", "Assets", "Changes", "Requesters", "Solutions", "Problems", "Releases", "Service catalog"];

  function defaultMatrix() {
    return {
      read: { admin: true, agent: true, requester: true },
      write: { admin: true, agent: true, requester: false },
      delete: { admin: true, agent: false, requester: false }
    };
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function plansFor(product, list) {
    var out = {};
    out[product] = list.slice();
    return out;
  }

  function allItsm() {
    return plansFor("itsm", PRODUCTS.itsm.plans);
  }

  function allItam() {
    return plansFor("itam", PRODUCTS.itam.plans);
  }

  function inp(name, type, where, required, description) {
    return { name: name, type: type, in: where, required: required, description: description };
  }

  function tool(partial) {
    var base = {
      version: "v1.0",
      access: "internal",
      safety: "read",
      matrix: defaultMatrix(),
      history: {},
      approvedBy: "",
      approvedOn: "",
      rejection: null
    };
    var row = Object.assign(base, partial);
    if (!row.products) row.products = row.module === "Assets" ? ["itam"] : ["itsm"];
    if (!row.plans) row.plans = row.module === "Assets" ? allItam() : allItsm();
    return row;
  }

  var tools = [
    tool({
      id: "createTicket",
      name: "Create ticket",
      method: "POST",
      path: "/api/v2/tickets",
      module: "Tickets",
      access: "both",
      owner: "ITSM Platform",
      status: "production",
      safety: "write",
      updated: "2 days ago",
      version: "v1.4",
      description: "Creates a Freshservice ticket. Pass requester, subject, description, priority, and source. Returns the new ticket id and display id.",
      history: { draft: "6 months ago", validated: "6 months ago", staging: "5 months ago", production: "5 months ago" },
      approvedBy: "Arjun Mehta",
      approvedOn: "5 months ago",
      inputs: [
        inp("email", "string", "body", true, "Requester email. Freshservice creates the requester when the address is new."),
        inp("subject", "string", "body", true, "Short summary shown in the ticket list and in notifications."),
        inp("description", "string", "body", true, "Ticket body. HTML is accepted."),
        inp("priority", "integer", "body", false, "1 Low, 2 Medium, 3 High, 4 Urgent. Defaults to Low."),
        inp("status", "integer", "body", false, "2 Open, 3 Pending, 4 Resolved, 5 Closed. Defaults to Open."),
        inp("source", "integer", "body", false, "1 Email, 2 Portal, 3 Phone, 7 Chat, 9 Yammer. Defaults to Portal.")
      ]
    }),
    tool({
      id: "findSimilarTickets",
      name: "Find similar tickets",
      method: "GET",
      path: "/api/v2/tickets/{id}/similar",
      module: "Tickets",
      access: "internal",
      owner: "Freddy AI",
      status: "staging",
      safety: "read",
      updated: "Today",
      description: "Finds tickets similar to a given ticket, based on its subject and description. Returns up to 10 tickets with their IDs and subjects.",
      plans: plansFor("itsm", ["pro", "enterprise"]),
      history: { draft: "Today", validated: "Today", staging: "Today" },
      inputs: [
        inp("id", "integer", "path", true, "Ticket to compare against."),
        inp("limit", "integer", "query", false, "Maximum similar tickets to return. Default 10.")
      ]
    }),
    tool({
      id: "getTicketActivities",
      name: "Get ticket activities",
      method: "GET",
      path: "/api/v2/tickets/{id}/activities",
      module: "Tickets",
      access: "internal",
      owner: "ITSM Platform",
      status: "staging",
      safety: "read",
      updated: "5 days ago",
      description: "Returns the activity stream for a ticket: status changes, replies, private notes, and field updates, newest first.",
      history: { draft: "2 weeks ago", validated: "1 week ago", staging: "5 days ago" },
      inputs: [
        inp("id", "integer", "path", true, "Ticket display id."),
        inp("per_page", "integer", "query", false, "Page size. Default 30, maximum 100.")
      ]
    }),
    tool({
      id: "getAssetDependencies",
      name: "Get asset dependencies",
      method: "GET",
      path: "/api/v2/assets/{id}/relationships",
      module: "Assets",
      access: "both",
      owner: "ITAM",
      status: "production",
      safety: "read",
      updated: "1 week ago",
      version: "v1.1",
      description: "Lists upstream and downstream relationships for a configuration item, including impact direction and relationship type.",
      history: { draft: "2 months ago", validated: "2 months ago", staging: "7 weeks ago", production: "1 month ago" },
      approvedBy: "Devika Rao",
      approvedOn: "1 month ago",
      inputs: [
        inp("id", "integer", "path", true, "Asset display id."),
        inp("relationship_type", "string", "query", false, "Filter, for example Depends On, Uses, or Connected To.")
      ]
    }),
    tool({
      id: "updateChangeRequest",
      name: "Update change request",
      method: "PUT",
      path: "/api/v2/changes/{id}",
      module: "Changes",
      access: "internal",
      owner: "ITOM",
      status: "draft",
      safety: "write",
      updated: "Today",
      description: "Updates a change request. Use it to set planning fields, risk, change type, or to move the change through its workflow.",
      history: { draft: "Today" },
      inputs: [
        inp("id", "integer", "path", true, "Change display id."),
        inp("status", "integer", "body", false, "Change status id from the workflow."),
        inp("risk", "integer", "body", false, "1 Low, 2 Medium, 3 High, 4 Very high."),
        inp("change_type", "integer", "body", false, "1 Minor, 2 Standard, 3 Major, 4 Emergency.")
      ]
    }),
    tool({
      id: "getRequesterV1",
      name: "Get requester (v1)",
      method: "GET",
      path: "/api/v2/requesters/{id}",
      module: "Requesters",
      access: "internal",
      owner: "ITSM Platform",
      status: "deprecated",
      safety: "read",
      updated: "3 months ago",
      version: "v1.0",
      description: "Returns one requester. Deprecated in favor of the current requester tool, which includes department and custom fields.",
      history: { draft: "1 year ago", validated: "1 year ago", staging: "11 months ago", production: "11 months ago" },
      approvedBy: "Priya Shah",
      approvedOn: "11 months ago",
      inputs: [inp("id", "integer", "path", true, "Requester id.")]
    }),
    tool({
      id: "listTickets",
      name: "List tickets",
      method: "GET",
      path: "/api/v2/tickets",
      module: "Tickets",
      access: "both",
      owner: "ITSM Platform",
      status: "production",
      safety: "read",
      updated: "6 days ago",
      description: "Lists tickets the caller is allowed to see, with Freshservice filters for requester, agent, status, and updated-since.",
      history: { draft: "8 months ago", validated: "8 months ago", staging: "7 months ago", production: "7 months ago" },
      approvedBy: "Arjun Mehta",
      approvedOn: "7 months ago",
      inputs: [
        inp("filter", "string", "query", false, "Preset filter: new_and_my_open, watching, spam, or deleted."),
        inp("email", "string", "query", false, "Only tickets requested by this email address."),
        inp("updated_since", "string", "query", false, "ISO 8601 timestamp. Returns tickets updated after this moment.")
      ]
    }),
    tool({
      id: "getTicket",
      name: "Get ticket",
      method: "GET",
      path: "/api/v2/tickets/{id}",
      module: "Tickets",
      access: "both",
      owner: "ITSM Platform",
      status: "production",
      safety: "read",
      updated: "2 days ago",
      description: "Returns one ticket, including subject, status, priority, requester, assignee, and the description.",
      history: { draft: "8 months ago", validated: "8 months ago", staging: "7 months ago", production: "7 months ago" },
      approvedBy: "Arjun Mehta",
      approvedOn: "7 months ago",
      inputs: [
        inp("id", "integer", "path", true, "Ticket display id."),
        inp("include", "string", "query", false, "Embed related records: requester, stats, or conversations.")
      ]
    }),
    tool({
      id: "updateTicket",
      name: "Update ticket",
      method: "PUT",
      path: "/api/v2/tickets/{id}",
      module: "Tickets",
      access: "both",
      owner: "ITSM Platform",
      status: "production",
      safety: "write",
      updated: "1 day ago",
      version: "v1.3",
      description: "Updates ticket fields such as status, priority, group, agent, subject, or description. Returns the updated ticket.",
      history: { draft: "8 months ago", validated: "8 months ago", staging: "7 months ago", production: "7 months ago" },
      approvedBy: "Arjun Mehta",
      approvedOn: "7 months ago",
      inputs: [
        inp("id", "integer", "path", true, "Ticket display id."),
        inp("subject", "string", "body", false, "Replacement subject."),
        inp("description", "string", "body", false, "Replacement description. HTML is accepted."),
        inp("status", "integer", "body", false, "2 Open, 3 Pending, 4 Resolved, 5 Closed."),
        inp("priority", "integer", "body", false, "1 Low, 2 Medium, 3 High, 4 Urgent.")
      ]
    }),
    tool({
      id: "addTicketNote",
      name: "Add note to ticket",
      method: "POST",
      path: "/api/v2/tickets/{id}/notes",
      module: "Tickets",
      access: "internal",
      owner: "ITSM Platform",
      status: "production",
      safety: "write",
      updated: "4 days ago",
      description: "Adds a public or private note to a ticket. Private notes stay with agents and never go to the requester.",
      history: { draft: "4 months ago", validated: "4 months ago", staging: "3 months ago", production: "3 months ago" },
      approvedBy: "Priya Shah",
      approvedOn: "3 months ago",
      inputs: [
        inp("id", "integer", "path", true, "Ticket display id."),
        inp("body", "string", "body", true, "Note body. HTML is accepted."),
        inp("private", "boolean", "body", false, "True keeps the note internal. Default is private.")
      ]
    }),
    tool({
      id: "replyToTicket",
      name: "Reply to ticket",
      method: "POST",
      path: "/api/v2/tickets/{id}/reply",
      module: "Tickets",
      access: "both",
      owner: "ITSM Platform",
      status: "staging",
      safety: "write",
      updated: "Yesterday",
      description: "Sends a public reply to the requester and records it on the ticket conversation.",
      plans: plansFor("itsm", ["growth", "pro", "enterprise"]),
      history: { draft: "1 week ago", validated: "3 days ago", staging: "Yesterday" },
      inputs: [
        inp("id", "integer", "path", true, "Ticket display id."),
        inp("body", "string", "body", true, "Reply body emailed to the requester. HTML is accepted.")
      ]
    }),
    tool({
      id: "searchSolutionArticles",
      name: "Search solution articles",
      method: "GET",
      path: "/api/v2/solutions/articles/search",
      module: "Solutions",
      access: "both",
      owner: "ITSM Platform",
      status: "production",
      safety: "read",
      updated: "1 week ago",
      description: "Searches published solution articles by keyword and folder. Use it to suggest a resolution before opening a ticket.",
      history: { draft: "3 months ago", validated: "3 months ago", staging: "10 weeks ago", production: "2 months ago" },
      approvedBy: "Arjun Mehta",
      approvedOn: "2 months ago",
      inputs: [
        inp("search_term", "string", "query", true, "Words to match against article title and body."),
        inp("per_page", "integer", "query", false, "Page size. Default 10.")
      ]
    }),
    tool({
      id: "deleteTicket",
      name: "Delete ticket",
      method: "DELETE",
      path: "/api/v2/tickets/{id}",
      module: "Tickets",
      access: "internal",
      owner: "ITSM Platform",
      status: "validated",
      safety: "delete",
      updated: "3 days ago",
      description: "Moves a ticket to the trash. The ticket can be restored until it is permanently deleted.",
      plans: plansFor("itsm", ["enterprise"]),
      history: { draft: "1 week ago", validated: "3 days ago" },
      inputs: [inp("id", "integer", "path", true, "Ticket display id to delete.")]
    }),
    tool({
      id: "getAsset",
      name: "Get asset",
      method: "GET",
      path: "/api/v2/assets/{display_id}",
      module: "Assets",
      access: "both",
      owner: "ITAM",
      status: "production",
      safety: "read",
      updated: "2 weeks ago",
      description: "Returns one asset, including asset type, impact, assigned user, department, and location.",
      history: { draft: "5 months ago", validated: "5 months ago", staging: "4 months ago", production: "4 months ago" },
      approvedBy: "Devika Rao",
      approvedOn: "4 months ago",
      inputs: [inp("display_id", "integer", "path", true, "Asset display id.")]
    }),
    tool({
      id: "listChanges",
      name: "List changes",
      method: "GET",
      path: "/api/v2/changes",
      module: "Changes",
      access: "internal",
      owner: "ITOM",
      status: "validated",
      safety: "read",
      updated: "8 days ago",
      description: "Lists change requests with filters for status, priority, and the agent who owns the change.",
      history: { draft: "2 weeks ago", validated: "8 days ago" },
      inputs: [
        inp("updated_since", "string", "query", false, "ISO 8601 timestamp."),
        inp("email", "string", "query", false, "Only changes requested by this email.")
      ]
    }),
    tool({
      id: "createRequester",
      name: "Create requester",
      method: "POST",
      path: "/api/v2/requesters",
      module: "Requesters",
      access: "internal",
      owner: "ITSM Platform",
      status: "draft",
      safety: "write",
      updated: "Today",
      description: "Creates a requester with a primary email, name, and optional department or job title.",
      history: { draft: "Today" },
      inputs: [
        inp("primary_email", "string", "body", true, "Unique email address for the requester."),
        inp("first_name", "string", "body", true, "Given name."),
        inp("last_name", "string", "body", false, "Family name."),
        inp("department_ids", "string", "body", false, "Comma-separated department ids.")
      ]
    })
  ];

  function narrowedEmployee() {
    var matrix = defaultMatrix();
    matrix.write.agent = false;
    matrix.delete.admin = false;
    return matrix;
  }

  function fullGrant() {
    return defaultMatrix();
  }

  var servers = [
    {
      id: "ticket-resolver",
      name: "Ticket resolver",
      endpoint: "mcp.freshworks.com/v1/ticket-resolver",
      description: "Helps customers' AI agents resolve tickets: create tickets, read the ticket, update fields, and search solution articles.",
      owner: "ITSM Platform",
      audience: "public",
      status: "production",
      updated: "2 days ago",
      history: { draft: "5 months ago", validated: "5 months ago", staging: "4 months ago", production: "4 months ago" },
      approvedBy: "Arjun Mehta",
      approvedOn: "4 months ago",
      rejection: null,
      toolIds: ["createTicket", "getTicket", "updateTicket", "searchSolutionArticles"],
      grants: {
        createTicket: fullGrant(),
        getTicket: fullGrant(),
        updateTicket: fullGrant(),
        searchSolutionArticles: fullGrant()
      },
      plans: { itsm: ["pro", "enterprise"] }
    },
    {
      id: "employee-portal",
      name: "Employee portal",
      endpoint: "mcp.freshworks.com/v1/employee-portal",
      description: "Lets an employee assistant list and read their tickets, create a new one, and look up a help article.",
      owner: "ITSM Platform",
      audience: "public",
      status: "production",
      updated: "6 days ago",
      history: { draft: "3 months ago", validated: "3 months ago", staging: "10 weeks ago", production: "2 months ago" },
      approvedBy: "Priya Shah",
      approvedOn: "2 months ago",
      rejection: null,
      toolIds: ["createTicket", "listTickets", "getTicket", "searchSolutionArticles"],
      grants: {
        createTicket: narrowedEmployee(),
        listTickets: fullGrant(),
        getTicket: fullGrant(),
        searchSolutionArticles: fullGrant()
      },
      plans: { itsm: ["starter", "growth", "pro", "enterprise"] }
    },
    {
      id: "major-incident-desk",
      name: "Major incident desk",
      endpoint: "mcp.freshworks.com/v1/major-incident-desk",
      description: "Internal desk for major incidents. Agents create tickets, read them, and add private notes while the bridge is open.",
      owner: "ITSM Platform",
      audience: "internal",
      status: "production",
      updated: "4 days ago",
      history: { draft: "2 months ago", validated: "7 weeks ago", staging: "6 weeks ago", production: "1 month ago" },
      approvedBy: "Arjun Mehta",
      approvedOn: "1 month ago",
      rejection: null,
      toolIds: ["createTicket", "getTicket", "addTicketNote"],
      grants: {
        createTicket: fullGrant(),
        getTicket: fullGrant(),
        addTicketNote: fullGrant()
      },
      plans: { itsm: ["pro", "enterprise"] }
    },
    {
      id: "freddy-ticket-assist",
      name: "Freddy ticket assist",
      endpoint: "mcp.freshworks.com/v1/freddy-ticket-assist",
      description: "Tools Freddy uses inside Freshservice: read tickets, list the queue, fetch the activity stream, and add an agent note.",
      owner: "Freddy AI",
      audience: "internal",
      status: "production",
      updated: "5 days ago",
      history: { draft: "4 months ago", validated: "4 months ago", staging: "3 months ago", production: "3 months ago" },
      approvedBy: "Arjun Mehta",
      approvedOn: "3 months ago",
      rejection: null,
      toolIds: ["getTicketActivities", "addTicketNote", "listTickets", "getTicket"],
      grants: {
        getTicketActivities: fullGrant(),
        addTicketNote: fullGrant(),
        listTickets: fullGrant(),
        getTicket: fullGrant()
      },
      plans: { itsm: ["pro", "enterprise"] }
    },
    {
      id: "asset-insights",
      name: "Asset insights",
      endpoint: "mcp.freshworks.com/v1/asset-insights",
      description: "Gives a customer AI client read access to assets and their dependencies so it can explain impact.",
      owner: "ITAM",
      audience: "public",
      status: "staging",
      updated: "1 week ago",
      history: { draft: "3 weeks ago", validated: "2 weeks ago", staging: "1 week ago" },
      approvedBy: "",
      approvedOn: "",
      rejection: null,
      toolIds: ["getAsset", "getAssetDependencies"],
      grants: {
        getAsset: fullGrant(),
        getAssetDependencies: fullGrant()
      },
      plans: { itam: ["pro", "enterprise"] }
    },
    {
      id: "cmdb-assistant",
      name: "CMDB assistant",
      endpoint: "mcp.freshworks.com/v1/cmdb-assistant",
      description: "Internal assistant for configuration managers. Reads assets and the relationship graph.",
      owner: "ITAM",
      audience: "internal",
      status: "production",
      updated: "2 weeks ago",
      history: { draft: "4 months ago", validated: "4 months ago", staging: "3 months ago", production: "3 months ago" },
      approvedBy: "Devika Rao",
      approvedOn: "3 months ago",
      rejection: null,
      toolIds: ["getAsset", "getAssetDependencies"],
      grants: {
        getAsset: fullGrant(),
        getAssetDependencies: fullGrant()
      },
      plans: { itam: ["growth", "pro", "enterprise"] }
    },
    {
      id: "change-copilot",
      name: "Change copilot",
      endpoint: "mcp.freshworks.com/v1/change-copilot",
      description: "Draft internal server for change managers. Lists change requests while the update tool is still being written.",
      owner: "ITOM",
      audience: "internal",
      status: "draft",
      updated: "Today",
      history: { draft: "Today" },
      approvedBy: "",
      approvedOn: "",
      rejection: null,
      toolIds: ["listChanges"],
      grants: { listChanges: fullGrant() },
      plans: { itsm: ["pro", "enterprise"] }
    }
  ];

  var reviews = [
    {
      id: "rev-find-similar",
      targetType: "tool",
      targetId: "findSimilarTickets",
      maker: "Nithin Kumar",
      reviewer: "Arjun Mehta",
      note: "Tested in staging with 40 sample tickets. Results look accurate.",
      status: "pending",
      reason: "",
      created: "Today"
    }
  ];

  var wider = [];

  function zipOps() {
    return [
      {
        localId: "zip-1",
        include: true,
        id: "findSimilarTickets",
        name: "Find similar tickets",
        method: "GET",
        path: "/api/v2/tickets/{id}/similar",
        module: "Tickets",
        owner: "Freddy AI",
        safety: "read",
        access: "internal",
        description: "Finds tickets similar to a given ticket, based on its subject and description. Returns up to 10 tickets with their IDs and subjects.",
        products: ["itsm"],
        plans: plansFor("itsm", ["pro", "enterprise"]),
        matrix: defaultMatrix(),
        inputs: [
          inp("id", "integer", "path", true, "Ticket to compare against."),
          inp("limit", "integer", "query", false, "Maximum similar tickets to return. Default 10.")
        ]
      },
      {
        localId: "zip-2",
        include: true,
        id: "updateTicket",
        name: "Update a ticket",
        method: "PUT",
        path: "/api/v2/tickets/{id}",
        module: "Tickets",
        owner: "ITSM Platform",
        safety: "write",
        access: "both",
        description: "Updates status, priority, subject, or description on an existing Freshservice ticket and returns the saved record.",
        products: ["itsm"],
        plans: allItsm(),
        matrix: defaultMatrix(),
        inputs: [
          inp("id", "integer", "path", true, "Ticket display id."),
          inp("subject", "string", "body", false, "Replacement subject."),
          inp("description", "string", "body", false, "Replacement description. HTML is accepted."),
          inp("status", "integer", "body", false, "2 Open, 3 Pending, 4 Resolved, 5 Closed."),
          inp("priority", "integer", "body", false, "1 Low, 2 Medium, 3 High, 4 Urgent.")
        ]
      },
      {
        localId: "zip-3",
        include: true,
        id: "listTicketConversations",
        name: "List ticket conversations",
        method: "GET",
        path: "/api/v2/tickets/{id}/conversations",
        module: "Tickets",
        owner: "ITSM Platform",
        safety: "read",
        access: "internal",
        description: "Lists conversations",
        products: ["itsm"],
        plans: allItsm(),
        matrix: defaultMatrix(),
        inputs: [
          inp("id", "integer", "path", true, "Ticket display id."),
          inp("page", "integer", "query", true, ""),
          inp("per_page", "integer", "query", false, "Page size. Default 30.")
        ]
      }
    ];
  }

  function apiOps() {
    function row(localId, id, name, method, path, module, safety, description, inputs, include) {
      var product = module === "Assets" ? "itam" : "itsm";
      var plans = {};
      plans[product] = PRODUCTS[product].plans.slice();
      return {
        localId: localId,
        include: include,
        id: id,
        name: name,
        method: method,
        path: path,
        module: module,
        owner: module === "Assets" ? "ITAM" : module === "Changes" || module === "Releases" ? "ITOM" : "ITSM Platform",
        safety: safety,
        access: safety === "read" ? "both" : "internal",
        description: description,
        products: [product],
        plans: plans,
        matrix: defaultMatrix(),
        inputs: inputs
      };
    }
    return [
      row("api-1", "listProblems", "List problems", "GET", "/api/v2/problems", "Problems", "read", "Lists problem records, including known errors, with filters for status and the agent who owns the problem.", [inp("updated_since", "string", "query", false, "ISO 8601 timestamp.")], true),
      row("api-2", "getProblem", "Get problem", "GET", "/api/v2/problems/{id}", "Problems", "read", "Returns one problem, including subject, impact, priority, and the known-error flag.", [inp("id", "integer", "path", true, "Problem display id.")], true),
      row("api-3", "createProblem", "Create problem", "POST", "/api/v2/problems", "Problems", "write", "Opens a problem record from a subject, description, priority, and impact so agents can track a root cause.", [inp("subject", "string", "body", true, "Problem summary."), inp("description", "string", "body", true, "What is failing and who is affected."), inp("priority", "integer", "body", false, "1 Low, 2 Medium, 3 High, 4 Urgent.")], true),
      row("api-4", "listReleases", "List releases", "GET", "/api/v2/releases", "Releases", "read", "Lists releases and their planned start, so a change assistant can see what is shipping.", [inp("updated_since", "string", "query", false, "ISO 8601 timestamp.")], true),
      row("api-5", "getRelease", "Get release", "GET", "/api/v2/releases/{id}", "Releases", "read", "Returns one release, including status, release type, and the planned window.", [inp("id", "integer", "path", true, "Release display id.")], false),
      row("api-6", "placeServiceRequest", "Place service request", "POST", "/api/v2/service_catalog/items/{display_id}/place_request", "Service catalog", "write", "Places a service request for a catalog item and returns the new requested item.", [inp("display_id", "integer", "path", true, "Catalog item display id."), inp("email", "string", "body", true, "Requester email."), inp("quantity", "integer", "body", false, "How many to request. Default 1.")], false),
      row("api-7", "listTimeEntries", "List time entries", "GET", "/api/v2/tickets/{id}/time_entries", "Tickets", "read", "Lists time entries logged against a ticket, including agent, hours, and billable flag.", [inp("id", "integer", "path", true, "Ticket display id.")], false),
      row("api-8", "createTimeEntry", "Create time entry", "POST", "/api/v2/tickets/{id}/time_entries", "Tickets", "write", "Logs time an agent spent on a ticket. Hours are a decimal, and the note is optional.", [inp("id", "integer", "path", true, "Ticket display id."), inp("time_spent", "string", "body", true, "Hours as HH:MM, for example 01:30."), inp("note", "string", "body", false, "What the time was spent on.")], false),
      row("api-9", "getSolutionArticle", "Get solution article", "GET", "/api/v2/solutions/articles/{id}", "Solutions", "read", "Returns one published solution article, including title, folder, and the HTML body.", [inp("id", "integer", "path", true, "Article id.")], false),
      row("api-10", "listAgents", "List agents", "GET", "/api/v2/agents", "Requesters", "read", "Lists agents in the account, including their email, groups, and whether they are occasional.", [inp("email", "string", "query", false, "Find the agent with this email.")], false),
      row("api-11", "getAgent", "Get agent", "GET", "/api/v2/agents/{id}", "Requesters", "read", "Returns one agent, including roles, groups, and the departments they belong to.", [inp("id", "integer", "path", true, "Agent id.")], false),
      row("api-12", "listAssetTypes", "List asset types", "GET", "/api/v2/asset_types", "Assets", "read", "Lists asset types and their parent, so a client can file a CI under the right type.", [], false)
    ];
  }

  window.STUDIO = {
    PRODUCTS: PRODUCTS,
    PLAN_LABEL: PLAN_LABEL,
    ROLES: ROLES,
    ROLE_LABEL: ROLE_LABEL,
    PERMS: PERMS,
    PERM_LABEL: PERM_LABEL,
    OWNERS: OWNERS,
    REVIEWERS: REVIEWERS,
    PERSONAS: PERSONAS,
    MODULES: MODULES,
    defaultMatrix: defaultMatrix,
    clone: clone,
    seed: function () {
      return {
        tools: clone(tools),
        servers: clone(servers),
        reviews: clone(reviews),
        wider: clone(wider),
        persona: "nithin"
      };
    },
    zipOps: zipOps,
    apiOps: apiOps
  };
})();
