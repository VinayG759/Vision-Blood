from dataclasses import dataclass, field
import os


@dataclass(frozen=True)
class Settings:
    """Everything that changes between the laptop and the live server."""

    site_origins: list[str] = field(default_factory=list)
    max_rooms: int = 500
    max_sockets: int = 10
    max_requests: int = 50
    room_idle_seconds: int = 3 * 3600

    @classmethod
    def from_env(cls) -> "Settings":
        origins = os.environ.get("SITE_ORIGINS", ",".join(f"http://localhost:{p}" for p in range(8101, 8106)))
        return cls(site_origins=[o.strip().rstrip("/") for o in origins.split(",") if o.strip()])
