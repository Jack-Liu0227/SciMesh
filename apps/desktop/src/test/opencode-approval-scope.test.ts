// @vitest-environment node
import { describe, expect, it } from "vitest";
import { OpenCodeClient } from "@ai4s/sdk";

describe("native approval workspace attribution", () => {
  it("locates a project's session before listing and replying to its approval", async () => {
    const calls: { path: string; directory: string | null; body: unknown }[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      calls.push({ path: url.pathname, directory: url.searchParams.get("location[directory]"), body: init?.body ? JSON.parse(String(init.body)) : null });
      let data: unknown;
      if (url.pathname === "/api/session/project-session") data = { id: "project-session", location: { directory: "/registered/project" } };
      else if (url.pathname === "/api/permission/request") data = [{ id: "project-request", sessionID: "project-session", action: "bash", resources: ["python analyze.py"] }, { id: "unrelated-request", sessionID: "another-session", action: "bash", resources: ["rm result"] }];
      else if (url.pathname === "/api/session/project-session/permission/project-request/reply") data = true;
      else return new Response("not found", { status: 404 });
      return new Response(JSON.stringify({ data }), { status: 200 });
    };
    const client = new OpenCodeClient({ directory: "/active/default", fetchImpl });
    expect(await client.listPermissions("project-session")).toEqual([{ type: "permission.asked", sessionId: "project-session", requestId: "project-request", action: "bash", resources: ["python analyze.py"] }]);
    await client.replyPermission("project-request", "once");
    expect(calls).toEqual([
      { path: "/api/session/project-session", directory: null, body: null },
      { path: "/api/permission/request", directory: "/registered/project", body: null },
      { path: "/api/session/project-session/permission/project-request/reply", directory: null, body: { decision: "once" } },
    ]);
  });

  it("refuses a session without a verified directory instead of using the current workspace", async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => { calls.push(new URL(String(input)).pathname); return new Response(JSON.stringify({ data: { id: "project-session" } }), { status: 200 }); };
    const client = new OpenCodeClient({ directory: "/active/default", fetchImpl });
    await expect(client.listPermissions("project-session")).rejects.toThrow("no verified workspace");
    expect(calls).toEqual(["/api/session/project-session"]);
  });
});
