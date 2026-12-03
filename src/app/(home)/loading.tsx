import { Block, PageSkeleton } from '@/components/Skeleton';

export default function Loading() {
  return (
    <PageSkeleton>
      <div className="grid gap-4 lg:grid-cols-[5fr_7fr]">
        <Block className="h-44 rounded-lg" />
        <div className="grid grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Block key={i} className="h-20 rounded-lg" />
          ))}
        </div>
      </div>
      <div className="grid gap-10 lg:grid-cols-2">
        <Block className="h-40 rounded-lg" />
        <Block className="h-40 rounded-lg" />
      </div>
      <Block className="h-52 rounded-lg" />
    </PageSkeleton>
  );
}
