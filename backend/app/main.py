import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from .api import auth, events, users
from .core.config import get_settings
from .core.logging_config import setup_logging
from .core.request_logging import request_logging

log = logging.getLogger("penguwave")


def error(status: int, message: str, headers=None) -> JSONResponse:
    return JSONResponse({"error": message}, status_code=status, headers=headers)


def create_app() -> FastAPI:
    settings = get_settings()
    setup_logging(settings.log_level, settings.log_format)
    docs = settings.enable_docs
    log.info(
        "api configured",
        extra={
            "docs_enabled": docs,
            "log_level": settings.log_level,
            "log_format": settings.log_format,
            "token_minutes": settings.token_minutes,
        },
    )
    app = FastAPI(
        title="PenguWave API",
        docs_url="/docs" if docs else None,
        redoc_url="/redoc" if docs else None,
        openapi_url="/openapi.json" if docs else None,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
        expose_headers=["X-Total-Count"],  # lets the page read the number of events, not just one page
    )

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Cache-Control"] = "no-store"  # responses hold tokens and security data
        if not docs:  # the interactive docs need scripts from a CDN
            response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
        return response

    # Added last, so it is outermost: the request id exists for everything inside it.
    app.middleware("http")(request_logging)

    @app.exception_handler(HTTPException)
    def http_error(_: Request, exc: HTTPException):
        return error(exc.status_code, exc.detail, exc.headers)

    @app.exception_handler(RequestValidationError)
    def validation_error(_: Request, exc: RequestValidationError):
        # Field name and reason only: the rejected value may be a password.
        first = exc.errors()[0]
        field = ".".join(str(part) for part in first["loc"][1:] if isinstance(part, str))
        message = first["msg"].removeprefix("Value error, ")
        # Our own checks already read as sentences; the others need the field name.
        if first["type"] == "value_error" or not field:
            return error(400, message)
        return error(400, f"{field}: {message}")

    @app.exception_handler(Exception)
    def unexpected_error(_: Request, exc: Exception):
        # The traceback is logged by the request logging middleware, which knows the request id.
        return error(500, "Server error")

    @app.get("/api/health")
    def health():
        return {"status": "ok"}

    app.include_router(auth.router)
    app.include_router(users.router)
    app.include_router(events.router)
    return app


app = create_app()
