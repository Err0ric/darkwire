"""Which CVSS score a CVE gets from its NVD record (app/nvd.py): 3.1, then 3.0, then 4.0."""

import unittest
from datetime import UTC, datetime
from decimal import Decimal

from app.models import Cve, Severity
from app.nvd import parse

BASE_40 = "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:L/VI:H/VA:N/SC:N/SI:H/SA:N"
# As NVD sends it: every threat, environmental and supplemental metric spelled out as "X".
FULL_40 = BASE_40 + (
    "/E:X/CR:X/IR:X/AR:X/MAV:X/MAC:X/MAT:X/MPR:X/MUI:X/MVC:X/MVI:X/MVA:X/MSC:X/MSI:X/MSA:X/S:X/AU:X/R:X/V:X/RE:X/U:X"
)
V31 = "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"


def _metric(version, score, severity, vector, kind="Secondary", **extra):
    return {"type": kind, "cvssData": {"version": version, "baseScore": score, "baseSeverity": severity, "vectorString": vector}, **extra}


def _parse(metrics):
    return parse({"id": "CVE-2026-1", "metrics": metrics}, datetime(2026, 12, 27, tzinfo=UTC))


class Cvss(unittest.TestCase):
    def test_40_when_there_is_no_3x_score(self):
        got = _parse({"cvssMetricV40": [_metric("4.0", 9.2, "CRITICAL", FULL_40)]})
        self.assertEqual((got["base_score"], got["base_severity"], got["cvss_version"]), (Decimal("9.2"), Severity.critical, "4.0"))
        self.assertEqual(got["cvss_vector"], BASE_40)
        self.assertIsNone(got["impact_score"])  # 4.0 has no impact or exploitability subscore
        self.assertIsNone(got["exploitability_score"])

    def test_the_stored_40_vector_fits_its_column(self):
        self.assertGreater(len(FULL_40), Cve.cvss_vector.type.length)
        got = _parse({"cvssMetricV40": [_metric("4.0", 9.2, "CRITICAL", FULL_40)]})
        self.assertLessEqual(len(got["cvss_vector"]), Cve.cvss_vector.type.length)

    def test_3x_wins_over_40(self):
        got = _parse({
            "cvssMetricV40": [_metric("4.0", 9.2, "CRITICAL", FULL_40, "Primary")],
            "cvssMetricV31": [_metric("3.1", 7.5, "HIGH", V31, impactScore=5.9, exploitabilityScore=3.9)],
        })
        self.assertEqual((got["base_score"], got["cvss_version"], got["cvss_vector"]), (Decimal("7.5"), "3.1", V31))
        self.assertEqual(got["impact_score"], Decimal("5.9"))

    def test_nvd_primary_wins_within_a_version(self):
        got = _parse({"cvssMetricV40": [
            _metric("4.0", 9.2, "CRITICAL", BASE_40), _metric("4.0", 8.7, "HIGH", BASE_40, "Primary"),
        ]})
        self.assertEqual(got["base_score"], Decimal("8.7"))

    def test_no_metrics_no_score(self):
        got = _parse({})
        self.assertEqual((got["base_score"], got["base_severity"], got["cvss_vector"]), (None, None, None))


if __name__ == "__main__":
    unittest.main()
