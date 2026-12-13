from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from altoque_api.adapters.dynamodb import DynamoDBRepository, get_repository
from altoque_api.config import get_settings
from altoque_api.schemas.catalog import (
    CreateLotRequest,
    Lot,
    LotListResponse,
    LotStatus,
    ProductListResponse,
)

router = APIRouter(prefix="/v1", tags=["Products", "Lots"])
RepoDep = Annotated[DynamoDBRepository, Depends(get_repository)]


@router.get("/products", response_model=ProductListResponse, tags=["Products"])
async def list_products(
    repo: RepoDep,
    business_id: Annotated[str | None, Query()] = None,
    sku: Annotated[str | None, Query()] = None,
) -> ProductListResponse:
    biz = business_id or get_settings().default_business_id
    products = repo.list_products(business_id=biz, sku=sku)
    return ProductListResponse(products=products, total=len(products))


@router.get("/lots", response_model=LotListResponse, tags=["Lots"])
async def list_lots(
    repo: RepoDep,
    business_id: Annotated[str | None, Query()] = None,
    status: Annotated[LotStatus | None, Query()] = None,
    sku: Annotated[str | None, Query()] = None,
    as_of: Annotated[date | None, Query()] = None,
) -> LotListResponse:
    biz = business_id or get_settings().default_business_id
    lots = repo.list_lots(business_id=biz, status=status, sku=sku, as_of=as_of)
    return LotListResponse(lots=lots, total=len(lots))


@router.post("/lots", response_model=Lot, status_code=201, tags=["Lots"])
async def create_lot(
    payload: CreateLotRequest,
    repo: RepoDep,
    as_of: Annotated[date | None, Query()] = None,
) -> Lot:
    return repo.create_lot(payload, as_of=as_of)
