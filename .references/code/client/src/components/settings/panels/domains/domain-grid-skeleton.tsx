"use client";

import { Skeleton } from "@/components/ui/skeleton";

export function DomainGridSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="space-y-3 rounded-lg border border-neutral-200 bg-white p-4">
          <Skeleton className="h-4 w-36 rounded-md bg-neutral-100" />
          <Skeleton className="h-3 w-44 rounded-md bg-neutral-100" />
          <Skeleton className="h-10 w-full rounded-md bg-neutral-100" />
          <Skeleton className="h-8 w-36 rounded-md bg-neutral-100" />
        </div>
      ))}
    </div>
  );
}
