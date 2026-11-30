"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { InviteLinkNote } from "@/components/invite-link-note";
import { Select } from "@/components/ui/input";
import { ROLES, ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { cancelInvitation, changeMemberRole, removeMember, resendInvitation, type ResendResult } from "./actions";

const btn =
  "h-10 rounded-md px-2.5 text-[13px] font-semibold transition-[background-color,transform] duration-150 active:scale-[.98] disabled:opacity-60 motion-reduce:transition-none";
const quiet = `${btn} text-text-2 hover:bg-muted`;
const danger = `${btn} bg-danger-bg text-danger hover:brightness-95`;

function Alert({ children }: { children: React.ReactNode }) {
  return (
    <span role="alert" className="text-[13px] text-danger">
      {children}
    </span>
  );
}

/** Confirmação na própria linha, sem janela do navegador. */
function Confirm({ question, yes, pendingLabel, pending, onYes, onNo }: { question: string; yes: string; pendingLabel: string; pending: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <span role="group" aria-label={question} className="inline-flex items-center gap-1 whitespace-nowrap">
      <span className="px-1 text-[13px] text-text-2">{question}</span>
      <button type="button" disabled={pending} className={danger} onClick={onYes}>
        {pending ? pendingLabel : yes}
      </button>
      <button type="button" disabled={pending} className={quiet} onClick={onNo}>
        Não
      </button>
    </span>
  );
}

/** Papel editável de quem já está na equipe. `locked` = único admin, que não pode mudar. */
export function MemberRoleSelect({ slug, userId, email, role, locked }: { slug: string; userId: string; email: string; role: Role; locked: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (locked) {
    return (
      <span title="É o único administrador. Promova outra pessoa antes de mudar este papel.">{ROLE_LABELS[role].name}</span>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <Select
        aria-label={`Papel de ${email}`}
        defaultValue={role}
        disabled={pending}
        className="w-[170px]"
        onChange={(e) => {
          const next = e.currentTarget.value;
          const select = e.currentTarget;
          start(async () => {
            const r = await changeMemberRole(slug, userId, next);
            if (!r.ok) {
              select.value = role;
              setError(r.error);
              return;
            }
            setError(null);
            router.refresh();
          });
        }}
      >
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABELS[r].name}
          </option>
        ))}
      </Select>
      {pending ? <span className="text-[13px] text-text-2">Salvando…</span> : null}
      {error ? <Alert>{error}</Alert> : null}
    </div>
  );
}

export function RemoveMemberButton({ slug, userId, isSelf }: { slug: string; userId: string; isSelf: boolean }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!asking) {
    return (
      <span className="inline-flex flex-col items-end gap-1">
        <button type="button" className={quiet} onClick={() => setAsking(true)}>
          {isSelf ? "Sair da equipe" : "Remover"}
        </button>
        {error ? <Alert>{error}</Alert> : null}
      </span>
    );
  }
  return (
    <Confirm
      question={isSelf ? "Você perde o acesso. Sair?" : "Remover da equipe?"}
      yes={isSelf ? "Sim, sair" : "Sim, remover"}
      pendingLabel="Removendo…"
      pending={pending}
      onNo={() => setAsking(false)}
      onYes={() =>
        start(async () => {
          const r = await removeMember(slug, userId);
          setAsking(false);
          if (!r.ok) return setError(r.error);
          if (r.self) router.push("/");
          else router.refresh();
        })
      }
    />
  );
}

export function InviteActions({ slug, invitationId }: { slug: string; invitationId: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<Extract<ResendResult, { ok: true }> | null>(null);

  return (
    <div className="flex flex-col items-end gap-2">
      {asking ? (
        <Confirm
          question="Cancelar o convite?"
          yes="Sim, cancelar"
          pendingLabel="Cancelando…"
          pending={pending}
          onNo={() => setAsking(false)}
          onYes={() =>
            start(async () => {
              const r = await cancelInvitation(slug, invitationId);
              setAsking(false);
              if (!r.ok) return setError(r.error);
              router.refresh();
            })
          }
        />
      ) : (
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <button
            type="button"
            disabled={pending}
            className={quiet}
            onClick={() =>
              start(async () => {
                const r = await resendInvitation(slug, invitationId);
                if (!r.ok) {
                  setSent(null);
                  return setError(r.error);
                }
                setError(null);
                setSent(r);
                router.refresh();
              })
            }
          >
            {pending ? "Reenviando…" : "Reenviar"}
          </button>
          <button type="button" disabled={pending} className={quiet} onClick={() => setAsking(true)}>
            Cancelar convite
          </button>
        </span>
      )}
      {error ? <Alert>{error}</Alert> : null}
      {sent ? (
        <div className="w-[360px] text-left">
          <InviteLinkNote link={sent.link} email={sent.email} emailSent={sent.emailSent} emailError={sent.emailError} prefix="Link novo gerado; o anterior deixou de valer." />
        </div>
      ) : null}
    </div>
  );
}
