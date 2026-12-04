import { FiltersSkeleton, PageSkeleton, RowsSkeleton } from '@/components/Skeleton';

export default function Loading() {
  return (
    <PageSkeleton>
      <FiltersSkeleton fields={1} />
      <RowsSkeleton rows={8} />
    </PageSkeleton>
  );
}
