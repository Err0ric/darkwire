"""GET /logo/{vendor}: a PNG for every request, cacheable, and in step with the site's logos.

    cd api && python -m unittest discover -s tests
"""

import struct
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from app import throttle
from app.main import app
from app.routers.logo import LOGOS, SHIELD
from app.seed import VENDORS

WEB_LOGOS = Path(__file__).resolve().parents[2] / "web" / "public" / "vendors"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


def _size(png: bytes) -> tuple[int, int]:
    return struct.unpack(">II", png[16:24])


class Logo(unittest.TestCase):
    def setUp(self):
        throttle.limiter.reset()
        self.client = TestClient(app)  # no lifespan: no database, nothing scheduled

    def tearDown(self):
        throttle.limiter.reset()

    def test_known_vendor(self):
        r = self.client.get("/logo/palo-alto-networks")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.headers["content-type"], "image/png")
        self.assertEqual(r.headers["cache-control"], "public, max-age=604800")
        self.assertEqual(r.headers["x-content-type-options"], "nosniff")
        self.assertTrue(r.content.startswith(PNG_MAGIC))
        self.assertEqual(_size(r.content), (32, 32))
        self.assertEqual(r.content, LOGOS[("palo-alto-networks", 32)])
        self.assertNotEqual(r.content, LOGOS[(SHIELD, 32)])

    def test_head_answers_like_get_without_the_body(self):
        get = self.client.get("/logo/linux")
        head = self.client.head("/logo/linux")
        self.assertEqual(head.status_code, 200)
        self.assertEqual(head.content, b"")
        for name in ("content-type", "cache-control", "content-length", "x-logo"):
            self.assertEqual(head.headers[name], get.headers[name], name)
        self.assertEqual(self.client.head("/logo/microsoft").headers["x-logo"], "fallback")

    def test_2x(self):
        r = self.client.get("/logo/linux?size=64")
        self.assertEqual(_size(r.content), (64, 64))
        self.assertEqual(_size(self.client.get("/logo/linux?size=48").content), (32, 32))  # anything else is 32

    def test_png_suffix_and_case(self):
        plain = self.client.get("/logo/linux").content
        self.assertEqual(self.client.get("/logo/linux.png").content, plain)
        self.assertEqual(self.client.get("/logo/Linux").content, plain)

    def test_unknown_or_malformed_is_the_shield_never_an_error(self):
        shield = LOGOS[(SHIELD, 32)]
        # A seeded vendor with no logo file, an unknown slug, the fallback's own name, and junk.
        for slug in ("microsoft", "no-such-vendor", "_shield", "..%2F..%2Fetc%2Fpasswd", "a" * 300, "%00", "linux@2x"):
            r = self.client.get(f"/logo/{slug}")
            self.assertEqual(r.status_code, 200, slug)
            self.assertEqual(r.content, shield, slug)
            self.assertEqual(r.headers["content-type"], "image/png")
            self.assertEqual(r.headers["cache-control"], "public, max-age=604800")

    def test_other_responses_are_still_never_cached(self):
        self.assertEqual(self.client.get("/healthz").headers["cache-control"], "no-store")

    def test_files_match_the_sites_logos(self):
        """`npm run logos` was run after the last change to web/public/vendors."""
        site = {f.stem for f in WEB_LOGOS.glob("*.svg")}
        self.assertEqual({slug for slug, _ in LOGOS} - {SHIELD}, site)
        for slug in site | {SHIELD}:
            self.assertEqual(_size(LOGOS[(slug, 32)]), (32, 32), slug)
            self.assertEqual(_size(LOGOS[(slug, 64)]), (64, 64), slug)
        # Every logo belongs to a seeded vendor, so /logo/{vendor slug from /digest} finds it.
        self.assertLessEqual(site, {v["slug"] for v in VENDORS})


if __name__ == "__main__":
    unittest.main()
