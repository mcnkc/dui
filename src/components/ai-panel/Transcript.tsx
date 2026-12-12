import { CheckCheck, ListChecks, Paperclip, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import type { AttachmentRef, StepView, TranscriptItem } from "@/types";
import { openAttachmentSource } from "./attachments";
import { RichText } from "./RichText";
import { ApprovalCard, StepRow } from "./StepRow";

type Block =
  | { kind: "user"; text: string; attachments?: AttachmentRef[]; approveAll?: boolean }
  | { kind: "assistant"; parts: ReactNode[]; model?: string };

/** Groups transcript items into the reference layout: user bubbles + assistant blocks with step lists. */
export function Transcript({ items, serverName }: { items: TranscriptItem[]; serverName: string }) {
  const blocks: Block[] = [];
  let steps: StepView[] = [];
  let current: ReactNode[] | null = null;
  const flushSteps = () => {
    if (!steps.length || !current) return;
    const s = steps;
    const awaiting = s.filter((x) => x.status === "awaiting");
    current.push(
      <div key={`steps-${s[0].id}`}>
        <div className="steps">
          {s.map((x) => (
            <StepRow key={x.id} step={x} />
          ))}
        </div>
        {awaiting.map((x) => (
          <ApprovalCard key={`apv-${x.id}`} step={x} serverName={serverName} />
        ))}
      </div>,
    );
    steps = [];
  };
  const assistant = () => {
    if (!current) {
      current = [];
      blocks.push({ kind: "assistant", parts: current });
    }
    return current;
  };
  items.forEach((it, i) => {
    if (it.kind === "user") {
      flushSteps();
      current = null;
      blocks.push({ kind: "user", text: it.text, attachments: it.attachments, approveAll: it.approveAll });
    } else if (it.kind === "step") {
      assistant();
      steps.push(it.step);
    } else {
      flushSteps();
      const parts = assistant();
      if (it.kind === "assistant") {
        parts.push(<RichText key={`t${i}`} text={it.text} />);
        const block = blocks[blocks.length - 1];
        if (block.kind === "assistant" && it.model) block.model = it.model;
      } else
        parts.push(
          <div key={`p${i}`} className="mb-2 rounded-xl border border-ln bg-s1 px-3 py-2">
            <div className="lb mb-1">
              <ListChecks /> Plan · {it.title}
            </div>
            <ol className="m-0 list-decimal pl-5 text-t2">
              {it.steps.map((s, j) => (
                <li key={j}>{s}</li>
              ))}
            </ol>
          </div>,
        );
    }
  });
  flushSteps();
  return (
    <>
      {blocks.map((b, i) =>
        b.kind === "user" ? (
          <div key={i} className="flex max-w-[86%] flex-col items-end gap-1 self-end">
            {!!b.attachments?.length && (
              <div className="flex flex-wrap justify-end gap-1">
                {b.attachments.map((a) => (
                  <button
                    key={a.label}
                    type="button"
                    disabled={!a.source}
                    title={a.source ? "Kaynağa git" : a.label}
                    className="flex max-w-full items-center gap-1 rounded-md border border-ln bg-s1 px-1.5 py-0.5 text-[11px] text-t2 enabled:hover:border-ln2 enabled:hover:text-t1"
                    onClick={() => openAttachmentSource(a.source)}
                  >
                    <Paperclip className="!size-3 flex-none text-ac" />
                    <span className="truncate">{a.label}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="u !max-w-full">{b.text}</div>
            {b.approveAll && (
              <span className="flex items-center gap-1 text-[11px] text-t3">
                <CheckCheck className="!size-3 text-ac" /> Tümünü onayla
              </span>
            )}
          </div>
        ) : (
          <div key={i} className="a">
            <div className="who">
              <Sparkles />
              DUI AI
            </div>
            <div className="flex flex-col gap-2">{b.parts}</div>
            {b.model && <div className="mt-1.5 text-[10.5px] text-t3">{b.model} · powered by DUI AI SDK</div>}
          </div>
        ),
      )}
    </>
  );
}
