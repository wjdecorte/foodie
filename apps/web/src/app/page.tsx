import { Suspense } from "react";
import { BrowseApp } from "@/components/browse/BrowseApp";
import { BrowseFallback } from "@/components/browse/BrowseFallback";

// The static shell is prerendered; the URL-driven browse UI (useSearchParams) streams in behind Suspense.
export default function Home() {
  return (
    <Suspense fallback={<BrowseFallback />}>
      <BrowseApp />
    </Suspense>
  );
}
