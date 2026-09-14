#!/usr/bin/env python3
"""Retry InspireHEP for recent papers that had no record at fetch time.

InspireHEP indexes arXiv with a lag, so arxiv-fetch stores some papers with
no inspire_id and a collaboration guessed from the author list (or none).
This fills in collaboration, document type and journal from Inspire once it
has the record. Run daily after arxiv-fetch.
"""

import argparse
import sys
import time
from datetime import date, timedelta

from arxivnu.db import get_conn, init_db
from arxivnu.fetch import EXCLUDED_COLLABORATIONS, fetch_inspirehep


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--days", type=int, default=21, help="Look back this many days (default 21)")
    args = parser.parse_args()
    init_db()

    since = (date.today() - timedelta(days=args.days)).isoformat()
    with get_conn() as conn:
        rows = conn.execute(
            """SELECT arxiv_id, title, collaboration FROM papers
               WHERE kept = 1 AND (inspire_id IS NULL OR inspire_id = '') AND submitted_date >= ?
               ORDER BY submitted_date""",
            (since,),
        ).fetchall()
    print(f"{len(rows)} paper(s) since {since} without an InspireHEP record")

    found = 0
    with get_conn() as conn:
        for r in rows:
            print(f"  {r['arxiv_id']}...", end=" ", flush=True)
            inspire = fetch_inspirehep(r["arxiv_id"], r["title"])
            time.sleep(0.3)
            if not inspire:
                print("still missing")
                continue
            found += 1
            # Keep an author-list collaboration if Inspire has none.
            collab = inspire["collaboration"] or r["collaboration"] or ""
            conn.execute(
                """UPDATE papers SET inspire_id = ?, collaboration = ?, document_type = ?, journal_ref = ?
                   WHERE arxiv_id = ?""",
                (inspire["inspire_id"], collab, inspire["document_type"], inspire["journal_ref"], r["arxiv_id"]),
            )
            note = ""
            if collab in EXCLUDED_COLLABORATIONS or inspire["document_type"] in ("proceedings", "conference paper"):
                note = f"  <- would have been dropped at fetch; consider: uv run arxiv-exclude {r['arxiv_id']}"
            print(f"ok (collab={collab or 'none'}, {inspire['document_type'] or 'unknown type'}){note}")
    print(f"{found} updated, {len(rows) - found} still missing")


if __name__ == "__main__":
    main()
