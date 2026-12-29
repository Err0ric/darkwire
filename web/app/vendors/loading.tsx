import { Bar, Loading, SkeletonHeader } from "@/components/Skeleton"

// Vendors while they load: the header, the stack line and the grid at its real row height.
export default function VendorsLoading() {
  return (
    <main className="flex-1 page-frame pb-24">
      <Loading label="vendors" />
      <SkeletonHeader title="w-[140px]" counts="w-[260px]" />
      <div className="mt-2 flex h-5 items-center" aria-hidden>
        <Bar className="h-3 w-[380px] max-w-full" />
      </div>
      <div className="mt-8 grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-x-16 border-t border-rule md:mt-[26px]" aria-hidden>
        {Array.from({ length: 58 }, (_, i) => (
          <div key={i} className="flex h-12 items-center gap-4 border-b border-hairline">
            <Bar className="size-5 shrink-0" />
            <Bar className="h-3.5 w-[45%]" />
          </div>
        ))}
      </div>
    </main>
  )
}
