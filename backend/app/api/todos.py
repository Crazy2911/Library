from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models import TodoItem, User
from app.schemas.schemas import TodoCreate, TodoOut, TodoUpdate

router = APIRouter(prefix="/api/todos", tags=["todos"])


@router.get("", response_model=list[TodoOut])
def list_todos(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return (
        db.query(TodoItem)
        .filter(TodoItem.user_id == user.id)
        .order_by(TodoItem.done.asc(), TodoItem.position.asc(), TodoItem.id.desc())
        .all()
    )


@router.post("", response_model=TodoOut)
def create_todo(payload: TodoCreate, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    count = db.query(TodoItem).filter(TodoItem.user_id == user.id).count()
    item = TodoItem(user_id=user.id, text=payload.text.strip(), note=payload.note, position=count)
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.patch("/{todo_id}", response_model=TodoOut)
def update_todo(todo_id: int, payload: TodoUpdate, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    item = db.get(TodoItem, todo_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="To-do item not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(item, k, v)
    db.commit()
    db.refresh(item)
    return item


@router.delete("/{todo_id}")
def delete_todo(todo_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    item = db.get(TodoItem, todo_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="To-do item not found")
    db.delete(item)
    db.commit()
    return {"ok": True}
