import { APP_NAME } from "@askkevin/core";
import { SkeletonRows } from "./ResultList";

/** Static shell shown while the URL-driven browse page hydrates (and prerendered into the HTML). */
export function BrowseFallback() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-guide text-on-guide">
        <div className="px-4 py-3 md:px-6">
          <h1 className="inline-block rounded-sm border-2 border-panel-keyline px-3 py-0.5 text-xl font-bold leading-tight tracking-tight">
            {APP_NAME}
          </h1>
        </div>
      </header>
      <div className="p-4 md:p-6" role="status" aria-label="Loading restaurants">
        <SkeletonRows />
      </div>
    </div>
  );
}
