import { Bar, Loading } from "@/components/Skeleton"

// The wire while it renders: header, strip, tabs, then rows beside the rail, at the real page's
// heights, so nothing moves when data arrives.
export default function WireLoading() {
  const widths = ["w-[62%]", "w-[48%]", "w-[70%]", "w-[55%]", "w-[40%]", "w-[66%]"]
  return (
    <main className="flex-1">
      <Loading label="the wire" />
      <div className="wire-frame page-frame" aria-hidden>
        <div className="flex h-8 items-center pt-5 md:pt-6">
          <Bar className="h-6 w-40" />
        </div>
        <div className="mt-10 grid gap-x-12 gap-y-5 min-[1200px]:grid-cols-[5fr_4fr] min-[1700px]:grid-cols-[10fr_7fr_8fr] min-[1700px]:gap-x-16">
          <Bar className="h-[88px] bg-surface" />
          <Bar className="h-[88px] bg-surface" />
          <Bar className="h-[110px] bg-surface min-[1200px]:col-span-2 min-[1700px]:col-span-1" />
        </div>
        <div className="mt-5 h-[50px] border-b border-rule" />
        <div className="mt-[42px] flex gap-(--col-gap)">
          <div className="min-w-0 max-w-(--feed-max) flex-1">
            {Array.from({ length: 12 }, (_, i) => (
              <div key={i} className="flex h-[58px] items-center gap-5 border-b border-rule">
                <Bar className="size-5 shrink-0" />
                <Bar className={`h-4 ${widths[i % widths.length]}`} />
              </div>
            ))}
          </div>
          <div className="hidden w-(--rail-w) shrink-0 wire2:block">
            <Bar className="mt-3 h-[640px] bg-surface" />
          </div>
        </div>
      </div>
    </main>
  )
}
