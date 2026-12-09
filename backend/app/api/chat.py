from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.agents.orchestrator import handle_chat_message
from app.core.database import get_db
from app.core.deps import get_current_user
from app.models import User
from app.schemas.schemas import ChatMessageRequest

router = APIRouter(prefix="/api/chat", tags=["chat"])


@router.post("")
async def chat(payload: ChatMessageRequest, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return await handle_chat_message(db, user, payload.message)
