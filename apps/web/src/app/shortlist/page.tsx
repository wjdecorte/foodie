import { Suspense } from "react";
import type { Metadata } from "next";
import { APP_NAME } from "@askkevin/core";
import { DetailShell } from "@/components/detail/DetailShell";
import { ShortlistView } from "@/components/shortlist/ShortlistView";
import { SkeletonRows } from "@/components/browse/ResultList";

export const metadata: Metadata = { title: `Shortlist – ${APP_NAME}` };

// The frame is prerendered. The list lives in this browser (localStorage) and its restaurants are fetched
// from GET /api/restaurants/by-ids, so the client component renders behind Suspense like the other pages.
export default function ShortlistPage() {
  return (
    <DetailShell current back={false}>
      <Suspense
        fallback={
          <div role="status" aria-label="Loading shortlist">
            <h1 className="mb-4 text-2xl font-bold leading-tight">Shortlist</h1>
            <SkeletonRows count={3} />
          </div>
        }
      >
        <ShortlistView />
      </Suspense>
    </DetailShell>
  );
}
