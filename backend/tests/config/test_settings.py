from pathlib import Path

import pytest
from pydantic import ValidationError

from idraft.config.settings import (
    MigratorSettings,
    Settings,
    google_redirect_uri,
    load_migrator_settings,
    load_settings,
    to_asyncpg_dsn,
    to_sqlalchemy_url,
)

TOTP_KEY = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="  # bytes 0 to 31
SECRETS_KEY = "ICEiIyQlJicoKSorLC0uLzAxMjM0NTY3ODk6Ozw9Pj8="  # bytes 32 to 63
BASE_ENV = {
    "APP_ORIGIN": "https://app.example.com",
    "DATABASE_URL": "postgresql://app_api:pw@postgres:5432/idraft",
    "REDIS_URL": "redis://app:pw@redis:6379/0",
    "TOTP_ENCRYPTION_KEY": TOTP_KEY,
    "SECRETS_ENCRYPTION_KEY": SECRETS_KEY,
    "EMAIL_PROVIDER": "resend",
    "EMAIL_API_KEY": "re_123",
    "EMAIL_FROM": "checknext.io <login@mail.example.com>",
}
# What a developer's machine has: a local origin and no email provider.
LOCAL_ENV = {
    "APP_ORIGIN": "http://localhost:3000",
    "DATABASE_URL": BASE_ENV["DATABASE_URL"],
    "REDIS_URL": BASE_ENV["REDIS_URL"],
    "TOTP_ENCRYPTION_KEY": TOTP_KEY,
    "SECRETS_ENCRYPTION_KEY": SECRETS_KEY,
}


def _set(monkeypatch: pytest.MonkeyPatch, env: dict[str, str]) -> None:
    for name, value in env.items():
        monkeypatch.setenv(name, value)


def test_loads_required_values_and_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(monkeypatch, LOCAL_ENV)
    settings = Settings()
    assert settings.app_origin == "http://localhost:3000"
    assert settings.process_role == "api"
    assert settings.release_sha == "dev"
    assert settings.app_env == "local"
    assert settings.log_level == "info"
    assert settings.db_pool_size == 10
    assert settings.db_statement_timeout == "15s"
    assert settings.sentry_dsn is None
    assert settings.registration == "invited"
    assert settings.email_provider == "console"
    assert settings.email_api_key is None
    assert settings.email_from == "checknext.io <no-reply@localhost>"
    assert settings.breached_password_check is True
    assert settings.totp_key == bytes(range(32))


def test_the_worker_has_its_own_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(monkeypatch, BASE_ENV)
    defaults = Settings()
    assert (defaults.collect_concurrency, defaults.process_concurrency) == (8, 4)
    assert defaults.heartbeat_file is None

    _set(
        monkeypatch,
        {
            **BASE_ENV,
            "COLLECT_CONCURRENCY": "64",
            "PROCESS_CONCURRENCY": "32",
            "HEARTBEAT_FILE": "/tmp/heartbeat",
        },
    )
    settings = Settings()
    assert (settings.collect_concurrency, settings.process_concurrency) == (64, 32)
    assert settings.heartbeat_file == Path("/tmp/heartbeat")

    # An empty variable is "not set", not the directory the process runs in.
    _set(monkeypatch, {**BASE_ENV, "HEARTBEAT_FILE": ""})
    assert Settings().heartbeat_file is None


PROVIDERS_ENV = {
    "DATAFORSEO_LOGIN": "api@example.com",
    "DATAFORSEO_PASSWORD": "dfs-secret",
    "R2_RAW_ENDPOINT": "https://0123abcd.r2.cloudflarestorage.com/",
    "R2_RAW_ACCESS_KEY_ID": "r2-key",
    "R2_RAW_SECRET_ACCESS_KEY": "r2-secret",
}


def test_the_worker_reads_its_provider_and_bucket(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(monkeypatch, BASE_ENV)
    bare = Settings()
    assert (bare.dataforseo_credentials, bare.raw_storage_configured) == (None, False)
    assert (bare.r2_raw_bucket, bare.resolve_unknown_submissions) == ("seo-raw", False)
    # Site crawls spend money when posted: off unless asked for, even with credentials.
    assert bare.crawls_enabled is False
    # Footprint reads are paid but gated per project, so the installation flag is on by default.
    assert bare.footprint_enabled is True

    _set(monkeypatch, {**BASE_ENV, **PROVIDERS_ENV, "RESOLVE_UNKNOWN_SUBMISSIONS": "true"})
    settings = Settings()
    assert settings.crawls_enabled is False
    _set(monkeypatch, {**BASE_ENV, **PROVIDERS_ENV, "CRAWLS_ENABLED": "true"})
    assert Settings().crawls_enabled is True
    _set(monkeypatch, {**BASE_ENV, **PROVIDERS_ENV, "FOOTPRINT_ENABLED": "false"})
    assert Settings().footprint_enabled is False

    assert settings.dataforseo_credentials == ("api@example.com", "dfs-secret")
    assert settings.raw_storage_configured
    # The origin alone: a path would be taken for part of every key.
    assert settings.r2_raw_endpoint == "https://0123abcd.r2.cloudflarestorage.com"
    assert settings.resolve_unknown_submissions
    assert (bare.installation_id, settings.installation_id) == ("local", "local")
    for secret in ("dfs-secret", "r2-secret", "r2-key"):
        assert secret not in repr(settings)
        assert secret not in str(settings)


def test_bing_is_off_unless_set(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("BING_ENABLED", raising=False)
    _set(monkeypatch, BASE_ENV)
    assert Settings().bing_enabled is False
    _set(monkeypatch, {**BASE_ENV, "BING_ENABLED": "true"})
    assert Settings().bing_enabled is True


def test_credentials_read_from_a_secrets_file_lose_their_newline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Kept, the newline is part of the password, which the provider refuses."""
    _set(
        monkeypatch,
        {
            **BASE_ENV,
            **PROVIDERS_ENV,
            "DATAFORSEO_PASSWORD": "dfs-secret\n",
            "INSTALLATION_ID": "prod",
        },
    )
    settings = Settings()

    assert settings.dataforseo_credentials == ("api@example.com", "dfs-secret")
    assert settings.installation_id == "prod"


@pytest.mark.parametrize(
    "override",
    [
        {"DATAFORSEO_PASSWORD": ""},
        {"DATAFORSEO_LOGIN": "   "},
        {"R2_RAW_SECRET_ACCESS_KEY": ""},
        {"R2_RAW_ENDPOINT": "r2.example.com"},
        {"R2_RAW_ENDPOINT": "https://r2.example.com/seo-raw"},
        {"R2_RAW_ENDPOINT": "https://r2.example.com?bucket=x"},
        {"R2_RAW_ENDPOINT": "ftp://r2.example.com"},
        # Credentials in the URL would be shown wherever the settings are.
        {"R2_RAW_ENDPOINT": "https://AKID:topsecret@r2.example.com"},
        {"R2_RAW_ENDPOINT": "https://r2.example.com:99999"},
        {"R2_RAW_ENDPOINT": "https://r2.example.com:abc"},
        {"R2_RAW_BUCKET": "Seo_Raw"},
        # Plain http only to this machine, and never in production.
        {"R2_RAW_ENDPOINT": "http://r2.example.com"},
        {"R2_RAW_ENDPOINT": "http://127.0.0.1:9000", "APP_ENV": "production"},
        {"INSTALLATION_ID": "Prod"},
        {"INSTALLATION_ID": "a-very-long-installation-name"},
        {"INSTALLATION_ID": ""},
    ],
)
def test_a_provider_or_bucket_is_configured_whole_or_not_at_all(
    monkeypatch: pytest.MonkeyPatch, override: dict[str, str]
) -> None:
    _set(monkeypatch, {**BASE_ENV, **PROVIDERS_ENV, **override})
    with pytest.raises(ValidationError):
        Settings()


def test_a_worker_with_dataforseo_needs_the_bucket(monkeypatch: pytest.MonkeyPatch) -> None:
    """A task the worker sends is paid for; without the bucket its result could never be kept.
    The API sends no tasks, so it starts from the same env file without one."""
    no_bucket = {"R2_RAW_ENDPOINT": "", "R2_RAW_ACCESS_KEY_ID": "", "R2_RAW_SECRET_ACCESS_KEY": ""}
    _set(monkeypatch, {**BASE_ENV, **PROVIDERS_ENV, **no_bucket, "PROCESS_ROLE": "worker"})
    with pytest.raises(ValidationError, match="R2_RAW_ENDPOINT"):
        Settings()

    _set(monkeypatch, {**BASE_ENV, **PROVIDERS_ENV, **no_bucket, "PROCESS_ROLE": "api"})
    settings = Settings()
    assert settings.dataforseo_credentials == ("api@example.com", "dfs-secret")
    assert not settings.raw_storage_configured


def test_a_production_server_that_spends_money_names_its_installation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A copy started with production's env must not quietly tag its tasks `local`, nor
    quietly share production's tags."""
    production = {**BASE_ENV, **PROVIDERS_ENV, "APP_ENV": "production"}
    _set(monkeypatch, production)
    with pytest.raises(ValidationError, match="INSTALLATION_ID"):
        Settings()

    _set(monkeypatch, {**production, "INSTALLATION_ID": "prod"})
    assert Settings().installation_id == "prod"


def test_a_local_store_may_be_reached_over_plain_http_outside_production(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set(monkeypatch, {**BASE_ENV, **PROVIDERS_ENV, "R2_RAW_ENDPOINT": "http://127.0.0.1:9000"})
    assert Settings().r2_raw_endpoint == "http://127.0.0.1:9000"


def test_app_env_is_read_from_its_variable_only(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(monkeypatch, {**BASE_ENV, "APP_ENV": "production", "ENVIRONMENT": "local"})
    assert Settings().app_env == "production"


@pytest.mark.parametrize(
    ("origin", "expected"),
    [
        ("https://app.example.com/", "https://app.example.com"),
        ("https://APP.Example.com", "https://app.example.com"),
        ("http://localhost:3000", "http://localhost:3000"),
        ("http://[::1]:3000", "http://[::1]:3000"),
        ("https://app.example.com:443", "https://app.example.com"),
        ("http://localhost:80", "http://localhost"),
        ("https://app.example.com:8443", "https://app.example.com:8443"),
        ("http://app.example.com:443", "http://app.example.com:443"),
        ("https://[2001:DB8::1]", "https://[2001:db8::1]"),
        (" https://app.example.com ", "https://app.example.com"),
    ],
)
def test_app_origin_is_normalised_to_scheme_and_host(
    monkeypatch: pytest.MonkeyPatch, origin: str, expected: str
) -> None:
    _set(monkeypatch, {**BASE_ENV, "APP_ORIGIN": origin})
    assert Settings().app_origin == expected


def test_empty_sentry_dsn_means_disabled(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(monkeypatch, {**BASE_ENV, "SENTRY_DSN": ""})
    assert Settings().sentry_dsn is None


def test_connection_urls_are_exposed_per_driver(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(monkeypatch, BASE_ENV)
    settings = Settings()
    assert settings.sqlalchemy_url == "postgresql+asyncpg://app_api:pw@postgres:5432/idraft"
    assert settings.asyncpg_dsn == "postgresql://app_api:pw@postgres:5432/idraft"


@pytest.mark.parametrize(
    "url", ["postgresql://u:p@h/db", "postgres://u:p@h/db", "postgresql+asyncpg://u:p@h/db"]
)
def test_url_conversions(url: str) -> None:
    assert to_sqlalchemy_url(url) == "postgresql+asyncpg://u:p@h/db"
    assert to_asyncpg_dsn(url) == "postgresql://u:p@h/db"


def test_secrets_never_appear_in_repr_or_str(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(
        monkeypatch,
        {
            "APP_ORIGIN": "https://app.example.com",
            "DATABASE_URL": "postgresql://app_api:LEAK1@postgres/idraft",
            "REDIS_URL": "redis://app:LEAK2@redis:6379/0",
            "SENTRY_DSN": "https://LEAK3@o0.ingest.sentry.io/0",
            "TOTP_ENCRYPTION_KEY": "TEVBSzRMRUFLNExFQUs0TEVBSzRMRUFLNExFQUs0TEU=",
            "EMAIL_PROVIDER": "resend",
            "EMAIL_API_KEY": "re_LEAK5",
            "EMAIL_FROM": "checknext.io <login@mail.example.com>",
        },
    )
    settings = Settings()
    assert "LEAK" not in repr(settings)
    assert "LEAK" not in str(settings)
    assert "LEAK" not in settings.model_dump_json()
    assert "TEVBSz" not in repr(settings) + settings.model_dump_json()


@pytest.mark.parametrize(
    "override",
    [
        {"DATABASE_URL": "mysql://u:p@h/db"},
        {"DATABASE_URL": "postgresql+psycopg://u:p@h/db"},
        {"DATABASE_URL": "postgresql://"},
        {"DATABASE_URL": "postgresql://u:p@h"},
        {"DATABASE_URL": "postgresql://u:p@h:notaport/db"},
        {"DATABASE_URL": "postgresql://u:p@ss@h/db"},
        {"DATABASE_URL": "postgresql://u:p@h/db?sslmode=require"},
        {"REDIS_URL": "http://redis:6379"},
        {"REDIS_URL": "redis://"},
        {"APP_ORIGIN": "app.example.com"},
        {"APP_ORIGIN": "https://"},
        {"APP_ORIGIN": "https://app.example.com/some/path"},
        {"APP_ORIGIN": "https://user:pw@app.example.com"},
        {"APP_ORIGIN": "https://app.example.com?x=1"},
        {"APP_ORIGIN": "ftp://app.example.com"},
        {"APP_ORIGIN": "https://app.example.com:notaport"},
        {"APP_ORIGIN": "https://app.example.com#fragment"},
        {"DB_STATEMENT_TIMEOUT": "fast"},
        {"DB_STATEMENT_TIMEOUT": "1٣s"},
        {"DB_STATEMENT_TIMEOUT": "99999999999999999999s"},
        {"DB_POOL_SIZE": "0"},
        {"COLLECT_CONCURRENCY": "0"},
        {"COLLECT_CONCURRENCY": "65"},
        {"PROCESS_CONCURRENCY": "0"},
        {"PROCESS_CONCURRENCY": "33"},
        {"LOG_LEVEL": "verbose"},
        {"APP_ENV": "staging"},
        {"APP_ENV": "production", "APP_ORIGIN": "http://app.example.com"},
        {"REGISTRATION": "closed"},
        {"TOTP_ENCRYPTION_KEY": ""},
        {"TOTP_ENCRYPTION_KEY": "not base64 at all!"},
        {"TOTP_ENCRYPTION_KEY": "AAECAwQFBgcICQoLDA0ODw=="},
        {"TOTP_ENCRYPTION_KEY": "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gIQ=="},
        {"EMAIL_PROVIDER": "sendgrid"},
        {"EMAIL_API_KEY": ""},
        {"EMAIL_FROM": "checknext.io <no-reply@localhost>"},
        {"EMAIL_PROVIDER": "console"},
        {"EMAIL_FROM": "checknext.io"},
        {"EMAIL_FROM": "checknext.io <a@b.example>\r\nBcc: x@y.example"},
        {"APP_ENV": "production", "EMAIL_PROVIDER": "console"},
        {"BREACHED_PASSWORD_CHECK": "sometimes"},
    ],
)
def test_rejects_invalid_values(monkeypatch: pytest.MonkeyPatch, override: dict[str, str]) -> None:
    _set(monkeypatch, {**BASE_ENV, **override})
    with pytest.raises(ValidationError):
        Settings()


def test_validation_errors_never_echo_the_rejected_value(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(monkeypatch, {**BASE_ENV, "DATABASE_URL": "mysql://user:hunter2@h/db"})
    with pytest.raises(ValidationError) as error:
        Settings()
    assert "hunter2" not in str(error.value)


def test_a_percent_encoded_password_is_accepted(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(monkeypatch, {**BASE_ENV, "DATABASE_URL": "postgresql://u:p%40ss%25@h:5432/db"})
    assert Settings().asyncpg_dsn == "postgresql://u:p%40ss%25@h:5432/db"


def test_load_settings_exits_and_names_the_field_without_its_value(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    _set(monkeypatch, {**BASE_ENV, "DATABASE_URL": "mysql://user:hunter2@h/db"})
    with pytest.raises(SystemExit) as exit_info:
        load_settings()
    assert exit_info.value.code == 2
    err = capsys.readouterr().err
    assert "DATABASE_URL" in err
    assert "hunter2" not in err


def test_load_settings_reports_missing_variables(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    _set(monkeypatch, {"APP_ORIGIN": "https://app.example.com"})
    with pytest.raises(SystemExit):
        load_settings()
    err = capsys.readouterr().err
    assert "DATABASE_URL" in err
    assert "REDIS_URL" in err


def test_the_migrator_needs_only_a_database_url(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(monkeypatch, {"DATABASE_URL": BASE_ENV["DATABASE_URL"], "RELEASE_SHA": "abc123"})
    settings = load_migrator_settings()
    assert isinstance(settings, MigratorSettings)
    assert settings.asyncpg_dsn == BASE_ENV["DATABASE_URL"]
    assert settings.release_sha == "abc123"
    assert settings.log_level == "info"


def test_the_migrator_exits_without_a_database_url(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exit_info:
        load_migrator_settings()
    assert exit_info.value.code == 2
    assert "DATABASE_URL" in capsys.readouterr().err


def test_the_api_cannot_start_without_a_totp_key(monkeypatch: pytest.MonkeyPatch) -> None:
    env = {name: value for name, value in BASE_ENV.items() if name != "TOTP_ENCRYPTION_KEY"}
    _set(monkeypatch, env)
    with pytest.raises(ValidationError, match="TOTP_ENCRYPTION_KEY is required"):
        Settings()


@pytest.mark.parametrize("role", ["worker", "migrator", "cli"])
def test_other_processes_do_not_need_a_totp_key(monkeypatch: pytest.MonkeyPatch, role: str) -> None:
    env = {name: value for name, value in BASE_ENV.items() if name != "TOTP_ENCRYPTION_KEY"}
    _set(monkeypatch, {**env, "PROCESS_ROLE": role})
    settings = Settings()
    assert settings.totp_encryption_key is None
    with pytest.raises(RuntimeError, match="no TOTP encryption key"):
        _ = settings.totp_key


def test_a_rejected_totp_key_is_not_echoed(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(monkeypatch, {**BASE_ENV, "TOTP_ENCRYPTION_KEY": "c2hvcnQtc2VjcmV0LWtleQ=="})
    with pytest.raises(ValidationError) as error:
        Settings()
    assert "c2hvcnQt" not in str(error.value)
    assert "32 random bytes" in str(error.value)


def test_production_with_resend_is_accepted(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(
        monkeypatch,
        {
            **BASE_ENV,
            "APP_ENV": "production",
            "EMAIL_PROVIDER": "resend",
            "EMAIL_API_KEY": "re_123",
            "EMAIL_FROM": "checknext.io <login@mail.example.com>",
            "REGISTRATION": "open",
        },
    )
    settings = Settings()
    assert settings.email_provider == "resend"
    assert settings.registration == "open"


@pytest.mark.parametrize("key", [TOTP_KEY + "\n", f"  {TOTP_KEY}  ", TOTP_KEY + "\r\n"])
def test_whitespace_around_the_totp_key_is_ignored(
    monkeypatch: pytest.MonkeyPatch, key: str
) -> None:
    _set(monkeypatch, {**BASE_ENV, "TOTP_ENCRYPTION_KEY": key})
    assert Settings().totp_key == bytes(range(32))


def test_the_worker_may_run_in_production_without_an_email_provider(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    env = {**LOCAL_ENV, "APP_ORIGIN": "https://app.example.com"}
    _set(monkeypatch, {**env, "APP_ENV": "production", "PROCESS_ROLE": "worker"})
    assert Settings().email_provider == "console"


@pytest.mark.parametrize(
    "origin",
    [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://[::1]:3000",
        "http://app.localhost:3000",
        "https://idraft.test",
    ],
)
def test_the_console_sender_is_allowed_for_a_local_origin(
    monkeypatch: pytest.MonkeyPatch, origin: str
) -> None:
    _set(monkeypatch, {**LOCAL_ENV, "APP_ORIGIN": origin})
    assert Settings().email_provider == "console"


@pytest.mark.parametrize(
    "origin",
    ["https://app.example.com", "http://10.0.0.5:3000", "https://localhost.evil.example"],
)
def test_a_host_that_forgot_app_env_still_cannot_print_emails(
    monkeypatch: pytest.MonkeyPatch, origin: str
) -> None:
    _set(monkeypatch, {**LOCAL_ENV, "APP_ORIGIN": origin})
    with pytest.raises(ValidationError, match="unless APP_ORIGIN is local"):
        Settings()


def test_tests_may_use_the_console_sender_with_any_origin(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(monkeypatch, {**LOCAL_ENV, "APP_ORIGIN": "https://app.example.com", "APP_ENV": "test"})
    assert Settings().email_provider == "console"


GOOGLE_ENV = {
    "GOOGLE_OAUTH_CLIENT_ID": "fake-client-id",
    "GOOGLE_OAUTH_CLIENT_SECRET": "fake-secret",
}


def test_google_oauth_is_off_by_default_and_the_key_is_not_needed_locally(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    env = {name: value for name, value in LOCAL_ENV.items() if name != "SECRETS_ENCRYPTION_KEY"}
    _set(monkeypatch, env)
    settings = Settings()
    assert not settings.google_oauth_configured
    assert settings.google_oauth_client_id is None
    with pytest.raises(RuntimeError, match="no secrets encryption key"):
        _ = settings.secrets_key


def test_google_oauth_reads_its_pair_and_builds_the_callback_from_the_origin(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set(monkeypatch, {**BASE_ENV, **GOOGLE_ENV})
    settings = Settings()
    assert settings.google_oauth_configured
    assert settings.google_callback_uri == "https://app.example.com/api/v1/oauth/google/callback"
    assert settings.secrets_key == bytes(range(32, 64))


def test_empty_google_variables_mean_not_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    """Compose passes an empty variable for one the host has not set."""
    _set(
        monkeypatch,
        {
            **BASE_ENV,
            "GOOGLE_OAUTH_CLIENT_ID": "",
            "GOOGLE_OAUTH_CLIENT_SECRET": "",
            "SECRETS_ENCRYPTION_KEY": "",
        },
    )
    settings = Settings()
    assert not settings.google_oauth_configured
    assert settings.secrets_encryption_key is None


@pytest.mark.parametrize("missing", ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET"])
def test_the_google_client_is_configured_whole_or_not_at_all(
    monkeypatch: pytest.MonkeyPatch, missing: str
) -> None:
    env = {name: value for name, value in GOOGLE_ENV.items() if name != missing}
    _set(monkeypatch, {**BASE_ENV, **env})
    with pytest.raises(ValidationError, match="set together or not at all"):
        Settings()


def test_google_oauth_needs_the_secrets_key(monkeypatch: pytest.MonkeyPatch) -> None:
    env = {name: value for name, value in BASE_ENV.items() if name != "SECRETS_ENCRYPTION_KEY"}
    _set(monkeypatch, {**env, **GOOGLE_ENV})
    with pytest.raises(ValidationError, match="SECRETS_ENCRYPTION_KEY is required"):
        Settings()


@pytest.mark.parametrize("role", ["api", "worker"])
def test_production_needs_the_secrets_key_in_the_api_and_the_worker(
    monkeypatch: pytest.MonkeyPatch, role: str
) -> None:
    env = {name: value for name, value in BASE_ENV.items() if name != "SECRETS_ENCRYPTION_KEY"}
    _set(monkeypatch, {**env, "APP_ENV": "production", "PROCESS_ROLE": role})
    with pytest.raises(ValidationError, match="SECRETS_ENCRYPTION_KEY is required"):
        Settings()


@pytest.mark.parametrize("role", ["migrator", "cli"])
def test_production_does_not_ask_the_other_processes_for_the_secrets_key(
    monkeypatch: pytest.MonkeyPatch, role: str
) -> None:
    env = {name: value for name, value in BASE_ENV.items() if name != "SECRETS_ENCRYPTION_KEY"}
    _set(monkeypatch, {**env, "APP_ENV": "production", "PROCESS_ROLE": role})
    assert Settings().secrets_encryption_key is None


@pytest.mark.parametrize("key", ["c2hvcnQ=", "not base64!", SECRETS_KEY[:-4]])
def test_a_rejected_secrets_key_is_not_echoed(monkeypatch: pytest.MonkeyPatch, key: str) -> None:
    _set(monkeypatch, {**BASE_ENV, "SECRETS_ENCRYPTION_KEY": key})
    with pytest.raises(ValidationError) as error:
        Settings()
    assert key not in str(error.value)
    assert "32 random bytes" in str(error.value)


def test_whitespace_around_the_secrets_key_is_ignored(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(monkeypatch, {**BASE_ENV, "SECRETS_ENCRYPTION_KEY": SECRETS_KEY + "\n"})
    assert Settings().secrets_key == bytes(range(32, 64))


def test_google_secrets_never_appear_in_repr(monkeypatch: pytest.MonkeyPatch) -> None:
    _set(monkeypatch, {**BASE_ENV, **GOOGLE_ENV})
    shown = repr(Settings()) + str(Settings())
    for secret in (*GOOGLE_ENV.values(), SECRETS_KEY):
        assert secret not in shown


@pytest.mark.parametrize(
    ("origin", "uri"),
    [
        ("https://app.checknext.io", "https://app.checknext.io/api/v1/oauth/google/callback"),
        ("http://localhost:3000", "http://localhost:3000/api/v1/oauth/google/callback"),
        ("http://127.0.0.1:3000", "http://127.0.0.1:3000/api/v1/oauth/google/callback"),
    ],
)
def test_the_callback_address_is_https_or_loopback(origin: str, uri: str) -> None:
    assert google_redirect_uri(origin) == uri


@pytest.mark.parametrize(
    "origin", ["http://app.checknext.io", "http://10.0.0.5:3000", "http://app.localhost:3000"]
)
def test_a_callback_address_that_google_would_refuse_is_not_built(origin: str) -> None:
    with pytest.raises(ValueError, match="https"):
        google_redirect_uri(origin)


def test_a_server_with_google_oauth_and_a_plain_http_origin_does_not_start(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set(monkeypatch, {**LOCAL_ENV, **GOOGLE_ENV, "APP_ORIGIN": "http://app.localhost:3000"})
    with pytest.raises(ValidationError, match="must be https"):
        Settings()
