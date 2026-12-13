from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from altoque_api.adapters.dynamodb import DynamoDBRepository, get_repository
from altoque_api.adapters.s3 import S3StorageAdapter, get_s3_adapter
from altoque_api.domain.csv_importer import process_csv_import
from altoque_api.schemas.imports import ImportRequest, ImportResponse

router = APIRouter(prefix="/v1", tags=["Imports"])
RepoDep = Annotated[DynamoDBRepository, Depends(get_repository)]
S3Dep = Annotated[S3StorageAdapter, Depends(get_s3_adapter)]


@router.post("/imports", response_model=ImportResponse, status_code=201, tags=["Imports"])
async def create_import(
    payload: ImportRequest,
    repo: RepoDep,
    s3: S3Dep,
    as_of: Annotated[date | None, Query()] = None,
) -> ImportResponse:
    return process_csv_import(request=payload, repo=repo, s3=s3, as_of=as_of)
