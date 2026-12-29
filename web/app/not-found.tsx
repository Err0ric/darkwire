import type { Metadata } from "next"
import Link from "next/link"

import { PageHeader } from "@/components/PageHeader"
import { NOT_FOUND } from "@/lib/meta"

export const metadata: Metadata = NOT_FOUND

export default function NotFound() {
  return (
    <main className="flex-1 page-frame">
      <PageHeader title="Not found">
        Nothing at this address.{" "}
        <Link href="/wire" className="max-md:tap text-fg underline decoration-outline-medium underline-offset-4 outline-none hover:decoration-fg">
          Back to the wire <span className="text-critical-text">→</span>
        </Link>
      </PageHeader>
    </main>
  )
}
