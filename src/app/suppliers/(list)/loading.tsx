import { Block, PageSkeleton, RowsSkeleton } from '@/components/Skeleton';

export default function Loading() {
  return (
    <PageSkeleton>
      <Block className="h-40 max-w-xl rounded-lg" />
      <RowsSkeleton rows={6} />
    </PageSkeleton>
  );
}
