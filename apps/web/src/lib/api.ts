import type {
  ErrorDetail,
  ErrorResponse,
  ForecastResponse,
  HealthResponse,
  ImportResponse,
  LotListResponse,
  LotStatus,
  ProductListResponse,
} from "@/types/api";

export const DEFAULT_BUSINESS_ID = "BIZ-DEMO-01";
export const DEMO_AS_OF_ISO = "2026-12-12";

export function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL?.trim() ?? "";
  return raw.replace(/\/+$/, "");
}

/**
 * Usa la API real si NEXT_PUBLIC_API_URL está definido y
 * NEXT_PUBLIC_USE_FIXTURES no está forzado en "true".
 */
export function isLiveApiEnabled(): boolean {
  const baseUrl = getApiBaseUrl();
  const forceFixtures = process.env.NEXT_PUBLIC_USE_FIXTURES === "true";
  return Boolean(baseUrl) && !forceFixtures;
}

/**
 * Obtiene la fecha local actual en America/Lima en formato ISO YYYY-MM-DD.
 */
export function getLimaTodayIso(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Lima",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return DEMO_AS_OF_ISO;
  }
}

export class ApiClientError extends Error {
  status: number;
  code: string;
  details: ErrorDetail[];
  requestId?: string;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    details?: ErrorDetail[];
    requestId?: string;
  }) {
    super(params.message);
    this.name = "ApiClientError";
    this.status = params.status;
    this.code = params.code;
    this.details = params.details ?? [];
    this.requestId = params.requestId;
  }

  get isServiceUnavailable(): boolean {
    return this.status === 503;
  }

  get isConflict(): boolean {
    return this.status === 409;
  }

  get isValidationError(): boolean {
    return this.status === 422;
  }
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  if (!baseUrl) {
    throw new ApiClientError({
      status: 503,
      code: "API_URL_NOT_CONFIGURED",
      message: "NEXT_PUBLIC_API_URL no está configurada.",
    });
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiClientError({
      status: 503,
      code: "NETWORK_ERROR",
      message:
        "No se pudo conectar con el servidor de AlToque. Verifica tu conexión o reintenta en unos segundos.",
    });
  }

  if (!response.ok) {
    let parsed: Partial<ErrorResponse> | null = null;
    try {
      parsed = (await response.json()) as Partial<ErrorResponse>;
    } catch {
      parsed = null;
    }

    const fallbackMessage =
      response.status === 503
        ? "El servicio de pronóstico (SageMaker) no está disponible temporalmente. Intenta nuevamente."
        : `Error ${response.status} al comunicarse con la API de AlToque.`;

    throw new ApiClientError({
      status: response.status,
      code: parsed?.code ?? `HTTP_${response.status}`,
      message: parsed?.message ?? fallbackMessage,
      details: parsed?.details ?? [],
      requestId: parsed?.request_id,
    });
  }

  return (await response.json()) as T;
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/v1/health", { method: "GET", signal });
}

export async function fetchProducts(
  params: { businessId?: string; sku?: string } = {},
  signal?: AbortSignal
): Promise<ProductListResponse> {
  const qs = new URLSearchParams();
  qs.set("business_id", params.businessId ?? DEFAULT_BUSINESS_ID);
  if (params.sku) qs.set("sku", params.sku);
  return requestJson<ProductListResponse>(`/v1/products?${qs.toString()}`, {
    method: "GET",
    signal,
  });
}

export async function fetchLots(
  params: {
    businessId?: string;
    status?: LotStatus;
    sku?: string;
    asOf?: string;
  } = {},
  signal?: AbortSignal
): Promise<LotListResponse> {
  const qs = new URLSearchParams();
  qs.set("business_id", params.businessId ?? DEFAULT_BUSINESS_ID);
  if (params.status) qs.set("status", params.status);
  if (params.sku) qs.set("sku", params.sku);
  if (params.asOf) qs.set("as_of", params.asOf);
  return requestJson<LotListResponse>(`/v1/lots?${qs.toString()}`, {
    method: "GET",
    signal,
  });
}

export async function postImportCsv(params: {
  businessId?: string;
  importType: "products_lots" | "sales";
  csvContent: string;
  filename: string;
  isSimulated?: boolean;
  asOf?: string;
}): Promise<ImportResponse> {
  const qs = new URLSearchParams();
  if (params.asOf) qs.set("as_of", params.asOf);
  const queryStr = qs.toString() ? `?${qs.toString()}` : "";

  return requestJson<ImportResponse>(`/v1/imports${queryStr}`, {
    method: "POST",
    body: JSON.stringify({
      business_id: params.businessId ?? DEFAULT_BUSINESS_ID,
      import_type: params.importType,
      csv_content: params.csvContent,
      filename: params.filename,
      is_simulated: params.isSimulated ?? false,
    }),
  });
}

export async function postForecast(params: {
  businessId?: string;
  asOf: string;
  skus?: string[] | null;
}): Promise<ForecastResponse> {
  return requestJson<ForecastResponse>("/v1/forecasts", {
    method: "POST",
    body: JSON.stringify({
      business_id: params.businessId ?? DEFAULT_BUSINESS_ID,
      as_of: params.asOf,
      horizon_days: 3,
      ...(params.skus ? { skus: params.skus } : {}),
    }),
  });
}
