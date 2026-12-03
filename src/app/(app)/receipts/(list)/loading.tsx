import { FiltersSkeleton, PageSkeleton, RowsSkeleton } from '@/components/Skeleton';

export default function Loading() {
  return (
    <PageSkeleton>
      <FiltersSkeleton fields={5} />
      <RowsSkeleton rows={10} />
    </PageSkeleton>
  );
}
