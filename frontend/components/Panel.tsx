import type { ReactNode } from "react";

export function Panel({ title, aside, className = "", children }: {
  title: string; aside?: ReactNode; className?: string; children: ReactNode;
}) {
  return (
    <section aria-label={title} className={`flex min-h-0 min-w-0 flex-col bg-panel ${className}`}>
      <header className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-line px-3">
        <h2 className="font-semibold">{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="m-auto max-w-[36ch] p-4 text-center text-dim">{children}</p>;
}
