from arxivnu.utils import collaboration_from_authors, normalize_collaboration, pick_collaboration


def test_normalize_strips_footnotes_parens_and_word():
    assert normalize_collaboration("(STAR Collaboration)*") == "STAR"
    assert normalize_collaboration("(XENON Collaboration)¶") == "XENON"
    assert normalize_collaboration("(XENON Collaboration)**") == "XENON"
    assert normalize_collaboration("NOvA Collaboration") == "NOvA"
    assert normalize_collaboration("  DUNE ") == "DUNE"
    assert normalize_collaboration("") == ""
    # Trailing digits are part of real names, never footnote marks
    for name in ("NA64", "COSINE-100", "DarkSide-50", "Darkside-20k"):
        assert normalize_collaboration(name) == name


def test_normalize_recovers_hyphen_split_name_from_title():
    assert normalize_collaboration("G", "The beamformed trigger of RNO-G: its design") == "RNO-G"
    assert normalize_collaboration("G", "A title without the name") == "G"
    assert normalize_collaboration("LZ", "Results from LUX-ZEPLIN (LZ)") == "LZ"  # 2 chars but no hyphenated match


def test_pick_prefers_curated_record():
    collabs = [{"value": "(STAR Collaboration)*"}, {"record": {"$ref": "x"}, "value": "STAR"}]
    assert pick_collaboration(collabs) == "STAR"
    assert pick_collaboration([{"value": "(STAR Collaboration)*"}]) == "STAR"
    assert pick_collaboration([]) == ""


def test_included_collaboration():
    from arxivnu.fetch import is_included_collaboration
    assert is_included_collaboration("LZ")
    assert is_included_collaboration("DarkSide-50")
    assert is_included_collaboration("Darkside-20k")
    assert not is_included_collaboration("MicroBooNE")
    assert not is_included_collaboration("")
    assert not is_included_collaboration(None)


def test_collaboration_from_authors():
    assert collaboration_from_authors(["NOvA Collaboration", "S. Abubakar"]) == "NOvA"
    assert collaboration_from_authors(["MicroBooNE collaboration", "P. Abratenko"]) == "MicroBooNE"
    assert collaboration_from_authors(["50 Collaboration", "P. Agnes"], "Results from DarkSide-50") == "DarkSide-50"
    assert collaboration_from_authors(["P. Agnes", "T. Alexander"]) == ""
    assert collaboration_from_authors([]) == ""


def test_fetch_rss_skips_replacements():
    from arxivnu.fetch import fetch_rss
    rss = """<?xml version="1.0"?><rss version="2.0" xmlns:arxiv="http://arxiv.org/schemas/atom">
<channel><title>t</title>
<item><title>New one</title><link>https://arxiv.org/abs/2609.10001</link><arxiv:announce_type>new</arxiv:announce_type></item>
<item><title>Cross</title><link>https://arxiv.org/abs/2609.10002</link><arxiv:announce_type>cross</arxiv:announce_type></item>
<item><title>Replaced</title><link>https://arxiv.org/abs/2408.10926v2</link><arxiv:announce_type>replace</arxiv:announce_type></item>
<item><title>Replaced cross</title><link>https://arxiv.org/abs/2510.06519v3</link><arxiv:announce_type>replace-cross</arxiv:announce_type></item>
</channel></rss>"""
    assert [p["arxiv_id"] for p in fetch_rss(rss)] == ["2609.10001", "2609.10002"]
