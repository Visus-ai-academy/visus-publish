"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { ErrorNote } from "@/components/ui/states";
import { Notice } from "@/components/ui/status";
import { FORMATS, FORMAT_LABELS } from "@/lib/posts/upload";
import type { WeekOption } from "@/lib/plan/cadence";
import { parseThemeList } from "@/lib/ai/prompts/plan";
import { addPlanItem, cancelGeneration, queueGeneration, suggestPlan } from "./actions";
import { DeletePostButton } from "../delete-post-button";

export function AddItemForm({ slug, accountId, defaultDate, placeholder }: { slug: string; accountId: string; defaultDate: string; placeholder: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState("");
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const r = await addPlanItem(slug, { accountId, date: fd.get("date"), time: fd.get("time"), format: fd.get("format"), theme });
          setError(r.ok ? null : r.error);
          if (r.ok) setTheme("");
        });
      }}
    >
      <h2 className="text-[15px] font-semibold">Adicionar ao planejamento</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Dia" htmlFor="p-date">
          <Input id="p-date" name="date" type="date" required defaultValue={defaultDate} />
        </Field>
        <Field label="Horário" htmlFor="p-time">
          <Input id="p-time" name="time" type="time" required defaultValue="18:00" />
        </Field>
        <Field label="Formato" htmlFor="p-format">
          <Select id="p-format" name="format" defaultValue="image">
            {FORMATS.map((f) => (
              <option key={f} value={f}>
                {FORMAT_LABELS[f]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Tema" htmlFor="p-theme">
        <Input id="p-theme" required maxLength={120} value={theme} onChange={(e) => setTheme(e.target.value)} placeholder={placeholder} />
      </Field>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? "Adicionando…" : "Adicionar tema"}
      </Button>
    </form>
  );
}

export function SuggestForm({
  slug,
  accountId,
  month,
  monthName,
  weeks,
  cadence,
  placeholders,
}: {
  slug: string;
  accountId: string;
  month: string;
  monthName: string;
  weeks: WeekOption[];
  cadence: { summary: string; saved: boolean; free: number; href: string };
  placeholders: { list: string; hint: string };
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [week, setWeek] = useState("");
  const [themes, setThemes] = useState("");
  const [fill, setFill] = useState(true);
  // A semana escolhida some da lista depois de preenchida: volta para o mês inteiro
  const chosen = weeks.find((w) => w.start === week);
  const free = chosen ? chosen.free : cadence.free;
  const ownCount = parseThemeList(themes).length;
  const period = chosen ? `a semana de ${chosen.label}` : monthName;
  const label = pending
    ? ownCount && !fill
      ? "Adicionando…"
      : "Pensando nos temas…"
    : ownCount
      ? fill && ownCount < free
        ? `Adicionar meus temas e completar ${period}`
        : `Adicionar meus temas em ${period}`
      : `Sugerir temas para ${period}`;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        setError(null);
        setDone(null);
        start(async () => {
          const r = await suggestPlan(slug, { accountId, month, week: chosen?.start, hint: String(fd.get("hint") ?? "") || undefined, themes: themes || undefined, fill });
          if (!r.ok) return setError(r.error);
          setWeek("");
          setThemes("");
          const parts = [
            r.own ? `${r.own} ${r.own === 1 ? "tema seu adicionado" : "temas seus adicionados"}` : "",
            r.added - r.own ? `${r.added - r.own} ${r.added - r.own === 1 ? "tema da IA" : "temas da IA"}` : "",
          ].filter(Boolean);
          setDone(
            [
              `${parts.join(" e ")} nas vagas da cadência.`,
              r.left ? `${r.left} ${r.left === 1 ? "tema não coube" : "temas não couberam"}: não havia vaga livre.` : "",
              r.aiError ? `A IA não completou as outras vagas: ${r.aiError}` : "",
              "Revise e gere as legendas e artes.",
            ]
              .filter(Boolean)
              .join(" "),
          );
        });
      }}
    >
      <h2 className="text-[15px] font-semibold">Temas do mês</h2>
      <div className="flex flex-col gap-1 rounded-md border border-brand/30 bg-brand-soft/60 px-3 py-2.5 text-[14px]">
        <p>
          <span className="font-semibold text-brand-dark">Cadência:</span> {cadence.summary}
          {cadence.saved ? "" : " (padrão)"}
        </p>
        <p className="text-[13px] text-text-2 tabular-nums">
          {cadence.free === 0 ? `Nenhuma vaga livre em ${monthName}.` : `${cadence.free} ${cadence.free === 1 ? "vaga livre" : "vagas livres"} em ${monthName}.`}
        </p>
        <Link href={cadence.href} className="inline-flex min-h-10 items-center self-start font-semibold text-brand-dark underline">
          Editar cadência
        </Link>
      </div>
      {weeks.length > 1 ? (
        <Field label="Período" htmlFor="s-week">
          <Select id="s-week" value={chosen ? week : ""} onChange={(e) => setWeek(e.target.value)} className="w-full tabular-nums">
            <option value="">
              {monthName[0].toUpperCase() + monthName.slice(1)} inteiro ({cadence.free} {cadence.free === 1 ? "vaga" : "vagas"})
            </option>
            {weeks.map((w) => (
              <option key={w.start} value={w.start}>
                Semana de {w.label} ({w.free} {w.free === 1 ? "vaga" : "vagas"})
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="s-themes" className="text-[13px] font-medium text-text-2">
          Seus temas (opcional)
        </label>
        <textarea
          id="s-themes"
          value={themes}
          onChange={(e) => setThemes(e.target.value)}
          maxLength={12000}
          rows={4}
          placeholder={placeholders.list}
          className="rounded-md border border-border-strong px-3 py-2 text-[14px] placeholder:text-muted-fg"
        />
        <p className="text-[13px] text-muted-fg tabular-nums">
          {ownCount
            ? `${ownCount} ${ownCount === 1 ? "tema" : "temas"}. ${ownCount > free ? `Só cabem ${free}; os outros ficam de fora.` : "Entram nas primeiras vagas livres, do jeito que você escreveu."}`
            : "Entram nas primeiras vagas livres, do jeito que você escreveu."}
        </p>
        {ownCount && ownCount < free ? (
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-[14px]">
            <input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} className="size-4" />
            Completar as outras {free - ownCount} {free - ownCount === 1 ? "vaga" : "vagas"} com temas da IA
          </label>
        ) : null}
      </div>
      {!ownCount || (fill && ownCount < free) ? (
        <Field label="Assunto para a IA (opcional)" htmlFor="s-hint">
          <Input id="s-hint" name="hint" maxLength={300} placeholder={placeholders.hint} className="w-full" />
        </Field>
      ) : null}
      <p className="text-[13px] text-muted-fg">
        A IA dá um tema para cada vaga livre, no dia, horário e formato da cadência, e segue o assunto que você escrever. Reels sai com legenda; o vídeo é enviado pela equipe no item.
      </p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {done ? <Notice tone="success">{done}</Notice> : null}
      <Button type="submit" variant="secondary" disabled={pending || free === 0} className="self-start">
        {label}
      </Button>
    </form>
  );
}

/** Põe na fila os posts sem conteúdo. O servidor gera em segundo plano; a tela só acompanha. */
export function GenerateAll({ slug, ids }: { slug: string; ids: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-2">
      <Button
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await queueGeneration(slug, ids);
            setError(r.ok ? null : r.error);
            router.refresh();
          })
        }
      >
        {pending ? "Colocando na fila…" : "Gerar legendas e criativos"}
      </Button>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  );
}

export type QueueSummary = { batchId: string; total: number; done: number; failed: number; active: number; canceled: number; errors: string[] };

/** Progresso da fila. Enquanto houver posts na fila, atualiza a tela a cada poucos segundos. */
export function GenerationProgress({ slug, summary, canEdit }: { slug: string; summary: QueueSummary; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { active, total, done, failed, canceled, errors, batchId } = summary;

  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), 6000);
    return () => clearInterval(t);
  }, [active, router]);

  const finished = done + failed;
  return (
    <div className="flex flex-col gap-1 border-b border-border px-4 py-3" role="status" aria-live="polite">
      {active ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[14px] font-semibold tabular-nums">
              Gerando em segundo plano: {finished} de {total - canceled} prontos
            </p>
            <p className="text-[13px] text-text-2">Pode sair desta tela ou fechar o navegador. A geração continua e esta lista se atualiza sozinha.</p>
          </div>
          {canEdit ? (
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await cancelGeneration(slug, batchId);
                  setError(r.ok ? null : r.error);
                  router.refresh();
                })
              }
            >
              {pending ? "Parando…" : "Parar a fila"}
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="text-[14px] tabular-nums">
          Geração concluída: {done} de {total - canceled} prontos{failed ? `, ${failed} com erro` : ""}
          {canceled ? `, ${canceled} tirados da fila` : ""}.
        </p>
      )}
      {errors.length ? <ErrorNote>{errors.join(" ")}</ErrorNote> : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  );
}

export function RowActions({
  slug,
  postId,
  canGenerate,
  regenerate,
  canDelete,
  warn,
  queued,
}: {
  slug: string;
  postId: string;
  canGenerate: boolean;
  regenerate: boolean;
  canDelete: boolean;
  warn?: string;
  /** Na fila ou gerando em segundo plano. */
  queued?: "queued" | "running";
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const btn = "h-10 rounded-md px-2.5 text-[13px] font-semibold transition-[background-color,transform] duration-150 hover:bg-muted active:scale-[.98] disabled:opacity-60";
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-nowrap items-center justify-end gap-1 whitespace-nowrap">
        {queued ? (
          <span className="px-2.5 text-[13px] text-text-2">{queued === "running" ? "Gerando…" : "Na fila"}</span>
        ) : canGenerate ? (
          <button
            className={btn}
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await queueGeneration(slug, [postId]);
                setError(r.ok ? null : r.error);
                router.refresh();
              })
            }
          >
            {pending ? "Na fila…" : regenerate ? "Gerar de novo" : "Gerar"}
          </button>
        ) : null}
        <Link href={`/${slug}/planejamento/${postId}`} className={`${btn} inline-flex items-center`}>
          Abrir
        </Link>
        {canDelete ? <DeletePostButton slug={slug} postId={postId} warn={warn} onError={setError} /> : null}
      </div>
      {error ? (
        <span role="alert" className="max-w-72 text-right text-[13px] text-danger">
          {error}
        </span>
      ) : null}
    </div>
  );
}
