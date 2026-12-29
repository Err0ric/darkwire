import { ldJson } from "@/lib/meta"

/** Structured data for search engines. Data, not code: the browser never runs it. */
export function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(data) }} />
}
