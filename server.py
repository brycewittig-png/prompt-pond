import asyncio
from contextlib import asynccontextmanager, suppress
from fastapi import FastAPI, APIRouter, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List
import uuid
from datetime import datetime


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# Configure logging early so startup messages below are captured
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# MongoDB connection
from lib.db import client, db, ensure_indexes

# PromptPond routers - each exposes its own APIRouter, folded into api_router below
from routers import board, chat, collab, gateway, notion, ollama, settings, slack
from routers import models as models_router
from routers import system as system_router


# Startup runs before the yield, shutdown after it. Add your own setup/teardown here.
@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.index_task = asyncio.create_task(ensure_indexes())  # background: a big index build must not block boot
    yield
    app.state.index_task.cancel()  # stop a build still running before its client closes
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()


# Create the main app without a prefix
app = FastAPI(lifespan=lifespan)

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")


# Define Models
class StatusCheck(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    client_name: str
    timestamp: datetime = Field(default_factory=datetime.utcnow)

class StatusCheckCreate(BaseModel):
    client_name: str

# Add your routes to the router instead of directly to app
@api_router.get("/")
async def root():
    return {"message": "Hello World"}

@api_router.get("/health")
async def health():
    # Point Render's "Health Check Path" at /api/health
    return {"status": "ok"}

@api_router.post("/status", response_model=StatusCheck)
async def create_status_check(input: StatusCheckCreate):
    status_dict = input.model_dump()
    status_obj = StatusCheck(**status_dict)
    _ = await db.status_checks.insert_one(status_obj.model_dump())
    return status_obj

@api_router.get("/status", response_model=List[StatusCheck])
async def get_status_checks():
    status_checks = await db.status_checks.find().to_list(1000)
    return [StatusCheck(**status_check) for status_check in status_checks]


# PromptPond
api_router.include_router(models_router.router)
api_router.include_router(chat.router)
api_router.include_router(collab.router)
api_router.include_router(board.router)
api_router.include_router(gateway.router)
api_router.include_router(notion.router)
api_router.include_router(ollama.router)
api_router.include_router(settings.router)
api_router.include_router(slack.router)
api_router.include_router(system_router.router)

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Frontend (built React/Vite app) - served from the same service as the API
# ---------------------------------------------------------------------------
def _find_frontend_dist() -> Path | None:
    """Locate the built frontend. Override with FRONTEND_DIST if needed."""
    configured = os.environ.get("FRONTEND_DIST")
    candidates = [Path(configured)] if configured else []
    candidates += [
        ROOT_DIR.parent / "frontend" / "dist",   # Vite default
        ROOT_DIR.parent / "frontend" / "build",  # CRA-style output
        ROOT_DIR / "dist",
    ]
    for candidate in candidates:
        if (candidate / "index.html").is_file():
            return candidate.resolve()
    return None


class ImmutableStaticFiles(StaticFiles):
    """Vite fingerprints everything in /assets, so it can be cached forever."""

    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response


FRONTEND_DIST = _find_frontend_dist()

if FRONTEND_DIST is None:
    logger.warning(
        "No built frontend found - serving the API only. "
        "Run `npm run build` in /frontend or set FRONTEND_DIST."
    )
else:
    logger.info("Serving frontend from %s", FRONTEND_DIST)

    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", ImmutableStaticFiles(directory=assets_dir), name="assets")

    index_file = FRONTEND_DIST / "index.html"
    no_cache = {"Cache-Control": "no-cache"}

    # Registered last so it never shadows /api routes. Serves real files
    # (favicon, robots.txt, ...) and falls back to index.html for client-side routes.
    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_frontend(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not Found")

        candidate = (FRONTEND_DIST / full_path).resolve()
        if full_path and candidate.is_file() and candidate.is_relative_to(FRONTEND_DIST):
            return FileResponse(candidate)

        return FileResponse(index_file, headers=no_cache)