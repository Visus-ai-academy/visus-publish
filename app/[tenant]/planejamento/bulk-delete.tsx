"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useMemo, useState, useTransition } from "react";
import { ErrorNote } from "@/components/ui/states";
import { Notice } from "@/components/ui/status";
import { deletePosts } from "../post-actions";

type Selection = {
  selected: Set<string>;
  toggle: (id: string, on: boolean) => void;
  setAll: (on: boolean) => void;
  /** Itens que podem ser excluídos (os já publicados ou em publicação ficam de fora). */
  ids: string[];
};

const Ctx = createContext<Selection | null>(null);
const use = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("PlanSelection ausente");
  return c;
};

/** Guarda a seleção de linhas do plano. `ids` são as linhas que aceitam exclusão. */
export function PlanSelection({ ids, children }: { ids: string[]; children: React.ReactNode }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const value = useMemo<Selection>(() => {
    // Linhas que saíram da página (excluídas, mudaram de status) deixam a seleção
    const valid = new Set(ids);
    const selected = new Set([...picked].filter((id) => valid.has(id)));
    return {
      selected,
      ids,
      toggle: (id, on) =>
        setPicked((prev) => {
          const next = new Set(prev);
          if (on) next.add(id);
          else next.delete(id);
          return next;
        }),
      setAll: (on) => setPicked(on ? new Set(ids) : new Set()),
    };
  }, [ids, picked]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const box = "size-4 cursor-pointer";

export function SelectRow({ id, label }: { id: string; label: string }) {
  const { selected, toggle } = use();
  return (
    <label className="inline-flex size-10 cursor-pointer items-center justify-center">
      <input type="checkbox" className={box} checked={selected.has(id)} onChange={(e) => toggle(id, e.target.checked)} aria-label={`Selecionar ${label}`} />
    </label>
  );
}

export function SelectAll() {
  const { selected, ids, setAll } = use();
  const all = ids.length > 0 && selected.size === ids.length;
  return (
    <label className="inline-flex size-10 cursor-pointer items-center justify-center">
      <input
        type="checkbox"
        className={box}
        disabled={!ids.length}
        checked={all}
        ref={(el) => {
          if (el) el.indeterminate = selected.size > 0 && !all;
        }}
        onChange={(e) => setAll(e.target.checked)}
        aria-label="Selecionar todos os itens que podem ser excluídos"
      />
    </label>
  );
}

const btn = "h-10 rounded-md px-3 text-[13px] font-semibold transition-[background-color,transform] duration-150 active:scale-[.98] disabled:opacity-60 motion-reduce:transition-none";

/**
 * Barra que aparece com itens selecionados: excluir com confirmação na própria barra.
 * `warnIds` são os itens já agendados ou em aprovação, que pedem aviso.
 */
export function BulkBar({ slug, warnIds }: { slug: string; warnIds: string[] }) {
  const router = useRouter();
  const { selected, setAll } = use();
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const n = selected.size;
  const warn = warnIds.filter((id) => selected.has(id)).length;

  if (!n) return msg ? <div className="border-b border-border px-4 py-2.5">{msg.ok ? <Notice tone="success">{msg.text}</Notice> : <ErrorNote>{msg.text}</ErrorNote>}</div> : null;
  return (
    <div role="region" aria-label="Itens selecionados" className="flex flex-wrap items-center gap-2 border-b border-border bg-subtle px-4 py-2">
      <span className="text-[14px] font-semibold tabular-nums">
        {n} {n === 1 ? "item selecionado" : "itens selecionados"}
      </span>
      {asking ? (
        <span role="group" aria-label="Confirmar exclusão" className="inline-flex flex-wrap items-center gap-1">
          <span className="px-1 text-[13px] text-text-2">
            {warn ? `${warn} já ${warn === 1 ? "está agendado ou em aprovação" : "estão agendados ou em aprovação"} e não ${warn === 1 ? "será publicado" : "serão publicados"}. ` : ""}
            Excluir {n === 1 ? "o item" : `os ${n} itens`}? Não dá para desfazer.
          </span>
          <button
            type="button"
            disabled={pending}
            className={`${btn} bg-danger-bg text-danger hover:brightness-95`}
            onClick={() =>
              start(async () => {
                const r = await deletePosts(slug, [...selected]);
                setAsking(false);
                if (!r.ok) return setMsg({ ok: false, text: r.error });
                setAll(false);
                setMsg({
                  ok: true,
                  text: `${r.deleted} ${r.deleted === 1 ? "item excluído" : "itens excluídos"}.${r.skipped ? ` ${r.skipped} não ${r.skipped === 1 ? "pôde" : "puderam"} ser excluído${r.skipped === 1 ? "" : "s"}: já ${r.skipped === 1 ? "foi" : "foram"} para a publicação.` : ""}`,
                });
                router.refresh();
              })
            }
          >
            {pending ? "Excluindo…" : "Sim, excluir"}
          </button>
          <button type="button" disabled={pending} className={`${btn} text-text-2 hover:bg-muted`} onClick={() => setAsking(false)}>
            Não
          </button>
        </span>
      ) : (
        <>
          <button
            type="button"
            className={`${btn} text-danger hover:bg-danger-bg`}
            onClick={() => {
              setMsg(null);
              setAsking(true);
            }}
          >
            Excluir selecionados
          </button>
          <button type="button" className={`${btn} text-text-2 hover:bg-muted`} onClick={() => setAll(false)}>
            Limpar seleção
          </button>
        </>
      )}
    </div>
  );
}
