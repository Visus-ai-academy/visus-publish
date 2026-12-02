"use client";

import { useState, useTransition } from "react";
import { cancelSchedule, publishNow, regenerateFromReview, retryPublish, review } from "./post-actions";

const btn = "h-10 rounded-md px-2.5 text-[13px] font-semibold transition-[background-color,transform] duration-150 active:scale-[.98] disabled:opacity-60";

export function PostButtons({ slug, postId, actions }: { slug: string; postId: string; actions: Array<"publish" | "cancel" | "retry"> }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn();
      setError(r.ok ? null : (r.error ?? "Erro."));
    });

  return (
    <div className="flex flex-wrap items-center gap-1">
      {actions.includes("publish") ? (
        <button disabled={pending} onClick={() => run(() => publishNow(slug, postId))} className={`${btn} hover:bg-muted`}>
          Publicar agora
        </button>
      ) : null}
      {actions.includes("cancel") ? (
        <button disabled={pending} onClick={() => run(() => cancelSchedule(slug, postId))} className={`${btn} text-text-2 hover:bg-muted`}>
          Cancelar
        </button>
      ) : null}
      {actions.includes("retry") ? (
        <button disabled={pending} onClick={() => run(() => retryPublish(slug, postId))} className={`${btn} hover:bg-muted`}>
          Tentar de novo
        </button>
      ) : null}
      {error ? <span role="alert" className="text-[13px] text-danger">{error}</span> : null}
    </div>
  );
}

type Redo = "all" | "caption" | "image";

export function ReviewButtons({ slug, postId, canApprove = true, canRegenerate = false, isReels = false }: { slug: string; postId: string; canApprove?: boolean; canRegenerate?: boolean; isReels?: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"idle" | "reject" | "redo">("idle");
  const [note, setNote] = useState("");
  const [redo, setRedo] = useState<Redo>("all");
  const decide = (approve: boolean) =>
    start(async () => {
      const r = await review(slug, postId, approve, note || undefined);
      setError(r.ok ? null : r.error);
    });
  const regenerate = () =>
    start(async () => {
      const r = await regenerateFromReview(slug, postId, { only: redo === "all" ? undefined : redo, hint: note || undefined });
      setError(r.ok ? null : r.error);
    });
  const art = isReels ? "o vídeo" : "a arte";
  const options: [Redo, string][] = [
    ["all", `Legenda e ${art}`],
    ["caption", "Só a legenda"],
    ["image", `Só ${art}`],
  ];

  return (
    <div className="flex flex-col gap-2">
      {mode === "reject" ? (
        <>
          <label htmlFor={`note-${postId}`} className="text-[13px] font-medium text-text-2">
            O que precisa mudar?
          </label>
          <textarea id={`note-${postId}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className="rounded-md border border-border-strong px-3 py-2" />
          <div className="flex flex-wrap gap-2">
            <button disabled={pending} onClick={() => decide(false)} className={`${btn} bg-primary px-4 text-on-primary`}>
              Reprovar
            </button>
            {canRegenerate ? (
              <button disabled={pending} onClick={() => setMode("redo")} className={`${btn} border border-border-strong px-4 hover:bg-subtle`}>
                Gerar de novo com essa orientação
              </button>
            ) : null}
            <button disabled={pending} onClick={() => setMode("idle")} className={`${btn} text-text-2 hover:bg-muted`}>
              Voltar
            </button>
          </div>
        </>
      ) : mode === "redo" ? (
        <>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-[13px] font-medium text-text-2">O que a IA deve refazer?</legend>
            <div className="flex flex-wrap gap-1" role="radiogroup">
              {options.map(([value, label]) => (
                <label
                  key={value}
                  className={`inline-flex h-10 cursor-pointer items-center rounded-md border px-3 text-[13px] transition-colors duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand ${redo === value ? "border-brand bg-brand-soft font-semibold text-brand-dark" : "border-border-strong hover:bg-subtle"}`}
                >
                  <input type="radio" name={`redo-${postId}`} value={value} checked={redo === value} onChange={() => setRedo(value)} className="sr-only" />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <label htmlFor={`hint-${postId}`} className="text-[13px] font-medium text-text-2">
            O que mudar? (opcional)
          </label>
          <textarea
            id={`hint-${postId}`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={500}
            placeholder="Ex.: legenda mais curta, sem pessoa na foto, cores mais claras"
            className="rounded-md border border-border-strong px-3 py-2"
          />
          <p className="text-[13px] text-text-2">O post sai desta lista enquanto a IA trabalha e volta para cá quando a nova versão ficar pronta. Usa créditos de IA.</p>
          <div className="flex flex-wrap gap-2">
            <button disabled={pending} onClick={regenerate} className={`${btn} bg-primary px-4 text-on-primary hover:bg-primary-hover`}>
              {pending ? "Pedindo…" : "Gerar de novo"}
            </button>
            <button disabled={pending} onClick={() => setMode("idle")} className={`${btn} text-text-2 hover:bg-muted`}>
              Voltar
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          {canApprove ? (
            <>
              <button disabled={pending} onClick={() => decide(true)} className={`${btn} bg-primary px-4 text-on-primary hover:bg-primary-hover`}>
                Aprovar
              </button>
              <button disabled={pending} onClick={() => setMode("reject")} className={`${btn} border border-border-strong px-4 hover:bg-subtle`}>
                Reprovar
              </button>
            </>
          ) : null}
          {canRegenerate ? (
            <button disabled={pending} onClick={() => setMode("redo")} className={`${btn} border border-border-strong px-4 hover:bg-subtle`}>
              Gerar de novo
            </button>
          ) : null}
        </div>
      )}
      {error ? <span role="alert" className="text-[13px] text-danger">{error}</span> : null}
    </div>
  );
}
