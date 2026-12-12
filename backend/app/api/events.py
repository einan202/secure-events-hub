"""Events. Admins see everything; everyone else only their own. Viewers see no IP addresses.

The list can be filtered and paged with optional parameters. It stays a plain array, as the contract shows,
and the number of matching events is in the X-Total-Count header.
"""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.db import get_db
from ..models import Event, User
from ..schemas import EventOut
from ..services.ip_masking import without_ips
from .deps import get_current_user

router = APIRouter(prefix="/api/events")
IP_ROLES = {"admin", "analyst"}  # roles allowed to see IP addresses
MAX_PAGE_SIZE = 100


def visible_to(user: User):
    query = select(Event).order_by(Event.id)
    return query if user.role == "admin" else query.where(Event.user_id == user.id)


def public(event: Event, role: str) -> EventOut:
    show_ips = role in IP_ROLES
    text = (lambda value: value) if show_ips else without_ips
    # Left unset, not null, so the fields are absent from a viewer's response.
    addresses = {"assetIp": event.asset_ip, "sourceIp": event.source_ip} if show_ips else {}
    return EventOut(
        id=event.id,
        timestamp=event.timestamp,
        severity=event.severity,
        title=text(event.title),
        description=text(event.description),
        assetHostname=text(event.asset_hostname),
        tags=[text(tag) for tag in event.tags],
        userId=event.user_id,
        **addresses,
    )


def matches(event: EventOut, severity: str | None, search: str | None) -> bool:
    if severity and event.severity != severity:
        return False
    needle = (search or "").lower()
    return not needle or any(needle in text.lower() for text in (event.title, event.description, event.assetHostname))


@router.get("", response_model=list[EventOut], response_model_exclude_unset=True)
def list_events(
    response: Response,
    severity: Literal["HIGH", "MEDIUM", "LOW"] | None = None,
    search: str | None = Query(None, max_length=100),
    limit: int | None = Query(None, ge=1, le=MAX_PAGE_SIZE),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # Filtering runs on what this role may see, after IP addresses are removed. Searching the stored text
    # would let a viewer find an event by an address they are not allowed to see.
    shown = (public(event, user.role) for event in db.scalars(visible_to(user)))
    events = [event for event in shown if matches(event, severity, search)]
    response.headers["X-Total-Count"] = str(len(events))
    return events[offset:] if limit is None else events[offset : offset + limit]


@router.get("/{event_id}", response_model=EventOut, response_model_exclude_unset=True)
def get_event(event_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    # Same 404 for "missing" and "not yours", so ids cannot be probed.
    event = db.scalar(visible_to(user).where(Event.id == event_id))
    if event is None:
        raise HTTPException(404, "Event not found")
    return public(event, user.role)
