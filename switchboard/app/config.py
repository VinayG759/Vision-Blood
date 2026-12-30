from dataclasses import dataclass, field
import os

PLACES = ("lakeside", "northgate", "eastside", "riverside", "hilltop", "register")


@dataclass(frozen=True)
class Settings:
    """Everything that changes between the laptop and the live server."""

    site_origins: list[str] = field(default_factory=list)
    max_rooms: int = 500
    max_sockets: int = 10
    max_requests: int = 50
    room_idle_seconds: int = 3 * 3600
    calls_per_ip_hour: int = 120  # of each: new rooms, voice relays, reports to the register
    otari_api_key: str = field(default="", repr=False)
    otari_url: str = "https://api.otari.ai/api/v1"
    llm_model: str = ""
    llm_daily_calls: int = 3000
    llm_calls_per_ip_hour: int = 300
    llm_max_tokens: int = 600
    llm_max_body_kb: int = 128
    llm_second_after: float = 3.0  # seconds without a sign of an answer before a second copy is sent
    database_urls: dict[str, str] = field(default_factory=dict, repr=False)

    @classmethod
    def from_env(cls) -> "Settings":
        origins = os.environ.get("SITE_ORIGINS", ",".join(f"http://localhost:{p}" for p in range(8101, 8106)))
        numbers = ("llm_daily_calls", "llm_calls_per_ip_hour", "llm_max_tokens", "llm_max_body_kb")
        return cls(
            site_origins=[o.strip().rstrip("/") for o in origins.split(",") if o.strip()],
            otari_api_key=os.environ.get("OTARI_API_KEY", "").strip(),
            otari_url=os.environ.get("OTARI_URL", "").strip() or cls.otari_url,
            llm_model=os.environ.get("LLM_MODEL", "").strip(),
            database_urls={p: os.environ[f"DATABASE_URL_{p.upper()}"] for p in PLACES if os.environ.get(f"DATABASE_URL_{p.upper()}")},
            **{n: int(os.environ[n.upper()]) for n in numbers if os.environ.get(n.upper())},
        )
