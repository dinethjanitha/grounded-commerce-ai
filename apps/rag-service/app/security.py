import hmac
from typing import Annotated
from uuid import UUID

from fastapi import Depends, Header, HTTPException, status

from .config import Settings, get_settings


def require_internal_api_key(
    supplied_key: Annotated[str | None, Header(alias="X-Internal-API-Key")] = None,
    settings: Settings = Depends(get_settings),
) -> None:
    expected_key = settings.rag_internal_api_key.get_secret_value()
    if supplied_key is None or not hmac.compare_digest(supplied_key, expected_key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Internal service authentication failed.",
        )


def require_tenant_id(
    tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
) -> UUID:
    try:
        return UUID(tenant_id or "")
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="X-Tenant-ID must be a valid UUID.",
        ) from error
