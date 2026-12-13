"""GET /logo/{vendor}: a vendor's mark as a small PNG, for HTML email (mail clients do not render
the site's SVGs).

Public and cacheable. The files in app/logos are generated from web/public/vendors by
`npm run logos` (web/scripts/make-logos.mjs) and read once at import; nothing is read from disk
per request and the path parameter is only ever a dictionary key. A vendor with no logo, an
unknown slug or a malformed one (anything at all under /logo/) all get the generic shield with a
200, so an <img> never breaks.
"""

from pathlib import Path

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response

from app.throttle import read_limit

router = APIRouter(tags=["logo"])

SHIELD = "_shield"
# A week. Set here and left alone by the no-store default in app/main.py.
CACHE = "public, max-age=604800"

_DIR = Path(__file__).resolve().parent.parent / "logos"
# {(slug, size): png bytes}; size is 32 or 64.
LOGOS: dict[tuple[str, int], bytes] = {}
for _f in sorted(_DIR.glob("*.png")):
    _name, _size = (_f.stem[:-3], 64) if _f.stem.endswith("@2x") else (_f.stem, 32)
    LOGOS[(_name, _size)] = _f.read_bytes()


# HEAD too: link checkers, some image proxies and `curl -I` ask for the headers first.
@router.head("/logo/{vendor:path}", include_in_schema=False)
@router.get("/logo/{vendor:path}", response_class=Response, responses={200: {"content": {"image/png": {}}}})
@read_limit
async def logo(request: Request, vendor: str, size: int = Query(32, description="32 or 64 (for 2x screens)")) -> Response:
    slug = vendor.lower().removesuffix(".png")
    px = 64 if size == 64 else 32
    png = LOGOS.get((slug, px)) if slug != SHIELD else None
    known = png is not None
    return Response(
        png if known else LOGOS[(SHIELD, px)],
        media_type="image/png",
        headers={"Cache-Control": CACHE, "X-Logo": slug if known else "fallback"},
    )
