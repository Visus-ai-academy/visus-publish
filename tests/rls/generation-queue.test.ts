import { beforeAll, describe, expect, it } from "vitest";
import { createUser, must, ok, service, slug } from "./helpers";

type User = Awaited<ReturnType<typeof createUser>>;
let editor: User, approver: User, outsider: User;
let tenant: string, other: string, account: string, otherAccount: string;

const future = () => new Date(Date.now() + 10 * 86_400_000).toISOString();
const post = async (t: string, acc: string) =>
  must(await service.from("posts").insert({ tenant_id: t, ig_account_id: acc, scheduled_at: future(), theme: "Tema", format: "image", origin: "ai" }).select("id").single()).id;

beforeAll(async () => {
  [editor, approver, outsider] = await Promise.all(["gq-editor", "gq-approver", "gq-out"].map(createUser));
  tenant = must(await service.from("tenants").insert({ slug: slug("gq"), name: "GQ" }).select("id").single()).id;
  other = must(await service.from("tenants").insert({ slug: slug("gq-o"), name: "GQ O" }).select("id").single()).id;
  must(
    await service
      .from("memberships")
      .insert([
        { tenant_id: tenant, user_id: editor.id, role: "editor" },
        { tenant_id: tenant, user_id: approver.id, role: "approver" },
        { tenant_id: other, user_id: outsider.id, role: "admin" },
      ])
      .select(),
  );
  account = must(await service.from("ig_accounts").insert({ tenant_id: tenant, ig_user_id: slug("gq"), username: "gq" }).select("id").single()).id;
  otherAccount = must(await service.from("ig_accounts").insert({ tenant_id: other, ig_user_id: slug("gq-o"), username: "gqo" }).select("id").single()).id;
});

describe("fila de geração", () => {
  it("só admin/editor do cliente põem na fila, e só posts do próprio cliente", async () => {
    const [mine, theirs] = await Promise.all([post(tenant, account), post(other, otherAccount)]);
    expect((await approver.client.rpc("enqueue_generation", { p_tenant: tenant, p_posts: [mine] })).error).not.toBeNull();
    expect((await outsider.client.rpc("enqueue_generation", { p_tenant: tenant, p_posts: [mine] })).error).not.toBeNull();
    // Post de outro cliente no meio da lista é ignorado
    const r = must(await editor.client.rpc("enqueue_generation", { p_tenant: tenant, p_posts: [mine, theirs] }));
    expect(r[0].queued).toBe(1);
    // Duas vezes o mesmo post não entra
    expect(must(await editor.client.rpc("enqueue_generation", { p_tenant: tenant, p_posts: [mine] }))[0].queued).toBe(0);
    // Gerar na hora o post que está na fila é recusado
    expect((await editor.client.rpc("begin_generation", { p_post: mine })).error?.code).toBe("55P03");

    // Cada cliente só vê a própria fila; ninguém escreve direto
    expect(must(await editor.client.from("generation_requests").select("post_id")).map((x) => x.post_id)).toEqual([mine]);
    expect(must(await outsider.client.from("generation_requests").select("id"))).toHaveLength(0);
    expect(must(await editor.client.from("generation_requests").update({ status: "done" }).eq("post_id", mine).select())).toHaveLength(0);
    expect((await editor.client.from("generation_requests").insert({ tenant_id: tenant, post_id: mine, batch_id: r[0].batch_id })).error).not.toBeNull();
    expect((await editor.client.rpc("claim_generation_requests", {})).error).not.toBeNull();
    expect((await editor.client.rpc("start_generation_request", { p_request: r[0].batch_id })).error).not.toBeNull();

    // Outro cliente não para a fila deste
    expect((await outsider.client.rpc("cancel_generation", { p_tenant: tenant, p_batch: r[0].batch_id })).error).not.toBeNull();
    expect(must(await editor.client.rpc("cancel_generation", { p_tenant: tenant, p_batch: r[0].batch_id }))).toBe(1);
  });

  it("o servidor pega, começa e o post vai para 'generating' em nome de quem pediu", async () => {
    const id = await post(tenant, account);
    must(await editor.client.rpc("enqueue_generation", { p_tenant: tenant, p_posts: [id] }));
    // Pega da fila inteira; procura o deste teste
    let req;
    for (let i = 0; i < 20 && !req; i++) {
      const got = must(await service.rpc("claim_generation_requests", { p_limit: 5, p_per_tenant: 5 }));
      req = got.find((g) => g.post_id === id);
      if (!got.length) break;
    }
    expect(req?.status).toBe("running");
    expect(must(await service.rpc("start_generation_request", { p_request: req!.id }))).toBe(true);
    const p = must(await service.from("posts").select("status").eq("id", id).single());
    expect(p.status).toBe("generating");
    const ev = must(await service.from("post_events").select("actor, to_status").eq("post_id", id).order("created_at", { ascending: false }).limit(1).single());
    expect(ev).toMatchObject({ actor: editor.id, to_status: "generating" });
    // Pedido que não está rodando não começa de novo
    ok(await service.from("generation_requests").update({ status: "done" }).eq("id", req!.id));
    expect(must(await service.rpc("start_generation_request", { p_request: req!.id }))).toBe(false);
  });

  it("Gerar de novo na aprovação: tira da aprovação, guarda o que refazer e respeita papel e cliente", async () => {
    const id = await post(tenant, account);
    ok(await service.from("posts").update({ status: "pending_approval" }).eq("id", id));
    const theirs = await post(other, otherAccount);
    ok(await service.from("posts").update({ status: "pending_approval" }).eq("id", theirs));

    // Aprovador sem papel de edição e gente de outro cliente não pedem
    expect((await approver.client.rpc("enqueue_regeneration", { p_post: id })).error?.code).toBe("42501");
    expect((await outsider.client.rpc("enqueue_regeneration", { p_post: id })).error?.code).toBe("42501");
    expect((await editor.client.rpc("enqueue_regeneration", { p_post: theirs })).error?.code).toBe("42501");
    expect((await editor.client.rpc("enqueue_regeneration", { p_post: id, p_only: "tudo" })).error?.code).toBe("22023");

    must(await editor.client.rpc("enqueue_regeneration", { p_post: id, p_only: "image", p_hint: "  sem pessoa na foto " }));
    const p = must(await service.from("posts").select("status").eq("id", id).single());
    expect(p.status).toBe("rejected");
    const ev = must(await service.from("post_events").select("actor, from_status, to_status, note").eq("post_id", id).order("created_at", { ascending: false }).limit(1).single());
    expect(ev).toMatchObject({ actor: editor.id, from_status: "pending_approval", to_status: "rejected", note: "gerar de novo: sem pessoa na foto" });
    const req = must(await editor.client.from("generation_requests").select("status, options").eq("post_id", id).single());
    expect(req).toMatchObject({ status: "queued", options: { only: "image", hint: "sem pessoa na foto", source: "review" } });
    // Duas vezes não entra
    expect((await editor.client.rpc("enqueue_regeneration", { p_post: id })).error?.code).toBe("55P03");

    // Post de outro cliente segue intacto
    expect(must(await service.from("posts").select("status").eq("id", theirs).single()).status).toBe("pending_approval");
  });
});
