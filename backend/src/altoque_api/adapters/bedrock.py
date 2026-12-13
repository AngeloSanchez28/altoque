import json
from typing import Any

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from altoque_api.config import get_settings
from altoque_api.schemas.catalog import Lot
from altoque_api.schemas.copilot import CopilotResponse, CopilotTone, GroundedFigures
from altoque_api.schemas.errors import APIError
from altoque_api.schemas.scenarios import ScenarioResponse


def _format_pen(cents: int) -> str:
    sign = "-" if cents < 0 else ""
    abs_cents = abs(cents)
    return f"{sign}S/ {abs_cents / 100:.2f}"


def _build_grounded_figures(scenario: ScenarioResponse) -> GroundedFigures:
    return GroundedFigures(
        discount_pct=scenario.discount_pct,
        expected_sold=scenario.expected_sold,
        remaining=scenario.remaining,
        promotional_price_cents=scenario.promotional_price_cents,
        incremental_value_cents=scenario.incremental_value_cents,
        currency=scenario.currency,
    )


def _build_prompt(*, scenario: ScenarioResponse, lot: Lot, tone: CopilotTone) -> str:
    facts = {
        "producto": lot.name,
        "sku": scenario.sku,
        "lote": scenario.lot_id,
        "stock_actual": lot.quantity,
        "vence": scenario.assumptions.promo_window_end.isoformat(),
        "descuento_pct": scenario.discount_pct,
        "precio_regular": _format_pen(lot.unit_price_cents),
        "precio_promocional": _format_pen(scenario.promotional_price_cents),
        "unidades_esperadas_vendidas": scenario.expected_sold,
        "unidades_remanentes": scenario.remaining,
        "valor_incremental_estimado": _format_pen(scenario.incremental_value_cents),
        "sensibilidad_hipotetica": scenario.demand_sensitivity,
        "tipo_escenario": scenario.scenario_type,
        "tono": tone,
    }
    return (
        "Eres el copiloto comercial de AlToque para un minimarket en Peru. "
        "Recibes cifras ya calculadas por el optimizador determinista. "
        "REGLAS ESTRICTAS:\n"
        "1. NO modifiques, recalcules ni inventes ninguna cifra, porcentaje, precio ni fecha.\n"
        "2. Indica claramente que la respuesta al descuento es una estimacion hipotetica.\n"
        "3. No uses emojis.\n"
        "4. Responde UNICAMENTE un objeto JSON valido con las claves exactas: "
        '"explanation" (string), "rescue_plan" (lista de 3 pasos cortos) y '
        '"whatsapp_copy" (mensaje promocional editable en espanol segun el tono solicitado).\n\n'
        f"HECHOS ESTRUCTURADOS:\n{json.dumps(facts, ensure_ascii=False)}"
    )


def _extract_json_object(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        cleaned = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:]).strip()
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("No se encontro un objeto JSON valido en la respuesta de Bedrock")
    return json.loads(cleaned[start : end + 1])


def _build_labeled_fallback(
    *, scenario: ScenarioResponse, lot: Lot, tone: CopilotTone
) -> CopilotResponse:
    promo_price = _format_pen(scenario.promotional_price_cents)
    regular_price = _format_pen(lot.unit_price_cents)
    inc_value = _format_pen(scenario.incremental_value_cents)
    expiry = scenario.assumptions.promo_window_end.isoformat()

    if scenario.discount_pct == 0:
        explanation = (
            f"[Fallback determinista] Para {lot.name} (lote {scenario.lot_id}, vence {expiry}), "
            f"se recomienda mantener el precio regular de {regular_price}. "
            f"Bajo sensibilidad hipotetica ({scenario.demand_sensitivity}), se estima vender "
            f"{scenario.expected_sold} unidades con {scenario.remaining} remanentes."
        )
        rescue_plan = [
            f"Mantener el precio regular de {regular_price} para {lot.name} hasta el {expiry}.",
            f"Ubicar el lote {scenario.lot_id} en primera fila respetando salida FEFO.",
            "Revisar el cierre diario para registrar ventas observadas sin aplicar descuentos.",
        ]
        whatsapp_copy = (
            f"Hoy tenemos {lot.name} fresco a {regular_price} en tienda. "
            f"Disponible hasta agotar stock ({expiry})."
        )
    else:
        explanation = (
            f"[Fallback determinista] Aplicar {scenario.discount_pct}% de descuento a {lot.name} "
            f"(lote {scenario.lot_id}, precio promocional {promo_price}) estima vender "
            f"{scenario.expected_sold} unidades y dejar {scenario.remaining} sin vender, "
            f"con un valor incremental estimado de {inc_value} frente al escenario base "
            f"(simulacion bajo sensibilidad hipotetica {scenario.demand_sensitivity})."
        )
        rescue_plan = [
            f"Etiquetar {lot.name} ({scenario.lot_id}) con precio promocional de {promo_price} "
            f"({scenario.discount_pct}% de descuento) vigente hasta el {expiry}.",
            "Colocar el lote en zona de alta visibilidad en caja siguiendo orden FEFO.",
            "Difundir el mensaje promocional por WhatsApp a clientes frecuentes del turno.",
        ]
        if tone == "urgente":
            whatsapp_copy = (
                f"Ultimas horas hasta el {expiry}: {lot.name} con {scenario.discount_pct}% "
                f"de descuento a solo {promo_price} (antes {regular_price}). Solo en tienda."
            )
        elif tone == "directo":
            whatsapp_copy = (
                f"Promocion en tienda: {lot.name} a {promo_price} ({scenario.discount_pct}% OFF, "
                f"precio regular {regular_price}). Valido hasta el {expiry}."
            )
        else:
            whatsapp_copy = (
                f"Hola! Hoy en el minimarket tenemos {lot.name} con {scenario.discount_pct}% "
                f"de descuento: llevalo a {promo_price} (antes {regular_price}) hasta el {expiry}."
            )

    return CopilotResponse(
        scenario_id=scenario.scenario_id,
        explanation=explanation,
        rescue_plan=rescue_plan,
        whatsapp_copy=whatsapp_copy,
        model_id="deterministic-fallback",
        used_fallback=True,
        grounded_figures=_build_grounded_figures(scenario),
    )


class BedrockCopilotAdapter:
    """Adapter for Amazon Bedrock Runtime Converse API without altering optimizer figures."""

    def __init__(
        self,
        *,
        model_id: str,
        region_name: str,
        allow_labeled_fallback: bool = False,
        runtime_client: Any | None = None,
    ) -> None:
        self._model_id = model_id.strip()
        self._region_name = region_name
        self._allow_labeled_fallback = allow_labeled_fallback
        self._client = runtime_client

    def _get_client(self) -> Any:
        if self._client is None:
            self._client = boto3.client("bedrock-runtime", region_name=self._region_name)
        return self._client

    def generate_plan(
        self,
        *,
        scenario: ScenarioResponse,
        lot: Lot,
        tone: CopilotTone,
    ) -> CopilotResponse:
        if not self._model_id:
            if self._allow_labeled_fallback:
                return _build_labeled_fallback(scenario=scenario, lot=lot, tone=tone)
            raise APIError(
                status_code=503,
                code="BEDROCK_UNAVAILABLE",
                message="El modelo de Amazon Bedrock no esta configurado (BEDROCK_MODEL_ID).",
            )

        prompt = _build_prompt(scenario=scenario, lot=lot, tone=tone)
        try:
            response = self._get_client().converse(
                modelId=self._model_id,
                messages=[{"role": "user", "content": [{"text": prompt}]}],
                inferenceConfig={"maxTokens": 512, "temperature": 0.2},
            )
            blocks = response["output"]["message"]["content"]
            raw_text = "".join(block.get("text", "") for block in blocks if isinstance(block, dict))
            parsed = _extract_json_object(raw_text)
            explanation = str(parsed["explanation"]).strip()
            rescue_plan = [str(step).strip() for step in parsed["rescue_plan"] if str(step).strip()]
            whatsapp_copy = str(parsed["whatsapp_copy"]).strip()
            if not explanation or not rescue_plan or not whatsapp_copy:
                raise ValueError("Campos requeridos vacios en respuesta de Bedrock")
        except (ClientError, BotoCoreError, KeyError, TypeError, ValueError) as exc:
            if self._allow_labeled_fallback:
                return _build_labeled_fallback(scenario=scenario, lot=lot, tone=tone)
            raise APIError(
                status_code=503,
                code="BEDROCK_UNAVAILABLE",
                message="No se pudo generar la explicacion con Amazon Bedrock.",
            ) from exc

        # Grounded figures ALWAYS come directly from the deterministic scenario, never from the LLM.
        return CopilotResponse(
            scenario_id=scenario.scenario_id,
            explanation=explanation,
            rescue_plan=rescue_plan,
            whatsapp_copy=whatsapp_copy,
            model_id=self._model_id,
            used_fallback=False,
            grounded_figures=_build_grounded_figures(scenario),
        )


def get_bedrock_adapter() -> BedrockCopilotAdapter:
    settings = get_settings()
    return BedrockCopilotAdapter(
        model_id=settings.bedrock_model_id,
        region_name=settings.aws_region,
        allow_labeled_fallback=settings.bedrock_allow_labeled_fallback,
    )
