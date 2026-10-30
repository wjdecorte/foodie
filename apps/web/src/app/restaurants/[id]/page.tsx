import { Suspense } from "react";
import type { Metadata } from "next";
import { DetailShell } from "@/components/detail/DetailShell";
import { DetailSkeleton } from "@/components/detail/DetailSkeleton";
import { RestaurantDetail } from "@/components/detail/RestaurantDetail";
import { DETAIL_TITLE_FALLBACK } from "@/lib/detail-format";

// Static title until the client has loaded the restaurant (the client then sets "<name> – Ask Kevin").
export const metadata: Metadata = { title: DETAIL_TITLE_FALLBACK };

// The frame and the skeleton are prerendered; the route param is request-time data and the restaurant itself
// is fetched in the browser from GET /api/restaurants/:id, so both stream in behind Suspense.
export default function RestaurantPage({ params }: PageProps<"/restaurants/[id]">) {
  return (
    <DetailShell>
      <Suspense fallback={<DetailSkeleton />}>
        <DetailBody params={params} />
      </Suspense>
    </DetailShell>
  );
}

async function DetailBody({ params }: { params: PageProps<"/restaurants/[id]">["params"] }) {
  const { id } = await params;
  return <RestaurantDetail id={id} />;
}
