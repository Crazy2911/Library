"""Content-based TF-IDF + collaborative co-borrowing book recommender.

Adapted from BookSage-AI's hybrid_model.py / content_model.py, trained live
against our real relational catalogue and loan history.
"""
from collections import Counter
from typing import Any

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import linear_kernel
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Book, BookCopy, Loan
from app.services.catalog_service import serialize_book


class _RecommenderCache:
    book_count: int = -1
    book_ids: list[int] = []
    tfidf_matrix: Any = None


_cache = _RecommenderCache()


def _ensure_index(db: Session) -> None:
    books = list(db.scalars(select(Book).order_by(Book.id)).all())
    if len(books) == _cache.book_count and _cache.tfidf_matrix is not None:
        return
    if not books:
        _cache.book_count = 0
        _cache.book_ids = []
        _cache.tfidf_matrix = None
        return

    corpus = [
        f"{b.title} {b.author} {b.subject} {b.subject} {b.publisher or ''} {b.description or ''}"
        for b in books
    ]
    vectorizer = TfidfVectorizer(stop_words="english", max_features=3500)
    _cache.tfidf_matrix = vectorizer.fit_transform(corpus)
    _cache.book_ids = [b.id for b in books]
    _cache.book_count = len(books)


def invalidate_recommender_cache() -> None:
    _cache.book_count = -1


def get_similar_books(db: Session, book_id: int, limit: int = 6) -> list[dict[str, Any]]:
    _ensure_index(db)
    if _cache.tfidf_matrix is None or book_id not in _cache.book_ids:
        return []

    idx = _cache.book_ids.index(book_id)
    cos_sims = linear_kernel(_cache.tfidf_matrix[idx : idx + 1], _cache.tfidf_matrix).flatten()

    # Co-borrowing boost ("students who borrowed this also borrowed...")
    borrower_ids = [
        uid
        for (uid,) in db.execute(
            select(Loan.user_id)
            .join(BookCopy, Loan.copy_id == BookCopy.id)
            .where(BookCopy.book_id == book_id)
            .distinct()
        ).all()
    ]
    co_counts: Counter[int] = Counter()
    if borrower_ids:
        co_rows = db.execute(
            select(BookCopy.book_id)
            .join(Loan, Loan.copy_id == BookCopy.id)
            .where(Loan.user_id.in_(borrower_ids), BookCopy.book_id != book_id)
        ).all()
        for (bid,) in co_rows:
            co_counts[bid] += 1

    max_co = max(co_counts.values(), default=1)
    scored: list[tuple[float, int]] = []
    for pos, candidate_id in enumerate(_cache.book_ids):
        if candidate_id == book_id:
            continue
        content_score = float(cos_sims[pos])
        collab_score = co_counts.get(candidate_id, 0) / max_co if co_counts else 0.0
        hybrid = 0.72 * content_score + 0.28 * collab_score
        scored.append((hybrid, candidate_id))

    scored.sort(key=lambda x: x[0], reverse=True)
    top_ids = [bid for _, bid in scored[:limit]]
    if not top_ids:
        return []

    books_map = {
        b.id: b
        for b in db.scalars(
            select(Book).options(selectinload(Book.copies)).where(Book.id.in_(top_ids))
        ).all()
    }
    return [serialize_book(books_map[bid]) for bid in top_ids if bid in books_map]
