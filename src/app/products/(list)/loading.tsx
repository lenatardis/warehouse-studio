import { Block, PageSkeleton, RowsSkeleton } from '@/components/Skeleton';

export default function Loading() {
  return (
    <PageSkeleton>
      <div className="grid items-end gap-4 md:grid-cols-[160px_1fr_auto]">
        <Block className="h-9" />
        <Block className="h-9" />
        <Block className="h-9 w-28" />
      </div>
      <RowsSkeleton rows={10} />
    </PageSkeleton>
  );
}
