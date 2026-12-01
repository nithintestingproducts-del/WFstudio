/* Example data for the MCP Self-serve Studio prototype. Copy follows Figma PCVHKtjMmCmUmjF47wMhfi. */
(function () {
  var PRODUCTS = [
    { id: "itsm", name: "Freshservice ITSM" },
    { id: "itam", name: "Freshservice ITAM" },
    { id: "itom", name: "Freshservice ITOM" },
    { id: "fd", name: "Freshdesk" },
    { id: "fdo", name: "Freshdesk Omni" }
  ];
  var PLANS = [{ id: "growth", name: "Growth" }, { id: "pro", name: "Pro" }, { id: "enterprise", name: "Enterprise" }];
  var MODULES = ["Tickets", "Assets", "Changes", "Requesters", "Knowledge", "Problems", "Releases"];
  var OWNERS = ["ITSM Platform", "Freddy AI", "ITAM", "ITOM"];
  var ROLES = [
    { id: "admin", name: "Admin", sub: "Full access to the account" },
    { id: "agent", name: "Agent", sub: "Works on tickets" },
    { id: "requester", name: "Requester", sub: "Raises requests" }
  ];
  var REVIEWERS = [
    { name: "Arjun Mehta", team: "MCP platform team" },
    { name: "Priya Shah", team: "ITSM security" }
  ];
  var PERSONAS = [
    { name: "Nithin Kumar", role: "Tool and server builder" },
    { name: "Arjun Mehta", role: "Reviewer, MCP platform team" }
  ];

  function inp(name, type, where, required, description) {
    return { name: name, type: type, in: where, required: required, description: description };
  }

  function tools() {
    return [
      { id: "createTicket", name: "Create ticket", method: "POST", path: "/api/v2/tickets", module: "Tickets", access: "both", owner: "ITSM Platform", status: "production", safety: "write", version: "v1.3", updated: "2 days ago", products: ["itsm", "fd"], plans: ["growth", "pro", "enterprise"],
        description: "Creates a new Freshservice ticket from a subject, description, requester email and priority. Use it when the user asks to raise, log or report an issue.",
        history: { draft: "6 months ago", validated: "6 months ago", staging: "5 months ago", production: "5 months ago" },
        inputs: [inp("subject", "String", "body", true, "Short summary of the issue."), inp("description", "String", "body", true, "Full details of the issue, in the requester's words."), inp("email", "String", "body", true, "Email address of the requester."), inp("priority", "Number", "body", false, "1 low, 2 medium, 3 high, 4 urgent. Defaults to 1.")] },
      { id: "getTicketActivities", name: "Get ticket activities", method: "GET", path: "/api/v2/tickets/{id}/activities", module: "Tickets", access: "internal", owner: "ITSM Platform", status: "staging", safety: "read", version: "v1.1", updated: "5 days ago", products: [], plans: [],
        description: "Returns the activity stream for a ticket: status changes, replies, private notes and field updates, newest first.",
        history: { draft: "2 weeks ago", validated: "1 week ago", staging: "5 days ago" },
        inputs: [inp("id", "Number", "path", true, "ID of the ticket whose activities you want.")] },
      { id: "getAssetDependencies", name: "Get asset dependencies", method: "GET", path: "/api/v2/assets/{id}/relationships", module: "Assets", access: "both", owner: "ITAM", status: "production", safety: "read", version: "v2.0", updated: "1 week ago", products: ["itam"], plans: ["pro", "enterprise"],
        description: "Lists the assets and services that depend on an asset, so the AI can explain the impact of a change or outage.",
        history: { draft: "3 months ago", validated: "3 months ago", staging: "2 months ago", production: "2 months ago" },
        inputs: [inp("id", "Number", "path", true, "Display ID of the asset.")] },
      { id: "updateChangeRequest", name: "Update change request", method: "PUT", path: "/api/v2/changes/{id}", module: "Changes", access: "internal", owner: "ITOM", status: "draft", safety: "write", version: "v1.0", updated: "Today", products: [], plans: [],
        description: "",
        history: { draft: "Today" },
        inputs: [inp("id", "Number", "path", true, "ID of the change request."), inp("status", "Number", "body", false, "")] },
      { id: "getRequesterV1", name: "Get requester (v1)", method: "GET", path: "/api/v1/requesters/{id}", module: "Requesters", access: "internal", owner: "ITSM Platform", status: "deprecated", safety: "read", version: "v1.0", updated: "3 months ago", products: [], plans: [],
        description: "Returns a requester's profile from the v1 API. Replaced by Get requester, which uses the v2 API.",
        history: { draft: "1 year ago", validated: "1 year ago", staging: "1 year ago", production: "1 year ago" },
        inputs: [inp("id", "Number", "path", true, "ID of the requester.")] },
      { id: "listTickets", name: "List tickets", method: "GET", path: "/api/v2/tickets", module: "Tickets", access: "both", owner: "ITSM Platform", status: "production", safety: "read", version: "v1.2", updated: "3 weeks ago", products: ["itsm", "fd"], plans: ["growth", "pro", "enterprise"],
        description: "Lists tickets the signed-in user can see, newest first. Filter by status, priority or requester email.",
        history: { draft: "4 months ago", validated: "4 months ago", staging: "4 months ago", production: "4 months ago" },
        inputs: [inp("status", "Number", "query", false, "2 open, 3 pending, 4 resolved, 5 closed."), inp("email", "String", "query", false, "Only tickets raised by this requester.")] },
      { id: "searchArticles", name: "Search solution articles", method: "GET", path: "/api/v2/solutions/articles/search", module: "Knowledge", access: "external", owner: "ITSM Platform", status: "production", safety: "read", version: "v1.0", updated: "1 month ago", products: ["itsm"], plans: ["pro", "enterprise"],
        description: "Searches published solution articles by keyword and returns the title, summary and link of the best matches.",
        history: { draft: "2 months ago", validated: "2 months ago", staging: "2 months ago", production: "1 month ago" },
        inputs: [inp("term", "String", "query", true, "Words to search for.")] },
      { id: "deleteTicket", name: "Delete ticket", method: "DELETE", path: "/api/v2/tickets/{id}", module: "Tickets", access: "both", owner: "ITSM Platform", status: "production", safety: "delete", version: "v1.0", updated: "2 months ago", products: ["itsm"], plans: ["enterprise"], roleCeiling: { read: ["admin"], write: ["admin"], delete: ["admin"] },
        description: "Deletes a ticket permanently. Use only when an admin asks to remove spam or a duplicate.",
        history: { draft: "3 months ago", validated: "3 months ago", staging: "3 months ago", production: "2 months ago" },
        inputs: [inp("id", "Number", "path", true, "ID of the ticket to delete.")] }
    ];
  }

  function servers() {
    return [
      { id: "fs-itsm", name: "Freshservice ITSM for customers", audience: "public", owner: "ITSM Platform", status: "published", usage: "1,240 calls", updated: "3 days ago", toolIds: ["createTicket", "listTickets", "searchArticles", "deleteTicket"], roles: ["admin", "agent", "requester"], approvedBy: "Arjun Mehta", description: "Ticket tools for customers' own AI clients." },
      { id: "copilot-insights", name: "Freddy Copilot Insights", audience: "internal", owner: "Freddy AI", status: "published", usage: "6,410 calls", updated: "1 week ago", toolIds: ["getTicketActivities", "listTickets"], roles: ["admin", "agent"], description: "Context tools for Freddy Copilot." },
      { id: "requester-self-service", name: "Requester self-service", audience: "public", owner: "ITSM Platform", status: "published", usage: "310 calls", updated: "2 weeks ago", toolIds: ["createTicket", "listTickets", "searchArticles"], roles: ["requester"], approvedBy: "Priya Shah", description: "Lets requesters raise and track their own tickets." },
      { id: "asset-impact", name: "Asset impact analyst", audience: "public", owner: "ITAM", status: "waiting", usage: "Not live", updated: "Yesterday", toolIds: ["getAssetDependencies"], roles: ["admin", "agent"], reviewer: "Arjun Mehta", maker: "Nithin Kumar", description: "Explains the impact of asset changes." },
      { id: "change-advisor", name: "Change advisor", audience: "internal", owner: "ITOM", status: "published", usage: "95 calls", updated: "1 month ago", toolIds: ["getAssetDependencies"], roles: ["admin", "agent"], description: "Helps change managers assess risk." },
      { id: "ticket-resolver", name: "Ticket resolver", audience: "public", owner: "ITSM Platform", status: "draft", usage: "Not live", updated: "Today", toolIds: ["createTicket", "listTickets", "searchArticles"], roles: ["admin", "agent", "requester"], products: ["itsm"], plans: ["pro", "enterprise"], description: "Helps customers' AI agents resolve tickets: create tickets, find similar past tickets and search solution articles." }
    ];
  }

  /* Sample spec: freshservice-tickets-v2.json (24 operations). */
  var SAMPLE_SPEC = {
    file: { name: "freshservice-tickets-v2.json", size: "184 KB" },
    ops: [
      ["POST", "/api/v2/tickets", "Create a ticket"],
      ["GET", "/api/v2/tickets/{id}/similar", "Find similar tickets"],
      ["PUT", "/api/v2/tickets/{id}", "Update a ticket"],
      ["GET", "/api/v2/tickets/{id}/conversations", "List ticket conversations"],
      ["DELETE", "/api/v2/tickets/{id}", "Delete a ticket"],
      ["GET", "/api/v2/tickets", "List all tickets"],
      ["GET", "/api/v2/tickets/{id}", "View a ticket"],
      ["PUT", "/api/v2/tickets/{id}/restore", "Restore a ticket"],
      ["POST", "/api/v2/tickets/{id}/reply", "Reply to a ticket"],
      ["POST", "/api/v2/tickets/{id}/notes", "Add a note"],
      ["GET", "/api/v2/tickets/{id}/time_entries", "List time entries"],
      ["POST", "/api/v2/tickets/{id}/time_entries", "Add a time entry"],
      ["GET", "/api/v2/tickets/{id}/tasks", "List ticket tasks"],
      ["POST", "/api/v2/tickets/{id}/tasks", "Create a ticket task"],
      ["GET", "/api/v2/tickets/{id}/activities", "Get ticket activities"],
      ["GET", "/api/v2/tickets/filter", "Filter tickets"],
      ["POST", "/api/v2/tickets/{id}/merge", "Merge tickets"],
      ["GET", "/api/v2/ticket_fields", "List ticket fields"],
      ["GET", "/api/v2/tickets/{id}/csat_response", "Get CSAT response"],
      ["POST", "/api/v2/tickets/{id}/watch", "Watch a ticket"],
      ["PUT", "/api/v2/tickets/{id}/unwatch", "Stop watching a ticket"],
      ["GET", "/api/v2/tickets/{id}/requested_items", "List requested items"],
      ["POST", "/api/v2/tickets/outbound_email", "Send an outbound email"],
      ["DELETE", "/api/v2/tickets/{id}/conversations/{conversation_id}", "Delete a conversation"]
    ],
    preselect: [1, 2, 3],
    details: {
      "GET /api/v2/tickets/{id}/similar": { description: "Finds tickets similar to a given ticket, based on its subject and description. Use it to suggest past resolutions. Returns up to 10 tickets with their IDs and subjects.", inputs: [inp("id", "Number", "path", true, "ID of the ticket to find similar tickets for."), inp("limit", "Number", "query", false, "How many similar tickets to return, 1 to 10. Defaults to 5.")] },
      "PUT /api/v2/tickets/{id}": { description: "Updates a ticket's status, priority, group or agent. Use it when the user asks to change, assign or close a ticket.", inputs: [inp("id", "Number", "path", true, "ID of the ticket to update."), inp("status", "Number", "body", false, "New status: 2 open, 3 pending, 4 resolved, 5 closed."), inp("priority", "Number", "body", false, "New priority: 1 low to 4 urgent."), inp("group_id", "Number", "body", false, "Group to assign the ticket to."), inp("responder_id", "Number", "body", false, "Agent to assign the ticket to.")] },
      "GET /api/v2/tickets/{id}/conversations": { description: "", inputs: [inp("id", "Number", "path", true, "ID of the ticket."), inp("page", "Number", "query", false, "Page of results to return."), inp("per_page", "Number", "query", false, "Results per page, up to 100.")] }
    }
  };

  window.STUDIO = {
    PRODUCTS: PRODUCTS, PLANS: PLANS, MODULES: MODULES, OWNERS: OWNERS, ROLES: ROLES, REVIEWERS: REVIEWERS, PERSONAS: PERSONAS,
    SAMPLE_SPEC: SAMPLE_SPEC,
    BASE: { tools: 92, production: 71, internal: 64, public: 38 },
    seed: function () { return { tools: tools(), servers: servers(), createdIds: [] }; },
    clone: function (v) { return JSON.parse(JSON.stringify(v)); }
  };
})();
