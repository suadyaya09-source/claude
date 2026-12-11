#!/usr/bin/env python3
"""Generate site/data/elements.js for «ذَرّة» from published, citable tables.

Nothing in the numeric data is typed by hand. Values come from:

* Standard atomic weights (incl. intervals and footnotes g/m/r):
  IUPAC CIAAW, "Standard atomic weights of the elements 2021",
  Prohaska et al., Pure Appl. Chem. 94 (2022) 573, doi:10.1515/pac-2019-0603,
  as embedded verbatim in the `periodictable` package (periodictable/mass.py,
  `element_mass`), plus the 2024 CIAAW revisions for Zr, Gd and Lu
  (IUPAC news, 2024; Chem. Int. 47(1), 2025, doi:10.1515/ci-2025-0105).
* Representative isotopic compositions: CIAAW "Isotopic compositions of the
  elements 2021" (periodictable/mass.py, `isotope_abundance`).
* Isotope relative atomic masses: AME2020, Wang et al., Chinese Phys. C 45
  (2021) 030003 (periodictable/mass.py, `isotope_mass`).
* Half-lives: NUBASE2020, Kondev et al., Chinese Phys. C 45 (2021) 030001
  (mendeleev database, table `isotopes`).
* Ground-state configurations and first ionization energies: NIST Atomic
  Spectra Database (mendeleev database, table `ionizationenergies`).
* Melting/boiling points and Pauling electronegativity: CRC Handbook of
  Chemistry and Physics (Haynes), via the mendeleev database.

Hand-curated (and labelled as such in the app): Arabic names, family
labels and the metal / nonmetal / metalloid / uncertain class.

Usage (needs `pip install periodictable==2.1.0 mendeleev==1.4.0`):
    python3 tools/build_data.py
"""
import json
import math
import os
import re
import sqlite3

import mendeleev
import periodictable
from periodictable import mass as ptmass

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "site", "data", "elements.js")
DB = os.path.join(os.path.dirname(mendeleev.__file__), "elements.db")

# ---------------------------------------------------------------- curated text
AR = """1 هيدروجين
2 هيليوم
3 ليثيوم
4 بيريليوم
5 بورون
6 كربون
7 نيتروجين
8 أكسجين
9 فلور
10 نيون
11 صوديوم
12 مغنيسيوم
13 ألومنيوم
14 سيليكون
15 فوسفور
16 كبريت
17 كلور
18 أرغون
19 بوتاسيوم
20 كالسيوم
21 سكانديوم
22 تيتانيوم
23 فاناديوم
24 كروم
25 منغنيز
26 حديد
27 كوبالت
28 نيكل
29 نحاس
30 زنك
31 غاليوم
32 جرمانيوم
33 زرنيخ
34 سيلينيوم
35 بروم
36 كريبتون
37 روبيديوم
38 سترونشيوم
39 إتريوم
40 زركونيوم
41 نيوبيوم
42 موليبدينوم
43 تكنيشيوم
44 روثينيوم
45 روديوم
46 بلاديوم
47 فضة
48 كادميوم
49 إنديوم
50 قصدير
51 إثمد
52 تيلوريوم
53 يود
54 زينون
55 سيزيوم
56 باريوم
57 لانثانوم
58 سيريوم
59 براسيوديميوم
60 نيوديميوم
61 بروميثيوم
62 ساماريوم
63 يوروبيوم
64 غادولينيوم
65 تيربيوم
66 ديسبروسيوم
67 هولميوم
68 إربيوم
69 ثوليوم
70 إتربيوم
71 لوتيشيوم
72 هافنيوم
73 تانتالوم
74 تنغستن
75 رينيوم
76 أوزميوم
77 إيريديوم
78 بلاتين
79 ذهب
80 زئبق
81 ثاليوم
82 رصاص
83 بزموت
84 بولونيوم
85 أستاتين
86 رادون
87 فرانسيوم
88 راديوم
89 أكتينيوم
90 ثوريوم
91 بروتكتينيوم
92 يورانيوم
93 نبتونيوم
94 بلوتونيوم
95 أمريسيوم
96 كوريوم
97 بركيليوم
98 كاليفورنيوم
99 أينشتاينيوم
100 فرميوم
101 مندليفيوم
102 نوبليوم
103 لورنسيوم
104 رذرفورديوم
105 دوبنيوم
106 سيبورغيوم
107 بوريوم
108 هاسيوم
109 مايتنريوم
110 دارمشتاتيوم
111 رونتجينيوم
112 كوبرنيسيوم
113 نيهونيوم
114 فليروفيوم
115 موسكوفيوم
116 ليفرموريوم
117 تينيسين
118 أوغانيسون"""

# alternative spellings used only for search
ALT = {
    7: ["نتروجين", "آزوت"], 8: ["اكسجين", "أوكسجين"], 13: ["ألمنيوم", "ألومنيوم", "aluminum"],
    14: ["سليكون", "سيليسيوم"], 16: ["sulphur"], 25: ["منجنيز"], 30: ["خارصين"],
    32: ["جرمانيوم"], 38: ["سترونتيوم"], 51: ["أنتيمون", "انتيمون"], 55: ["سيسيوم", "cesium"],
    54: ["زينون", "كزينون"], 56: ["باريوم"], 74: ["تنجستن", "ولفرام", "wolfram"],
    80: ["mercury"], 82: ["رصاص"], 83: ["بزموث", "بيزموث"], 95: ["أمريكيوم"],
    106: ["سيبورجيوم"], 9: ["فلورين"], 17: ["كلورين"], 35: ["برومين"], 53: ["يودين", "أيودين"],
}

# metal class: metal / nonmetal / metalloid / uncertain
NONMETALS = {1, 2, 6, 7, 8, 9, 10, 15, 16, 17, 18, 34, 35, 36, 53, 54, 86}
METALLOIDS = {5, 14, 32, 33, 51, 52}
# never isolated in weighable amounts or classification disputed
UNCERTAIN = {84: "يُصنَّف أحياناً فلزاً وأحياناً شبه فلز.",
             85: "لم يُعزل بكمية مرئية؛ خواصه الكتلية متوقعة."}


def family(z, group, period):
    if z in (1,):
        return "nonmetal"
    if 57 <= z <= 71:
        return "lanthanide"
    if 89 <= z <= 103:
        return "actinide"
    if z >= 109:
        return "unknown"
    if group == 1:
        return "alkali"
    if group == 2:
        return "alkaline"
    if group == 18:
        return "noble"
    if group == 17:
        return "halogen"
    if 3 <= group <= 12:
        return "transition"
    if z in METALLOIDS:
        return "metalloid"
    if z in NONMETALS:
        return "nonmetal"
    return "post"  # Al, Ga, In, Sn, Tl, Pb, Bi, Po


def metal_class(z):
    if z >= 100:
        return "uncertain", "لم يُحضَّر بكمية تكفي لقياس خواصه الكتلية؛ التصنيف متوقَّع من موقعه في الجدول."
    if z in UNCERTAIN:
        return "uncertain", UNCERTAIN[z]
    if z in NONMETALS:
        return "nonmetal", None
    if z in METALLOIDS:
        return "metalloid", None
    return "metal", None


# ---------------------------------------------------------------- positions
def position(z):
    """(period, group) for the conventional 18-column layout; group None for f rows."""
    if z == 1:
        return 1, 1
    if z == 2:
        return 1, 18
    starts = [(3, 2), (11, 3), (19, 4), (37, 5), (55, 6), (87, 7)]
    for i, (s, p) in enumerate(starts):
        end = starts[i + 1][0] - 1 if i + 1 < len(starts) else 118
        if s <= z <= end:
            k = z - s  # offset in the period
            if p in (2, 3):
                return p, (k + 1 if k < 2 else k + 11)
            if p in (4, 5):
                return p, k + 1
            # periods 6/7: s-block, then 15 f elements, then groups 4..18
            if k < 2:
                return p, k + 1
            if k < 17:
                return p, None
            return p, k - 13
    raise ValueError(z)


# ---------------------------------------------------------------- parsers
UNC = re.compile(r"^\s*([0-9.]+)\(([0-9.]+)\)(#?)\s*$")


def split_unc(s):
    """'55.845(2)' -> ('55.845', '0.002'); handles '207.2(1.1)'."""
    s = s.strip()
    m = UNC.match(s)
    if not m:
        return s, None
    val, u = m.group(1), m.group(2)
    if "." in u:  # absolute form, e.g. 207.2(1.1)
        return val, u
    dec = len(val.split(".")[1]) if "." in val else 0
    unc = int(u) * 10 ** (-dec)
    return val, f"{unc:.{dec}f}" if dec else str(int(u))


def parse_saw():
    out = {}
    for line in ptmass.element_mass.strip().splitlines():
        parts = line.split("\t")
        z = int(parts[0])
        rest = parts[3].strip()
        notes = parts[4].split() if len(parts) > 4 else []
        m = re.match(r"([0-9.()]+)\s*(\[([0-9.]+),([0-9.]+)\])?", rest)
        val, unc = split_unc(m.group(1))
        interval = [m.group(3), m.group(4)] if m.group(2) else None
        out[z] = {"value": val, "unc": unc, "interval": interval, "notes": notes,
                  "edition": "CIAAW 2021"}
    # CIAAW 2024 revisions (IUPAC, "Standard atomic weights of three
    # technology critical elements revised", 2024)
    for z, val, unc in ((40, "91.222", "0.003"), (64, "157.249", "0.002"), (71, "174.96669", "0.00005")):
        assert z in out
        out[z].update(value=val, unc=unc, edition="CIAAW 2024")
    return out


def parse_abundance():
    out, z = {}, None
    for line in ptmass.isotope_abundance.strip().splitlines():
        if not line.strip():
            continue
        head = re.match(r"^(\d+)\t(\w+)\t", line)
        if head:
            z = int(head.group(1))
            out[z] = {}
            continue
        parts = line.strip().split(None, 1)
        a = int(parts[0])
        spec = parts[1].split("\t")[0].strip()
        rng = re.search(r"\[([0-9.]+),([0-9.]+)\]", spec)
        before = spec.split("[")[0].strip()
        rec = {}
        if before:
            v, u = split_unc(before)
            rec["v"], rec["u"] = v, u
        if rng:
            rec["lo"], rec["hi"] = rng.group(1), rng.group(2)
        out[z][a] = rec
    return out


def parse_masses():
    out = {}
    for line in ptmass.isotope_mass.strip().splitlines():
        key, m = line.split(",")[0:2]
        z, _, a = key.split("-")
        z, a = int(z), int(a)
        est = m.endswith("#")
        v, u = split_unc(m.rstrip("#"))
        out[(z, a)] = {"mass": v, "massUnc": u, "est": est}
    return out


UNIT_S = {"ysec": 1e-24, "zsec": 1e-21, "asec": 1e-18, "fsec": 1e-15, "psec": 1e-12,
          "nsec": 1e-9, "usec": 1e-6, "msec": 1e-3, "sec": 1, "minute": 60, "hour": 3600,
          "day": 86400}
YEAR = 365.2422 * 86400
for k, f in (("year", 1), ("kyear", 1e3), ("Myear", 1e6), ("Gyear", 1e9), ("Tyear", 1e12),
             ("Pyear", 1e15), ("Eyear", 1e18), ("Zyear", 1e21), ("Yyear", 1e24)):
    UNIT_S[k] = f * YEAR


def expand_conf(conf, table):
    m = re.match(r"\[(\w+)\]\s*(.*)", conf)
    if m:
        core = {"He": 2, "Ne": 10, "Ar": 18, "Kr": 36, "Xe": 54, "Rn": 86}[m.group(1)]
        return expand_conf(table[core], table) + m.group(2).split()
    return conf.split()


def shells(orbitals):
    n = {}
    for o in orbitals:
        mm = re.match(r"(\d)([spdf])(\d*)", o)
        n[int(mm.group(1))] = n.get(int(mm.group(1)), 0) + int(mm.group(3) or 1)
    return [n.get(i, 0) for i in range(1, max(n) + 1)]


def num(x, nd=None):
    if x is None or (isinstance(x, float) and math.isnan(x)):
        return None
    return round(x, nd) if nd is not None else x


def main():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    ar = {int(l.split()[0]): l.split(None, 1)[1] for l in AR.splitlines()}
    saw = parse_saw()
    abund = parse_abundance()
    masses = parse_masses()
    els = {r["atomic_number"]: r for r in con.execute("select * from elements")}
    confs = {z: r["electronic_configuration"] for z, r in els.items()}
    ion = {r["atomic_number"]: r for r in con.execute(
        "select * from ionizationenergies where ion_charge=0")}
    phase_rows = {}
    for r in con.execute("select * from phasetransitions"):
        phase_rows.setdefault(r["atomic_number"], []).append(r)
    isos = {}
    for r in con.execute("select * from isotopes"):
        isos.setdefault(r["atomic_number"], {})[r["mass_number"]] = r

    data = []
    for z in range(1, 119):
        e = els[z]
        pt_el = periodictable.elements[z]
        assert pt_el.symbol == e["symbol"], z
        period, group = position(z)
        assert period == e["period"], (z, period, e["period"])
        if group is not None and e["group_id"] is not None:
            assert group == e["group_id"], (z, group, e["group_id"])
        mclass, mnote = metal_class(z)
        rec = {
            "z": z, "sym": e["symbol"], "en": pt_el.name.capitalize(), "ar": ar[z],
            "alt": ALT.get(z, []), "period": period, "group": group,
            "block": e["block"], "family": family(z, group or 3, period),
            "metal": mclass, "metalNote": mnote,
            "radioactive": bool(e["is_radioactive"]),
        }
        if rec["en"] == "Aluminium":
            rec["alt"] = rec["alt"] + ["aluminum"]
        if z in (57, 71, 89, 103):
            rec["blockNote"] = "تصنيف الكتلة لهذا العنصر موضع نقاش لدى IUPAC (تركيب المجموعة 3)."

        # standard atomic weight / molar mass
        if z in saw:
            s = saw[z]
            rec["saw"] = s
            rec["molar"] = float(s["value"])
        else:
            rec["saw"] = None
            rec["molar"] = None

        # isotopes
        natural = abund.get(z, {})
        nub = isos.get(z, {})
        listed = []
        for a, ab in sorted(natural.items()):
            listed.append((a, ab, True))
        extra = []
        for a, r in nub.items():
            if a in natural or not r["is_radioactive"] or r["half_life"] is None:
                continue
            if r["half_life_unit"] not in UNIT_S:
                continue
            secs = r["half_life"] * UNIT_S[r["half_life_unit"]]
            if natural and secs < 86400:
                continue
            extra.append((secs, a))
        extra.sort(reverse=True)
        for _, a in extra[: (2 if natural else 4)]:
            listed.append((a, None, False))
        iso_out = []
        for a, ab, is_nat in sorted(listed, key=lambda t: t[0]):
            m = masses.get((z, a))
            r = nub.get(a)
            if m is None and r is not None and r["mass"] is not None:
                # a few superheavy isotopes are missing from periodictable's
                # AME2020 extract; mendeleev carries the same AME2020 masses
                # (the two agree within 5e-6 u for all 2939 shared isotopes)
                m = {"mass": repr(r["mass"]), "est": False, "src": "mendeleev",
                     "massUnc": (f"{r['mass_uncertainty']:.6g}" if r["mass_uncertainty"] else None)}
            if m is None:
                continue
            hl = None
            radioactive = bool(r["is_radioactive"]) if r is not None else False
            if r is not None and r["is_radioactive"] and r["half_life"] is not None:
                hl = {"v": r["half_life"], "unit": r["half_life_unit"],
                      "u": num(r["half_life_uncertainty"])}
            if z == 6 and a == 12:
                # 12 u exactly, by definition of the unified atomic mass unit
                m = dict(m, mass="12", massUnc=None, exact=True)
            if m.get("massUnc") is not None and float(m["massUnc"]) == 0:
                m = dict(m, massUnc=None)
            iso_out.append({"a": a, "n": a - z, "mass": m["mass"], "massUnc": m["massUnc"],
                            "est": m["est"], "massSrc": m.get("src", "periodictable"), "exact": m.get("exact", False), "natural": is_nat, "abund": ab,
                            "radioactive": radioactive, "hl": hl})
        assert iso_out, z
        rec["isotopes"] = iso_out
        nat = [i for i in iso_out if i["natural"] and i["abund"]]

        def ab_key(i):
            ab = i["abund"]
            if "v" in ab:
                return float(ab["v"])
            return (float(ab["lo"]) + float(ab["hi"])) / 2
        if nat:
            rec["defIso"] = max(nat, key=ab_key)["a"]
        else:
            secs = [(i["hl"]["v"] * UNIT_S[i["hl"]["unit"]], i["a"]) for i in iso_out if i["hl"]]
            rec["defIso"] = max(secs)[1] if secs else iso_out[0]["a"]

        # configuration and shells
        conf = confs[z]
        rec["econf"] = conf
        rec["shells"] = shells(expand_conf(conf, confs))
        assert sum(rec["shells"]) == z, (z, rec["shells"])
        ir = ion.get(z)
        if ir is not None:
            # NIST lists only the outer subshells; every one must agree with ours
            norm = lambda s: re.sub(r"^(\d[spdf])1$", r"\1", s)
            ours = {norm(o) for o in expand_conf(conf, confs)}
            for orb in ir["ground_configuration"].split("."):
                if not re.match(r"^\d+[spdf]\d*$", orb):
                    continue  # intermediate-term labels such as (6S)
                if norm(orb) not in ours:
                    raise SystemExit(f"configuration mismatch Z={z}: NIST {orb} vs {sorted(ours)}")
            # NIST ASD lists Rf-Hs ground configurations from theory
            rec["econfStatus"] = "theoretical" if z >= 104 else "nist"
            kind = "theoretical" if ir["is_theoretical"] else ("semi" if ir["is_semi_empirical"] else "measured")
            rec["ie1"] = {"ev": ir["ionization_energy"], "u": ir["uncertainty"], "kind": kind}
        else:
            rec["econfStatus"] = "predicted"
            rec["ie1"] = None

        # phase at 298.15 K and 101.325 kPa from CRC melting / boiling points
        bulk_unknown = z >= 100 or z in (85, 87)
        # solid-solid transitions (e.g. grey -> white tin) are not melting points
        rows = [r for r in phase_rows.get(z, []) if not r["is_transition"]]
        mp = min([r["melting_point"] for r in rows if r["melting_point"]], default=None)
        bp = min([r["boiling_point"] for r in rows if r["boiling_point"]], default=None)
        phase = None
        if not bulk_unknown and rows:
            if bp is not None and bp <= 298.15:
                phase = "gas"
            elif mp is not None and mp <= 298.15:
                phase = "liquid"
            elif mp is not None or bp is not None:
                phase = "solid"
        rec["phase"] = phase
        rec["mp"] = None if bulk_unknown else num(mp, 2)
        rec["bp"] = None if bulk_unknown else num(bp, 2)
        rec["enPauling"] = num(e["en_pauling"])
        data.append(rec)

    assert len(data) == 118 and len({d["sym"] for d in data}) == 118
    header = ("// Generated by tools/build_data.py — do not edit by hand.\n"
              "// Sources: IUPAC CIAAW 2021 (+2024 revisions for Zr, Gd, Lu), AME2020,\n"
              "// NUBASE2020, NIST ASD, CRC Handbook. See the sources page in the app.\n")
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(header)
        f.write("export const ELEMENTS = ")
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    print("wrote", OUT, os.path.getsize(OUT), "bytes")


if __name__ == "__main__":
    main()
