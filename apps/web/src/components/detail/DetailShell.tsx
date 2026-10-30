import type { ReactNode } from "react";
import Link from "next/link";
import { APP_NAME } from "@askkevin/core";
import { BackLink } from "./BackLink";

/**
 * The page frame, shared with browse by look: the green guide header with the wordmark (a link home here,
 * since the page's single h1 is the restaurant), then the main column. Static, so it is part of the
 * prerendered shell while the restaurant streams in behind Suspense.
 */
export function DetailShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-guide text-on-guide">
        <div className="px-4 py-3 md:px-6">
          <Link
            href="/"
            className="f-sign inline-block rounded-sm border-2 border-panel-keyline px-3 py-0.5 text-xl font-bold leading-tight tracking-tight text-on-guide no-underline"
          >
            {APP_NAME}
          </Link>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 py-4 md:px-6 md:py-6">
        <BackLink />
        {children}
      </main>
    </div>
  );
}
