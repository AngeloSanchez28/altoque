import csv
import hashlib
import io
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from uuid import uuid4

from altoque_api.adapters.dynamodb import DynamoDBRepository
from altoque_api.adapters.s3 import S3StorageAdapter
from altoque_api.schemas.catalog import CreateLotRequest, normalize_sku
from altoque_api.schemas.errors import APIError, ErrorDetail
from altoque_api.schemas.imports import ImportRequest, ImportResponse, ImportType, SaleRecord

MAX_MVP_SKUS = 5

REQUIRED_HEADERS: dict[ImportType, tuple[str, ...]] = {
    "products_lots": (
        "sku",
        "name",
        "lot_id",
        "quantity",
        "unit_cost",
        "unit_price",
        "expires_at",
    ),
    "sales": ("sku", "date", "quantity", "unit_price", "discount_pct"),
}


def compute_file_hash(content: str) -> str:
    normalized = content.replace("\r\n", "\n").strip()
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def parse_pen_to_cents(raw_value: str, *, field_name: str, allow_zero: bool) -> int:
    text = (raw_value or "").strip()
    if not text:
        raise ValueError(f"{field_name} es obligatorio")
    try:
        dec = Decimal(text)
    except InvalidOperation as exc:
        raise ValueError(f"{field_name} debe ser un numero valido") from exc
    if not dec.is_finite():
        raise ValueError(f"{field_name} debe ser finito")
    cents = int((dec * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    min_val = 0 if allow_zero else 1
    if cents < min_val:
        raise ValueError(f"{field_name} debe ser >= {min_val / 100:.2f} PEN")
    return cents


def _parse_int(raw_value: str, *, field_name: str, min_val: int = 0, max_val: int | None = None):
    text = (raw_value or "").strip()
    if not text:
        raise ValueError(f"{field_name} es obligatorio")
    try:
        val = int(text)
    except ValueError as exc:
        raise ValueError(f"{field_name} debe ser un entero") from exc
    if val < min_val or (max_val is not None and val > max_val):
        bound = f"[{min_val}, {max_val}]" if max_val is not None else f">= {min_val}"
        raise ValueError(f"{field_name} fuera de rango ({bound})")
    return val


def _parse_iso_date(raw_value: str, *, field_name: str) -> date:
    text = (raw_value or "").strip()
    if not text:
        raise ValueError(f"{field_name} es obligatorio")
    try:
        return date.fromisoformat(text)
    except ValueError as exc:
        raise ValueError(f"{field_name} debe usar formato YYYY-MM-DD") from exc


def process_csv_import(
    *,
    request: ImportRequest,
    repo: DynamoDBRepository,
    s3: S3StorageAdapter,
    as_of: date | None = None,
) -> ImportResponse:
    if request.csv_content is not None:
        raw_csv = request.csv_content.lstrip("\ufeff")
    else:
        assert request.s3_key is not None
        raw_csv = s3.get_csv_content(s3_key=request.s3_key)

    file_hash = compute_file_hash(raw_csv)
    if repo.has_import_hash(business_id=request.business_id, file_hash=file_hash):
        raise APIError(
            status_code=409,
            code="DUPLICATE_IMPORT",
            message="Este archivo CSV ya fue importado previamente.",
            details=[ErrorDetail(field="file_hash", message=f"Hash duplicado: {file_hash}")],
        )

    reader = csv.DictReader(io.StringIO(raw_csv))
    fieldnames = [h.strip() for h in (reader.fieldnames or []) if h is not None]
    required = REQUIRED_HEADERS[request.import_type]
    missing = [col for col in required if col not in fieldnames]
    if missing:
        raise APIError(
            status_code=422,
            code="INVALID_CSV_HEADERS",
            message="El CSV no contiene todas las columnas obligatorias.",
            details=[
                ErrorDetail(field=col, row=1, message=f"Falta columna obligatoria '{col}'")
                for col in missing
            ],
        )

    import_id = f"imp-{uuid4().hex[:12]}"
    s3_key = request.s3_key
    if request.csv_content is not None:
        filename = request.filename or f"{request.import_type}.csv"
        s3_key = s3.put_raw_csv(
            business_id=request.business_id,
            import_id=import_id,
            filename=filename,
            content=raw_csv,
        )

    existing_skus = {p.sku for p in repo.list_products(business_id=request.business_id)}
    accepted = 0
    rejected = 0
    duplicates_skipped = 0
    errors: list[ErrorDetail] = []

    if request.import_type == "products_lots":
        seen_lot_ids: set[str] = set()
        for row_idx, row in enumerate(reader, start=2):
            try:
                sku = normalize_sku(row.get("sku", ""))
                if sku not in existing_skus and len(existing_skus) >= MAX_MVP_SKUS:
                    raise ValueError(
                        f"El MVP admite hasta {MAX_MVP_SKUS} SKUs por negocio "
                        f"('{sku}' excede limite)"
                    )
                name = (row.get("name") or "").strip()
                lot_id = (row.get("lot_id") or "").strip()
                if not name:
                    raise ValueError("name es obligatorio")
                if not lot_id:
                    raise ValueError("lot_id es obligatorio")
                if lot_id in seen_lot_ids:
                    duplicates_skipped += 1
                    continue

                lot_req = CreateLotRequest(
                    business_id=request.business_id,
                    sku=sku,
                    name=name,
                    lot_id=lot_id,
                    quantity=_parse_int(row.get("quantity", ""), field_name="quantity", min_val=0),
                    unit_cost_cents=parse_pen_to_cents(
                        row.get("unit_cost", ""), field_name="unit_cost", allow_zero=True
                    ),
                    unit_price_cents=parse_pen_to_cents(
                        row.get("unit_price", ""), field_name="unit_price", allow_zero=False
                    ),
                    expires_at=_parse_iso_date(row.get("expires_at", ""), field_name="expires_at"),
                )
                repo.create_lot(lot_req, as_of=as_of)
                seen_lot_ids.add(lot_id)
                existing_skus.add(sku)
                accepted += 1
            except APIError as api_exc:
                if api_exc.code == "LOT_ALREADY_EXISTS":
                    duplicates_skipped += 1
                    continue
                raise
            except ValueError as exc:
                rejected += 1
                errors.append(ErrorDetail(row=row_idx, message=str(exc)))
    else:
        seen_sales: set[tuple[str, date]] = set()
        for row_idx, row in enumerate(reader, start=2):
            try:
                sku = normalize_sku(row.get("sku", ""))
                sale_date = _parse_iso_date(row.get("date", ""), field_name="date")
                key = (sku, sale_date)
                if key in seen_sales:
                    duplicates_skipped += 1
                    continue

                sale = SaleRecord(
                    business_id=request.business_id,
                    sku=sku,
                    date=sale_date,
                    quantity=_parse_int(row.get("quantity", ""), field_name="quantity", min_val=0),
                    unit_price_cents=parse_pen_to_cents(
                        row.get("unit_price", ""), field_name="unit_price", allow_zero=False
                    ),
                    discount_pct=_parse_int(
                        row.get("discount_pct", "0"),
                        field_name="discount_pct",
                        min_val=0,
                        max_val=100,
                    ),
                )
                inserted = repo.put_sale_if_absent(sale)
                seen_sales.add(key)
                if inserted:
                    accepted += 1
                else:
                    duplicates_skipped += 1
            except ValueError as exc:
                rejected += 1
                errors.append(ErrorDetail(row=row_idx, message=str(exc)))

    repo.record_import(
        business_id=request.business_id,
        import_id=import_id,
        import_type=request.import_type,
        file_hash=file_hash,
        s3_key=s3_key,
        is_simulated=request.is_simulated,
        accepted=accepted,
        rejected=rejected,
        duplicates_skipped=duplicates_skipped,
    )

    return ImportResponse(
        import_id=import_id,
        import_type=request.import_type,
        file_hash=file_hash,
        s3_key=s3_key,
        accepted=accepted,
        rejected=rejected,
        duplicates_skipped=duplicates_skipped,
        errors=errors,
    )
