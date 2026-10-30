/**
 * Layout slot for the Google map (Task 17 replaces the contents, keeping this region's name,
 * position and size: the right column from the md breakpoint up, the full height under the
 * header and filter strip).
 */
export function MapPlaceholder() {
  return (
    <section
      aria-label="Map"
      className="hidden min-h-0 md:block md:border-l-2 md:border-border-strong md:bg-surface-sunken"
    >
      <div className="grid h-full place-items-center p-8">
        <div className="max-w-xs rounded-panel border-2 border-dashed border-border-strong p-6 text-center">
          <h2 className="text-lg font-bold">Map pane</h2>
          <p className="mt-2 text-sm text-ink-muted">
            Placeholder. The Google map with exit-style markers will fill this pane.
          </p>
        </div>
      </div>
    </section>
  );
}
