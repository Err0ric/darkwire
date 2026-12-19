// /.well-known/security.txt (RFC 9116). Built per request so Expires never goes stale.
import { securityTxt } from "@/lib/site"

export const dynamic = "force-dynamic"

export function GET() {
  return new Response(securityTxt(), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400" } })
}
