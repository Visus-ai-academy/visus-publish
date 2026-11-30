"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { InviteLinkNote } from "@/components/invite-link-note";
import { Field, Input, Select } from "@/components/ui/input";
import { ErrorNote } from "@/components/ui/states";
import { createTenant } from "./actions";

export function CreateTenantForm() {
  const [state, action, pending] = useActionState(createTenant, undefined);
  return (
    <form action={action} className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <div className="grid grid-cols-[1fr_180px_1fr_auto] items-end gap-3">
        <Field label="Nome do cliente" htmlFor="tenant-name">
          <Input id="tenant-name" name="name" required placeholder="Clínica Exemplo" />
        </Field>
        <Field label="Plano" htmlFor="tenant-plan">
          <Select id="tenant-plan" name="plan" defaultValue="Profissional">
            <option>Essencial</option>
            <option>Profissional</option>
            <option>Agência</option>
          </Select>
        </Field>
        <Field label="E-mail do administrador" htmlFor="tenant-admin">
          <Input id="tenant-admin" name="adminEmail" type="email" required placeholder="nome@clinica.com.br" />
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? "Criando…" : "Criar cliente"}
        </Button>
      </div>
      {state?.error ? <ErrorNote>{state.error}</ErrorNote> : null}
      {state?.link ? (
        <InviteLinkNote
          prefix={`${state.name} criado.`}
          link={state.link}
          email={state.email}
          emailSent={state.emailSent}
          emailError={state.emailError}
        />
      ) : null}
    </form>
  );
}
