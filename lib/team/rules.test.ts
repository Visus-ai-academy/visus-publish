import { describe, expect, it } from "vitest";
import { canChangeMember, memberChangeError, memberRoleSchema, type TeamMember } from "./rules";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

const team: TeamMember[] = [
  { user_id: A, email: "a@x.com", role: "admin" },
  { user_id: B, email: "b@x.com", role: "editor" },
];

describe("memberChangeError", () => {
  it("bloqueia remover ou rebaixar o único admin", () => {
    expect(memberChangeError(team, A, null)).toMatch(/único administrador/);
    expect(memberChangeError(team, A, "editor")).toMatch(/único administrador/);
    expect(canChangeMember(team, A)).toBe(false);
  });

  it("deixa manter o papel do único admin", () => {
    expect(memberChangeError(team, A, "admin")).toBeNull();
  });

  it("libera quando há outro admin", () => {
    const two: TeamMember[] = [...team, { user_id: C, email: "c@x.com", role: "admin" }];
    expect(memberChangeError(two, A, null)).toBeNull();
    expect(memberChangeError(two, A, "viewer")).toBeNull();
    expect(canChangeMember(two, A)).toBe(true);
  });

  it("muda e remove quem não é admin", () => {
    expect(memberChangeError(team, B, "approver")).toBeNull();
    expect(memberChangeError(team, B, null)).toBeNull();
  });

  it("recusa pessoa que não está na equipe", () => {
    expect(memberChangeError(team, C, null)).toMatch(/não faz mais parte/);
  });
});

describe("memberRoleSchema", () => {
  it("só aceita papéis conhecidos", () => {
    expect(memberRoleSchema.safeParse({ userId: B, role: "approver" }).success).toBe(true);
    expect(memberRoleSchema.safeParse({ userId: B, role: "dono" }).success).toBe(false);
    expect(memberRoleSchema.safeParse({ userId: "x", role: "editor" }).success).toBe(false);
  });
});
