// src/app/loading.tsx
export default function Loading() {
  return (
    <div className="container space-y-6">
      <div className="h-8 w-48 animate-pulse rounded bg-muted" />

      <div className="grid items-end gap-4 md:grid-cols-[160px_1fr_auto]">
        <div className="grid gap-2">
          <div className="h-4 w-12 animate-pulse rounded bg-muted" />
          <div className="h-9 animate-pulse rounded bg-muted" />
        </div>
        <div className="grid gap-2">
          <div className="h-4 w-16 animate-pulse rounded bg-muted" />
          <div className="h-9 animate-pulse rounded bg-muted" />
        </div>
        <div className="h-9 w-28 animate-pulse rounded bg-muted" />
      </div>

      <ul className="space-y-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <li key={i} className="h-10 animate-pulse rounded bg-muted" />
        ))}
      </ul>
    </div>
  );
}
