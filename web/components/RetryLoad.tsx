"use client"

import { useRouter } from "next/navigation"
import { useEffect } from "react"

import { every } from "@/lib/poll"

/** On a page whose data did not load: asks the server for it again every minute, so the page fills in
 * by itself once the API answers. Draws nothing. */
export function RetryLoad() {
  const router = useRouter()
  useEffect(() => every(60_000, () => router.refresh()), [router])
  return null
}
