"""Process settings, read once from the environment and validated at start.

Names match the Compose file (docs/22-infrastructure-devops.md section 4.1). Nothing here reads a
file: local development passes values with `uv run --env-file .env`. Connection strings are
`SecretStr`, and validation errors never echo the rejected value.
"""

from __future__ import annotations

import base64
import re
import sys
from pathlib import Path
from typing import Literal, Self
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, ValidationError, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError

LogLevel = Literal["debug", "info", "warning", "error", "critical"]

TOTP_KEY_BYTES = 32
SECRETS_KEY_BYTES = 32
GOOGLE_CALLBACK_PATH = "/api/v1/oauth/google/callback"
# Google accepts a plain-http redirect only for the machine's own loopback.
_LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
MIN_HEALTH_TOKEN_LENGTH = 24
# Good enough for the console sender. A real provider refuses it, so it is refused at start.
DEFAULT_EMAIL_FROM = "checknext.io <no-reply@localhost>"
_DEFAULT_PORTS = {"https": 443, "http": 80}
_POSTGRES_SCHEMES = ("postgresql+asyncpg://", "postgresql://", "postgres://")
_EMAIL_FROM_PATTERN = re.compile(r"[^\r\n<>]*<[^\s<>@]+@[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+")
_TIMEOUT_PATTERN = re.compile(r"[1-9][0-9]{0,8}(ms|s|min)", re.ASCII)


def _plain(value: str | SecretStr | object) -> str:
    return value.get_secret_value() if isinstance(value, SecretStr) else str(value)


def _strip_scheme(database_url: str) -> str:
    for scheme in _POSTGRES_SCHEMES:
        if database_url.startswith(scheme):
            return database_url[len(scheme) :]
    raise ValueError("must be a postgresql:// URL")


def to_sqlalchemy_url(database_url: str) -> str:
    """The URL with the asyncpg driver, which is the only driver the application uses."""
    return "postgresql+asyncpg://" + _strip_scheme(database_url)


def to_asyncpg_dsn(database_url: str) -> str:
    """The URL in the plain form asyncpg itself accepts."""
    return "postgresql://" + _strip_scheme(database_url)


def _validate_database_url(value: SecretStr) -> SecretStr:
    try:
        url = make_url(to_sqlalchemy_url(value.get_secret_value()))
    except (ArgumentError, ValueError):
        raise ValueError("must be postgresql://user:password@host[:port]/database") from None
    if not url.host or "@" in url.host or not url.database:
        raise ValueError("must name a host and a database; percent-encode @ in the password")
    if url.query:
        raise ValueError("must not carry query parameters; connection options are set in code")
    return value


def _is_local_origin(origin: str) -> bool:
    """Whether the origin is this machine or a name reserved for testing (RFC 6761)."""
    host = urlsplit(origin).hostname or ""
    return host in ("localhost", "127.0.0.1", "::1") or host.endswith((".localhost", ".test"))


def _validate_origin(value: str) -> str:
    parts = urlsplit(value.strip())
    try:
        port = parts.port
    except ValueError:
        raise ValueError("has an invalid port") from None
    if parts.scheme not in ("https", "http") or not parts.hostname:
        raise ValueError("must be https://host or http://host")
    if parts.username or parts.password or parts.path not in ("", "/") or parts.query:
        raise ValueError("must be scheme and host only: no credentials, path or query")
    if parts.fragment:
        raise ValueError("must be scheme and host only: no fragment")
    # urlsplit strips the brackets of an IPv6 literal; an origin needs them back.
    host = f"[{parts.hostname}]" if ":" in parts.hostname else parts.hostname
    # Browsers leave the default port out of the Origin header, so it is left out here too.
    if port == _DEFAULT_PORTS[parts.scheme]:
        port = None
    return f"{parts.scheme}://{host}" + (f":{port}" if port else "")


def google_redirect_uri(app_origin: str) -> str:
    """Where Google sends the person back: `{app_origin}/api/v1/oauth/google/callback`.

    The address must be registered with the OAuth client byte for byte, so it is built from the
    validated origin and nothing else. It is https, except on the machine's own loopback.
    """
    parts = urlsplit(app_origin)
    if parts.scheme != "https" and not (
        parts.scheme == "http" and (parts.hostname or "") in _LOOPBACK_HOSTS
    ):
        raise ValueError("the Google redirect address must be https, or http on localhost")
    return app_origin + GOOGLE_CALLBACK_PATH


class _DatabaseSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=None, extra="ignore", frozen=True, hide_input_in_errors=True
    )

    release_sha: str = "dev"
    log_level: LogLevel = "info"
    database_url: SecretStr

    _check_database_url = field_validator("database_url")(_validate_database_url)

    @property
    def sqlalchemy_url(self) -> str:
        return to_sqlalchemy_url(self.database_url.get_secret_value())

    @property
    def asyncpg_dsn(self) -> str:
        return to_asyncpg_dsn(self.database_url.get_secret_value())


class MigratorSettings(_DatabaseSettings):
    """All the migrator container is given: a database URL (docs/22 section 4.1)."""


class Settings(_DatabaseSettings):
    process_role: Literal["api", "worker", "migrator", "cli"] = "api"
    app_env: Literal["local", "test", "production"] = "local"
    app_origin: str
    db_pool_size: int = Field(default=10, ge=1, le=50)
    db_statement_timeout: str = "15s"
    redis_url: SecretStr
    sentry_dsn: SecretStr | None = None
    # `invited`: an account can be created only with a pending invitation. `open`: anyone can.
    registration: Literal["invited", "open"] = "invited"
    # base64 of 32 random bytes. Encrypts TOTP secrets at rest; only the api process needs it.
    totp_encryption_key: SecretStr | None = None
    # base64 of 32 random bytes: the key that wraps the data key of every stored credential
    # (docs/24-security.md section 5.2; Google refresh tokens first). Version 1 of the key; the
    # api and the worker both need it. Never change it while secrets exist.
    secrets_encryption_key: SecretStr | None = None
    # The "idraft web app" OAuth client of the Google Cloud project, both or neither. Without
    # them the connect routes answer `integration_not_configured` and nothing else changes.
    google_oauth_client_id: SecretStr | None = None
    google_oauth_client_secret: SecretStr | None = None
    email_provider: Literal["console", "resend", "brevo"] = "console"
    email_api_key: SecretStr | None = None
    email_from: str = DEFAULT_EMAIL_FROM
    breached_password_check: bool = True
    # The worker only. How many handlers of each queue run at once (docs/22 section 4.4).
    collect_concurrency: int = Field(default=8, ge=1, le=64)
    process_concurrency: int = Field(default=4, ge=1, le=32)
    # The worker touches this file while it is healthy; the container healthcheck reads its age.
    heartbeat_file: Path | None = None
    # The worker, and the API for AI answer screenshots. DataForSEO's API login, both or neither:
    # without them the provider is not registered and nothing is sent to it.
    dataforseo_login: SecretStr | None = None
    dataforseo_password: SecretStr | None = None
    # The worker only. The raw payload bucket (docs/23 section 9): R2's S3 endpoint,
    # https://<account id>.r2.cloudflarestorage.com, and a token scoped to the bucket. All
    # three or none: without them nothing is fetched, since a result is kept only once stored.
    r2_raw_endpoint: str | None = None
    r2_raw_bucket: str = Field(default="seo-raw", pattern=r"^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$")
    r2_raw_access_key_id: SecretStr | None = None
    r2_raw_secret_access_key: SecretStr | None = None
    # Resolve submissions of unknown outcome by asking the provider which tasks it holds. Off
    # until spike S-01 confirms that DataForSEO's task list returns our tags.
    resolve_unknown_submissions: bool = False
    # The worker only. Site crawls for the internal link tracker: the crawl tick, which posts
    # queued crawls (paid when posted), starts the weekly crawls and reads finished ones, and its
    # ingest job. Off until the On-Page adapter is checked against the real API and its cost
    # estimate against the invoice: with it off nothing is registered, so nothing is queued,
    # posted or ingested.
    crawls_enabled: bool = False
    # Site footprint reads (LLM Mentions, paid per call): the monthly tick queues and posts them,
    # and the API queues a manual read. Off, nothing is queued, posted or spent, whatever else is
    # configured. On by default since 2026-12-03 (owner): a read still needs the project's own
    # `site_footprint.enabled` (off by default), the budget headroom and a confirmed estimate.
    footprint_enabled: bool = True
    # Bing rank tracking (Bing design, phase 2). Off: the API refuses a Bing tracked keyword, a
    # Bing project default and Check now on Bing, and the worker plans no Bing check, whatever
    # rows exist. The owner turns it on after the measured per-keyword cost quote; the ops
    # session sets `BING_ENABLED=true` for the API and the worker.
    bing_enabled: bool = False
    # Names this installation in every task it sends a provider. Two installations sharing a
    # provider account (production and a restore rehearsal, say) then never take each other's
    # answers. Production is `prod`; a copy of its database must be started with another.
    installation_id: str = Field(default="local", pattern=r"^[a-z0-9]{1,16}$")
    # The API only. The bearer token of `GET /api/internal/health`, the full health report. Without
    # it the route does not exist (404), so a deployment that sets none exposes nothing.
    health_token: SecretStr | None = Field(default=None)

    @field_validator("heartbeat_file", "r2_raw_endpoint", mode="before")
    @classmethod
    def _empty_is_unset(cls, value: object) -> object:
        # An empty variable is "not set". As a path it would be the working directory.
        return None if value == "" else value

    @field_validator("health_token")
    @classmethod
    def _health_token_is_long_enough(cls, value: SecretStr | None) -> SecretStr | None:
        if value is None or value.get_secret_value() == "":
            return None
        if len(value.get_secret_value()) < MIN_HEALTH_TOKEN_LENGTH:
            raise ValueError(f"health_token must be at least {MIN_HEALTH_TOKEN_LENGTH} characters")
        return value

    @field_validator(
        "dataforseo_login",
        "dataforseo_password",
        "r2_raw_access_key_id",
        "r2_raw_secret_access_key",
        "google_oauth_client_id",
        "google_oauth_client_secret",
    )
    @classmethod
    def _empty_credential_is_none(cls, value: SecretStr | None) -> SecretStr | None:
        # Stripped: a value read from a secrets file usually ends with a newline, and a
        # password that keeps it is refused by the provider as a wrong one.
        text = "" if value is None else value.get_secret_value().strip()
        return SecretStr(text) if text else None

    @field_validator("r2_raw_endpoint")
    @classmethod
    def _validate_r2_endpoint(cls, value: str | None) -> str | None:
        # The rules of an origin: scheme, host and port only. Credentials in the URL would be
        # kept in a plain string and shown wherever the settings are.
        return None if value is None else _validate_origin(value)

    @property
    def dataforseo_credentials(self) -> tuple[str, str] | None:
        if self.dataforseo_login is None or self.dataforseo_password is None:
            return None
        return (
            self.dataforseo_login.get_secret_value(),
            self.dataforseo_password.get_secret_value(),
        )

    @property
    def raw_storage_configured(self) -> bool:
        return self.r2_raw_endpoint is not None

    _check_origin = field_validator("app_origin")(_validate_origin)

    @field_validator("redis_url")
    @classmethod
    def _validate_redis_url(cls, value: SecretStr) -> SecretStr:
        parts = urlsplit(value.get_secret_value())
        if parts.scheme not in ("redis", "rediss") or not parts.hostname:
            raise ValueError("must be redis://[user:password@]host[:port][/db]")
        return value

    @field_validator("db_statement_timeout")
    @classmethod
    def _validate_timeout(cls, value: str) -> str:
        if not _TIMEOUT_PATTERN.fullmatch(value):
            raise ValueError("must be a duration such as 500ms, 15s or 2min")
        return value

    @field_validator("sentry_dsn", "email_api_key")
    @classmethod
    def _empty_secret_is_none(cls, value: SecretStr | None) -> SecretStr | None:
        return value if value is not None and value.get_secret_value() else None

    @field_validator("totp_encryption_key")
    @classmethod
    def _validate_totp_key(cls, value: SecretStr | None) -> SecretStr | None:
        if value is None:
            return None
        # Stripped: a key read from a secrets file usually ends with a newline.
        text = value.get_secret_value().strip()
        try:
            key = base64.b64decode(text, validate=True)
        except ValueError:
            key = b""
        if len(key) != TOTP_KEY_BYTES:
            raise ValueError("must be 32 random bytes, base64 encoded")
        return SecretStr(text)

    @field_validator("secrets_encryption_key", mode="before")
    @classmethod
    def _validate_secrets_key(cls, value: object) -> object:
        # An empty variable is "not set"; Compose passes one when the host has not set it.
        if value is None or (isinstance(value, str | SecretStr) and not _plain(value).strip()):
            return None
        # Stripped: a key read from a secrets file usually ends with a newline.
        text = _plain(value).strip()
        try:
            key = base64.b64decode(text, validate=True)
        except ValueError:
            key = b""
        if len(key) != SECRETS_KEY_BYTES:
            raise ValueError("must be 32 random bytes, base64 encoded")
        return SecretStr(text)

    @field_validator("email_from")
    @classmethod
    def _validate_email_from(cls, value: str) -> str:
        if not _EMAIL_FROM_PATTERN.fullmatch(value):
            raise ValueError("must be an address, or a name followed by <address>, on one line")
        return value

    @property
    def totp_key(self) -> bytes:
        """The decoded key. Only the api process has one."""
        if self.totp_encryption_key is None:
            raise RuntimeError("this process has no TOTP encryption key")
        return base64.b64decode(self.totp_encryption_key.get_secret_value(), validate=True)

    @property
    def secrets_key(self) -> bytes:
        """The decoded key of version 1. Raises when this process has none."""
        if self.secrets_encryption_key is None:
            raise RuntimeError("this process has no secrets encryption key")
        return base64.b64decode(self.secrets_encryption_key.get_secret_value(), validate=True)

    @property
    def google_oauth_configured(self) -> bool:
        return self.google_oauth_client_id is not None

    @property
    def google_callback_uri(self) -> str:
        return google_redirect_uri(self.app_origin)

    @model_validator(mode="after")
    def _credentials_can_be_stored(self) -> Self:
        if (self.google_oauth_client_id is None) != (self.google_oauth_client_secret is None):
            raise ValueError(
                "GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET are set together or not "
                "at all"
            )
        if self.secrets_encryption_key is None:
            if self.app_env == "production" and self.process_role in ("api", "worker"):
                raise ValueError("SECRETS_ENCRYPTION_KEY is required when APP_ENV is production")
            if self.google_oauth_configured:
                raise ValueError("SECRETS_ENCRYPTION_KEY is required when Google OAuth is set")
        if self.google_oauth_configured:
            # Fail at start, not at the first person who tries to connect.
            _ = self.google_callback_uri
        return self

    @model_validator(mode="after")
    def _production_is_served_over_https(self) -> Self:
        if self.app_env == "production" and not self.app_origin.startswith("https://"):
            raise ValueError("APP_ORIGIN must be https:// when APP_ENV is production")
        return self

    @model_validator(mode="after")
    def _the_api_can_run_auth(self) -> Self:
        if self.process_role == "api" and self.totp_encryption_key is None:
            raise ValueError("TOTP_ENCRYPTION_KEY is required for the api process")
        if self.email_provider in ("resend", "brevo") and self.email_api_key is None:
            raise ValueError(
                f"EMAIL_API_KEY is required when EMAIL_PROVIDER is {self.email_provider}"
            )
        if self.email_provider in ("resend", "brevo") and self.email_from == DEFAULT_EMAIL_FROM:
            raise ValueError(
                "EMAIL_FROM must be a sender on your domain when EMAIL_PROVIDER is "
                f"{self.email_provider}"
            )
        # Only the api sends mail so far. The console sender prints tokens, so it is for a local
        # origin only. The origin is checked as well as APP_ENV, so a host that forgot to set
        # APP_ENV still cannot start with it.
        if self.process_role == "api" and self.email_provider == "console":
            if self.app_env == "production":
                raise ValueError("EMAIL_PROVIDER must not be console when APP_ENV is production")
            if self.app_env != "test" and not _is_local_origin(self.app_origin):
                raise ValueError("EMAIL_PROVIDER must not be console unless APP_ORIGIN is local")
        return self

    @model_validator(mode="after")
    def _providers_are_configured_whole(self) -> Self:
        if (self.dataforseo_login is None) != (self.dataforseo_password is None):
            raise ValueError(
                "DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD are set together or not at all"
            )
        r2 = (self.r2_raw_endpoint, self.r2_raw_access_key_id, self.r2_raw_secret_access_key)
        if any(part is not None for part in r2) and any(part is None for part in r2):
            raise ValueError(
                "R2_RAW_ENDPOINT, R2_RAW_ACCESS_KEY_ID and R2_RAW_SECRET_ACCESS_KEY are set "
                "together or not at all"
            )
        # Credentials for the bucket go over TLS, except to a store on this machine.
        if (
            self.r2_raw_endpoint is not None
            and self.r2_raw_endpoint.startswith("http://")
            and (self.app_env == "production" or not _is_local_origin(self.r2_raw_endpoint))
        ):
            raise ValueError("R2_RAW_ENDPOINT must be https:// unless it is on this machine")
        # A task sent is paid for; without the bucket its result could never be kept. Only the
        # worker sends tasks, so the api may start from the same env file without a bucket.
        if (
            self.process_role == "worker"
            and self.dataforseo_login is not None
            and self.r2_raw_endpoint is None
        ):
            raise ValueError("DATAFORSEO_LOGIN needs R2_RAW_ENDPOINT: results are kept in R2")
        # The installation is in every task's tag, so two installations on one account never
        # take each other's results. A server that spends money names it; a copy started with
        # production's env (a restore rehearsal) must name another one, not fall back quietly.
        if (
            self.app_env == "production"
            and self.dataforseo_login is not None
            and "installation_id" not in self.model_fields_set
        ):
            raise ValueError("INSTALLATION_ID must be set when DATAFORSEO_LOGIN is, in production")
        return self


def _exit_with_field_names(error: ValidationError) -> SystemExit:
    """A message that names variables and never values, written to stderr."""
    lines = [
        f"  {str(item['loc'][0]).upper() if item['loc'] else 'SETTINGS'}: {item['msg']}"
        for item in error.errors(include_input=False, include_context=False)
    ]
    sys.stderr.write("Invalid configuration:\n" + "\n".join(lines) + "\n")
    return SystemExit(2)


def load_settings() -> Settings:
    """Build Settings, or stop the process naming the variables that are wrong."""
    try:
        return Settings()
    except ValidationError as error:
        raise _exit_with_field_names(error) from None


def load_migrator_settings() -> MigratorSettings:
    try:
        return MigratorSettings()
    except ValidationError as error:
        raise _exit_with_field_names(error) from None
