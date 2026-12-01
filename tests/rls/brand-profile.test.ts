import { beforeAll, describe, expect, it } from "vitest";
import { createUser, must, ok, service, slug } from "./helpers";

type User = Awaited<ReturnType<typeof createUser>>;
let admin: User, editor: User, viewer: User, outsider: User;
let tenant: string, account: string, otherAccount: string;

beforeAll(async () => {
  [admin, editor, viewer, outsider] = await Promise.all(["bp-admin", "bp-editor", "bp-viewer", "bp-out"].map(createUser));
  tenant = must(await service.from("tenants").insert({ slug: slug("bp"), name: "BP" }).select("id").single()).id;
  const other = must(await service.from("tenants").insert({ slug: slug("bp-o"), name: "BP O" }).select("id").single()).id;
  ok(
    await service.from("memberships").insert([
      { tenant_id: tenant, user_id: admin.id, role: "admin" },
      { tenant_id: tenant, user_id: editor.id, role: "editor" },
      { tenant_id: tenant, user_id: viewer.id, role: "viewer" },
      { tenant_id: other, user_id: outsider.id, role: "admin" },
    ]),
  );
  account = must(await service.from("ig_accounts").insert({ tenant_id: tenant, ig_user_id: slug("bp-a"), username: "padaria" }).select("id").single()).id;
  otherAccount = must(await service.from("ig_accounts").insert({ tenant_id: other, ig_user_id: slug("bp-x"), username: "outra" }).select("id").single()).id;
});

describe("perfil do negócio (brand_profiles)", () => {
  it("o editor grava ramo, produtos, clientes e estilo das artes", async () => {
    ok(
      await editor.client.from("brand_profiles").upsert({
        tenant_id: tenant,
        ig_account_id: account,
        segment: "Padaria artesanal",
        products: "Pão de fermentação natural",
        audience_pains: "Acham caro",
        visual_style: "Balcão de madeira, luz da manhã",
        updated_by: editor.id,
      }),
    );
    const row = must(await admin.client.from("brand_profiles").select("segment, products, visual_style").eq("ig_account_id", account).single());
    expect(row).toEqual({ segment: "Padaria artesanal", products: "Pão de fermentação natural", visual_style: "Balcão de madeira, luz da manhã" });
  });

  it("o visualizador lê, mas não muda", async () => {
    expect(must(await viewer.client.from("brand_profiles").select("segment").eq("ig_account_id", account)).length).toBe(1);
    await viewer.client.from("brand_profiles").update({ segment: "Outro ramo" }).eq("ig_account_id", account);
    const row = must(await service.from("brand_profiles").select("segment").eq("ig_account_id", account).single());
    expect(row.segment).toBe("Padaria artesanal");
  });

  it("outro cliente não lê nem grava o perfil, nem aponta para conta alheia", async () => {
    expect(must(await outsider.client.from("brand_profiles").select("segment").eq("ig_account_id", account))).toEqual([]);
    const { error } = await outsider.client.from("brand_profiles").upsert({ tenant_id: tenant, ig_account_id: account, segment: "invasão" });
    expect(error).not.toBeNull();
    // Conta de outro cliente com o tenant do editor: a FK composta recusa
    const cross = await editor.client.from("brand_profiles").insert({ tenant_id: tenant, ig_account_id: otherAccount, segment: "x" });
    expect(cross.error).not.toBeNull();
  });

  it("o banco limita o tamanho dos textos", async () => {
    const { error } = await service.from("brand_profiles").update({ segment: "x".repeat(301) }).eq("ig_account_id", account);
    expect(error).not.toBeNull();
  });
});
