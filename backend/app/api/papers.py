from fastapi import APIRouter, Depends, Query
from app.core.deps import get_current_user
from app.models import User
from app.services.paper_service import search_research_papers

router = APIRouter(prefix="/api/papers", tags=["papers"])


@router.get("")
async def search_papers(
    q: str = Query(default=""),
    group: str = Query(default="all"),
    year_from: int | None = Query(default=None),
    open_access: bool = Query(default=False),
    _: User = Depends(get_current_user),
):
    return await search_research_papers(q, group=group, year_from=year_from, open_access_only=open_access)
