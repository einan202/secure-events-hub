"""User management. Every route requires the admin role."""

import logging
import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..core.db import get_db
from ..models import User
from ..schemas import CreateUserRequest, UpdateUserRequest, UserOut
from ..services.passwords import hash_password
from .deps import require_admin

log = logging.getLogger("penguwave.security")
router = APIRouter(prefix="/api/users", dependencies=[Depends(require_admin)])


def find_user(user_id: str, db: Session = Depends(get_db)) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(404, "User not found")
    return user


@router.get("", response_model=list[UserOut])
def list_users(db: Session = Depends(get_db)):
    return db.scalars(select(User).order_by(User.email)).all()


@router.post("", response_model=UserOut, status_code=201)
def create_user(body: CreateUserRequest, db: Session = Depends(get_db)):
    user = User(
        id=f"usr-{uuid.uuid4().hex}",  # random, so a deleted user's id is never reused
        email=body.email,
        role=body.role,
        password_hash=hash_password(body.password),
        must_change_password=True,  # the admin knows this password, so it is temporary
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:  # the unique constraint also covers two simultaneous requests
        raise HTTPException(400, "A user with this email already exists")
    return user


@router.patch("/{user_id}", response_model=UserOut)
def update_user(
    body: UpdateUserRequest,
    user: User = Depends(find_user),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if user.id == admin.id:
        # Keeps at least one working admin account.
        raise HTTPException(400, "You cannot change your own role or status")
    if body.status and body.status != user.status:
        user.token_version += 1  # re-enabling must not revive old tokens
        user.status = body.status
    if body.role:
        user.role = body.role
    db.commit()
    return user


@router.post("/{user_id}/reset-password", response_model=UserOut)
def reset_password(
    user: User = Depends(find_user),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if user.id == admin.id:
        # This would only lock the admin who is asking out of their own session.
        raise HTTPException(400, "You cannot reset your own password")
    # The admin never sets or sees a password: the user chooses a new one at their next sign-in.
    user.must_change_password = True
    user.token_version += 1  # ends every earlier session
    db.commit()
    log.warning("password reset: admin=%s user=%s", admin.id, user.id)
    return user


@router.delete("/{user_id}")
def delete_user(
    user: User = Depends(find_user),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if user.id == admin.id:
        raise HTTPException(400, "You cannot delete your own account")
    db.delete(user)
    db.commit()
    return {"message": "User deleted"}
