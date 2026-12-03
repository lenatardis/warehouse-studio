import { Block, PageSkeleton } from '@/components/Skeleton';

/** Aisles of rack × shelf tiles, like the map itself. */
export default function Loading() {
  return (
    <PageSkeleton>
      <Block className="h-6 w-80" />
      {[4, 3, 3].map((racks, a) => (
        <div key={a} className="space-y-3">
          <Block className="h-6 w-40" />
          <div
            className="grid w-fit gap-2"
            style={{ gridTemplateColumns: `repeat(${racks}, 7rem)` }}
          >
            {Array.from({ length: racks * 3 }).map((_, i) => (
              <Block key={i} className="h-24 rounded-md" />
            ))}
          </div>
        </div>
      ))}
    </PageSkeleton>
  );
}
