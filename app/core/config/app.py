from pydantic import Field

from app.core.config.base import BaseConfig


class AppConfig(BaseConfig):
    PROJECT_NAME: str = "Pallet Logistics System"
    HOST: str = "0.0.0.0"
    PORT: int = 8000
    DEBUG: bool = False
    # Same-origin by default (frontend is served by this app).
    CORS_ORIGINS: list[str] = ["http://localhost:8000", "http://127.0.0.1:8000"]
    # DB session timezone so now() defaults are stored in local wall-clock time.
    TIMEZONE: str = "Europe/Warsaw"
    # A copy that is not production (e.g. "TEST"): a red strip with this text
    # on every page and in the tab title. Empty in production.
    ENV_BANNER: str = ""