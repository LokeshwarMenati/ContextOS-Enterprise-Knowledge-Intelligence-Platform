"""Environment-based application configuration using Pydantic Settings."""

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Application
    app_name: str = "ContextOS"
    app_env: str = "development"
    debug: bool = True
    secret_key: str = "dev-only-change-in-production-contextos-secret-key-2026"
    access_token_expire_minutes: int = 1440
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Storage
    database_url: str = f"sqlite:///{(PROJECT_ROOT / 'backend' / 'data' / 'contextos.db').as_posix()}"
    chroma_persist_dir: str = str(PROJECT_ROOT / "backend" / "data" / "chroma")
    chroma_collection_prefix: str = "contextos_ws_"
    raw_docs_dir: str = str(PROJECT_ROOT / "data" / "raw")
    upload_dir: str = str(PROJECT_ROOT / "data" / "uploads")
    eval_dataset_path: str = str(PROJECT_ROOT / "eval" / "datasets" / "finbase_eval_v1.json")
    eval_results_dir: str = str(PROJECT_ROOT / "eval" / "results")

    # Embeddings
    embedding_provider: str = "sentence_transformers"
    embedding_model: str = "all-MiniLM-L6-v2"
    embedding_batch_size: int = 32

    # Retrieval & Reranking
    retrieval_top_k: int = 15
    rerank_top_k: int = 6
    enable_reranker: bool = True
    reranker_model: str = "cross-encoder/ms-marco-MiniLM-L-6-v2"
    relevance_threshold: float = 0.22
    dedup_similarity_threshold: float = 0.90

    # Chunking
    chunk_size: int = 900
    chunk_overlap: int = 120

    # LLM Provider
    llm_provider: str = "extractive"
    llm_temperature: float = 0.1
    llm_max_TOKENS: int = 600
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.0-flash"
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"

    # Optional Google OAuth (public client ID for Google Identity Services)
    google_client_id: str = ""

    # Optional cache / distributed rate limiting
    redis_url: str = ""
    trusted_proxy_ips: str = ""
    rate_limit_auth_fail_closed: bool = False
    rate_limit_login_per_min: int = 10
    rate_limit_register_per_min: int = 5
    rate_limit_google_auth_per_min: int = 10
    rate_limit_chat_per_min: int = 30
    rate_limit_upload_per_min: int = 10
    rate_limit_analytics_per_min: int = 30
    rate_limit_demo_questions_per_min: int = 30
    rate_limit_demo_ask_per_min: int = 12

    # Seeded Demo Workspace & Admin
    default_workspace_slug: str = "finbase-support"
    default_workspace_name: str = "FinBase Customer Support"
    default_admin_email: str = "admin@finbase.local"
    default_admin_password: str = "ChangeMe123!"

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() in ("production", "prod")

    @property
    def llm_max_tokens(self) -> int:
        return self.llm_max_TOKENS

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    def validate_production_config(self) -> None:
        """Fail fast on insecure defaults when APP_ENV is production (never logs secret values)."""
        if not self.is_production:
            return

        errors: List[str] = []
        sk = (self.secret_key or "").strip()
        insecure_secret_markers = (
            "dev-only-",
            "change-this-",
            "change-me",
            "secret-key",
        )
        if not sk or len(sk) < 32 or any(m in sk.lower() for m in insecure_secret_markers):
            errors.append("SECRET_KEY must be a non-default random string of at least 32 characters.")

        if self.debug:
            errors.append("DEBUG must be false in production.")

        origins = self.cors_origin_list
        if not origins or any("*" in o for o in origins):
            errors.append("CORS_ORIGINS must list explicit origin URLs with no wildcards ('*').")

        admin_pw = (self.default_admin_password or "").strip()
        if len(admin_pw) < 12 or admin_pw.lower() in ("changeme123!", "password", "admin123", "admin"):
            errors.append("DEFAULT_ADMIN_PASSWORD must be changed to a strong password (>= 12 characters).")

        provider = (self.llm_provider or "").strip().lower()
        if provider == "gemini" and not (self.gemini_api_key or "").strip():
            errors.append("GEMINI_API_KEY is required when LLM_PROVIDER=gemini.")
        if provider == "openai" and not (self.openai_api_key or "").strip():
            errors.append("OPENAI_API_KEY is required when LLM_PROVIDER=openai.")

        if errors:
            joined = " ".join(f"[{e}]" for e in errors)
            raise ValueError(f"Invalid production configuration: {joined}")

    def ensure_dirs(self) -> None:
        for path_str in (
            self.chroma_persist_dir,
            self.upload_dir,
            self.eval_results_dir,
            str(Path(self.eval_dataset_path).parent),
        ):
            Path(path_str).mkdir(parents=True, exist_ok=True)
        if self.database_url.startswith("sqlite:///"):
            db_path = Path(self.database_url.replace("sqlite:///", "", 1))
            db_path.parent.mkdir(parents=True, exist_ok=True)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    settings = Settings()
    settings.ensure_dirs()
    return settings
