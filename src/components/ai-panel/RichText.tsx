import { Fragment, type ReactNode } from "react";

/** Minimal, safe markdown subset: fenced code, inline code, **bold**, paragraphs, bullets. */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("`"))
      out.push(
        <code key={`${key}c${i++}`} className="mono rounded bg-s3 px-1 text-[12px] text-t1">
          {tok.slice(1, -1)}
        </code>,
      );
    else
      out.push(
        <b key={`${key}b${i++}`} className="font-medium text-t1">
          {tok.slice(2, -2)}
        </b>,
      );
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function RichText({ text }: { text: string }) {
  const parts = text.split(/```[a-zA-Z0-9_-]*\n?/);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <div key={i} className="cmd mb-2">
            {part.replace(/\n$/, "")}
          </div>
        ) : (
          <Fragment key={i}>
            {part
              .split(/\n{2,}/)
              .filter((p) => p.trim())
              .map((p, j) => (
                <p key={j}>{inline(p.trim(), `${i}-${j}`)}</p>
              ))}
          </Fragment>
        ),
      )}
    </>
  );
}
