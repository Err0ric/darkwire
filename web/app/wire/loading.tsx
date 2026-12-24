import { Bar, Loading } from "@/components/Skeleton"

import css from "@/components/wire/board.module.css"

// The wire while it renders: the board's own frame (header, held rows beside the latest, the trace,
// the bottom lines), so nothing moves when data arrives. The feed below it is off screen.
export default function WireLoading() {
  return (
    <main className="flex-1">
      <Loading label="the wire" />
      <div className={css.board} aria-hidden>
        <div className={css.frame}>
          <div className={css.head}>
            <Bar className="h-6 w-40" />
          </div>
          <div className={css.main}>
            <div className={css.held}>
              <h2>
                <Bar className="h-[1em] w-44" />
              </h2>
              <ol>
                {["w-[70%]", "w-[62%]", "w-[74%]", "w-[58%]", "w-[66%]"].map((width, i) => (
                  <li key={width} className={i ? css.row : `${css.row} ${css.lead}`}>
                    <Bar className="size-5" />
                    <Bar className={`${i ? "h-4" : "h-7"} ${width}`} />
                  </li>
                ))}
              </ol>
            </div>
            <div className={css.latest}>
              <h2>
                <Bar className="h-[1em] w-16" />
              </h2>
            </div>
          </div>
          <div className={css.line}>
            <div className={css.pulse} />
            <div className={css.trace} />
          </div>
          <div className={css.foot}>
            <p>&nbsp;</p>
            <p>&nbsp;</p>
            <p>&nbsp;</p>
          </div>
        </div>
      </div>
    </main>
  )
}
