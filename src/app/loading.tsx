/** Generic page skeleton; routes with their own shape have their own loading.tsx. */
export default function Loading() {
  return (
    <div className="container space-y-8" aria-busy="true">
      <div className="h-8 w-48 animate-pulse rounded bg-muted" />
      <div className="grid gap-4 lg:grid-cols-[5fr_7fr]">
        <div className="h-44 animate-pulse rounded-lg bg-muted" />
        <div className="grid grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-20 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      </div>
      <div className="h-52 animate-pulse rounded-lg bg-muted" />
    </div>
  );
}
