"""Lightweight Research Paper Finder inspired by paperseek (poster idea #6),
powered by the free OpenAlex scholarly API with graceful offline fallback.
"""
from typing import Any
import httpx


FALLBACK_PAPERS = [
    {
        "id": "W2102605133",
        "title": "Attention Is All You Need",
        "authors": ["Ashish Vaswani", "Noam Shazeer", "Niki Parmar"],
        "year": 2017,
        "venue": "NeurIPS",
        "cited_by_count": 120000,
        "open_access": True,
        "pdf_url": "https://arxiv.org/pdf/1706.03762.pdf",
        "doi": "https://doi.org/10.48550/arXiv.1706.03762",
    },
    {
        "id": "W2194775991",
        "title": "Deep Residual Learning for Image Recognition",
        "authors": ["Kaiming He", "Xiangyu Zhang", "Shaoqing Ren", "Jian Sun"],
        "year": 2016,
        "venue": "CVPR",
        "cited_by_count": 210000,
        "open_access": True,
        "pdf_url": "https://arxiv.org/pdf/1512.03385.pdf",
        "doi": "https://doi.org/10.1109/CVPR.2016.90",
    },
    {
        "id": "W2163605009",
        "title": "MapReduce: Simplified Data Processing on Large Clusters",
        "authors": ["Jeffrey Dean", "Sanjay Ghemawat"],
        "year": 2008,
        "venue": "Communications of the ACM",
        "cited_by_count": 32000,
        "open_access": True,
        "pdf_url": "https://static.googleusercontent.com/media/research.google.com/en//archive/mapreduce-osdi04.pdf",
        "doi": "https://doi.org/10.1145/1327452.1327492",
    },
]


async def search_research_papers(
    query: str,
    year_from: int | None = None,
    open_access_only: bool = False,
    limit: int = 12,
) -> dict[str, Any]:
    q = (query or "").strip()
    if not q:
        return {"source": "curated", "items": FALLBACK_PAPERS}

    filters = []
    if year_from:
        filters.append(f"publication_year:>={year_from}")
    if open_access_only:
        filters.append("is_oa:true")

    params: dict[str, Any] = {
        "search": q,
        "per-page": min(max(limit, 1), 20),
        "sort": "cited_by_count:desc",
    }
    if filters:
        params["filter"] = ",".join(filters)

    try:
        async with httpx.AsyncClient(timeout=8.0, headers={"User-Agent": "PVPSIT-SmartLibraryHub/1.0"}) as client:
            resp = await client.get("https://api.openalex.org/works", params=params)
            resp.raise_for_status()
            data = resp.json()
            items = []
            for w in data.get("results", []):
                authors = [
                    a.get("author", {}).get("display_name", "")
                    for a in w.get("authorships", [])[:5]
                    if a.get("author", {}).get("display_name")
                ]
                oa = w.get("open_access") or {}
                loc = w.get("primary_location") or {}
                src = loc.get("source") or {}
                pdf_url = oa.get("oa_url") or loc.get("pdf_url") or loc.get("landing_page_url")
                items.append(
                    {
                        "id": (w.get("id") or "").split("/")[-1],
                        "title": w.get("display_name") or "Untitled Paper",
                        "authors": authors,
                        "year": w.get("publication_year"),
                        "venue": src.get("display_name") or "Scholarly Publication",
                        "cited_by_count": w.get("cited_by_count", 0),
                        "open_access": bool(oa.get("is_oa")),
                        "pdf_url": pdf_url,
                        "doi": w.get("doi"),
                    }
                )
            return {"source": "openalex", "items": items}
    except Exception:
        filtered = [p for p in FALLBACK_PAPERS if q.lower() in p["title"].lower()] or FALLBACK_PAPERS
        return {"source": "offline_fallback", "items": filtered}
