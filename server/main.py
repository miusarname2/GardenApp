"""Stateless FastAPI AI proxy for App DTESSA.

Keeps GEMINI_API_KEY exclusively on the server and translates the app's
canonical /v1/chat contract to Google's official `google-genai` SDK.
Never executes tools, never stores conversations or images, and never logs
message contents, tokens, or provider secrets.
"""

from __future__ import annotations

import asyncio
import base64
import binascii
from collections import defaultdict, deque
from contextlib import asynccontextmanager
import hmac
import json
import logging
import os
import time
from typing import Any, Literal, Optional
import uuid

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from google import genai
from google.genai import types
from pydantic import BaseModel, ConfigDict, Field, field_validator

load_dotenv()

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("dtessa_proxy")

ALLOWED_IMAGE_MIME_TYPES = {"image/jpeg", "image/png", "image/webp"}
ErrorCode = Literal[
    "unauthorized",
    "rate_limited",
    "payload_too_large",
    "bad_request",
    "upstream_error",
    "timeout",
]


class Settings:
    """Runtime settings loaded strictly from environment variables."""

    def __init__(self) -> None:
        self.gemini_api_key = os.getenv("GEMINI_API_KEY", "").strip()
        self.app_token = os.getenv("APP_TOKEN", "").strip()
        self.model_name = os.getenv("MODEL_NAME", "").strip()
        self.rate_limit_per_minute = self._int_env("RATE_LIMIT_PER_MINUTE", 20, min_val=1)
        self.max_body_bytes = self._int_env("MAX_BODY_BYTES", 4 * 1024 * 1024, min_val=1024)
        self.max_image_bytes = self._int_env("MAX_IMAGE_BYTES", 2 * 1024 * 1024, min_val=1024)
        self.request_timeout_seconds = self._int_env("REQUEST_TIMEOUT_SECONDS", 20, min_val=1)

    @staticmethod
    def _int_env(name: str, default: int, min_val: int) -> int:
        raw = os.getenv(name, "").strip()
        if not raw:
            return default
        value = int(raw)
        if value < min_val:
            raise ValueError(f"{name} must be >= {min_val}")
        return value

    def validate_required(self) -> None:
        missing = []
        if not self.gemini_api_key:
            missing.append("GEMINI_API_KEY")
        if not self.app_token:
            missing.append("APP_TOKEN")
        if not self.model_name:
            missing.append("MODEL_NAME")
        if missing:
            raise RuntimeError(
                f"Server cannot start without required environment variables: {', '.join(missing)}"
            )


class ToolCallPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(..., min_length=1, max_length=128)
    name: str = Field(..., min_length=1, max_length=80)
    arguments: dict[str, Any] = Field(default_factory=dict)


class ChatMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["user", "assistant", "tool"]
    content: Optional[str] = Field(default=None, max_length=12000)
    tool_calls: Optional[list[ToolCallPayload]] = Field(default=None, max_length=12)
    tool_call_id: Optional[str] = Field(default=None, max_length=128)
    name: Optional[str] = Field(default=None, max_length=80)


class ToolDefinition(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(..., min_length=1, max_length=80)
    description: str = Field(..., min_length=1, max_length=1000)
    parameters: dict[str, Any] = Field(default_factory=dict)


class ImagePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mime_type: str
    data_base64: str = Field(..., min_length=4)

    @field_validator("mime_type")
    @classmethod
    def validate_mime(cls, value: str) -> str:
        normalized = value.strip().lower()
        if normalized not in ALLOWED_IMAGE_MIME_TYPES:
            raise ValueError("Unsupported image mime_type")
        return normalized


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    language: Literal["es", "en"]
    system: str = Field(..., min_length=1, max_length=16000)
    messages: list[ChatMessage] = Field(..., min_length=1, max_length=32)
    tools: list[ToolDefinition] = Field(default_factory=list, max_length=25)
    image: Optional[ImagePayload] = None


class ChatResponse(BaseModel):
    text: Optional[str]
    tool_calls: list[ToolCallPayload]
    finish_reason: Literal["stop", "tool_calls", "length", "blocked"]


class SpeciesCatalogRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    altitud_msnm: Optional[int] = Field(default=1750, ge=0, le=5000)
    ph: Optional[float] = Field(default=5.8, ge=0, le=14)
    precipitacion_mm: Optional[float] = Field(default=2000, ge=0, le=10000)
    existing_names: list[str] = Field(default_factory=list, max_length=100)


class SpeciesCatalogItem(BaseModel):
    id: str
    nombre_comun: str
    nombre_cientifico: str = ""
    estrato: str = "Dosel"
    grupo_funcional: str = "Nativa"
    servicios: list[str] = Field(default_factory=list)
    altitud_min_msnm: Optional[int] = None
    altitud_max_msnm: Optional[int] = None
    ph_min: Optional[float] = None
    ph_max: Optional[float] = None
    precipitacion_min_mm: Optional[float] = None
    precipitacion_max_mm: Optional[float] = None
    descripcion: str = ""


class SpeciesCatalogResponse(BaseModel):
    species: list[SpeciesCatalogItem]


class ApiErrorDetail(BaseModel):
    code: ErrorCode
    message: str


class ApiErrorResponse(BaseModel):
    error: ApiErrorDetail


def error_response(status_code: int, code: ErrorCode, message: str) -> JSONResponse:
    body = ApiErrorResponse(error=ApiErrorDetail(code=code, message=message)).model_dump()
    return JSONResponse(status_code=status_code, content=body)


class InMemoryRateLimiter:
    """Sliding-window per-IP rate limiter (1 minute window)."""

    def __init__(self, limit_per_minute: int) -> None:
        self.limit = limit_per_minute
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def allow(self, ip: str) -> bool:
        now = time.monotonic()
        cutoff = now - 60.0
        bucket = self._hits[ip]
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= self.limit:
            return False
        bucket.append(now)
        return True


def extract_client_ip(request: Request) -> str:
    # Behind a hosting reverse proxy (Render/Cloud Run/Railway/Fly), a client can spoof leftmost entries
    # of X-Forwarded-For, whereas the proxy appends the real peer IP at the end (rightmost entry).
    # When running with `uvicorn --proxy-headers`, request.client.host is also populated from the proxy.
    xff = request.headers.get("x-forwarded-for", "").strip()
    if xff:
        candidates = [entry.strip() for entry in xff.split(",") if entry.strip()]
        if candidates:
            return candidates[-1]
    return request.client.host if request.client else "unknown"


# Isolated schema converter: adapts JSON Schema tool definitions from the app into
# `google.genai.types.FunctionDeclaration` using `parameters_json_schema` / `types.Schema`.
def convert_tools_to_genai(tools: list[ToolDefinition]) -> list[types.Tool]:
    if not tools:
        return []

    declarations: list[types.FunctionDeclaration] = []
    for tool in tools:
        schema_dict = tool.parameters if isinstance(tool.parameters, dict) else {"type": "object", "properties": {}}
        declarations.append(
            types.FunctionDeclaration(
                name=tool.name,
                description=tool.description,
                parameters_json_schema=schema_dict,
            )
        )
    return [types.Tool(function_declarations=declarations)]


def convert_messages_to_genai(
    messages: list[ChatMessage],
    image_bytes: Optional[bytes],
    image_mime: Optional[str],
) -> list[types.Content]:
    contents: list[types.Content] = []
    last_user_idx = -1

    for idx, msg in enumerate(messages):
        if msg.role == "user":
            last_user_idx = idx

    pending_calls: list[tuple[str, str]] = []
    tool_buffer: list[tuple[int, types.Part]] = []

    def flush_tool_buffer() -> None:
        if not tool_buffer:
            return
        tool_buffer.sort(key=lambda item: item[0])
        contents.append(types.Content(role="user", parts=[part for _, part in tool_buffer]))
        tool_buffer.clear()

    call_order_index: dict[str, int] = {}

    for idx, msg in enumerate(messages):
        if msg.role == "tool":
            if not msg.name:
                raise HTTPException(status_code=400, detail="Tool message requires name")
            if not pending_calls:
                raise HTTPException(status_code=400, detail="Unexpected tool message without pending call")

            matched_idx: Optional[int] = None
            if msg.tool_call_id:
                for pos, (tc_id, tc_name) in enumerate(pending_calls):
                    if tc_id == msg.tool_call_id:
                        if tc_name != msg.name:
                            raise HTTPException(status_code=400, detail="Tool name does not match tool_call_id")
                        matched_idx = pos
                        break
            else:
                for pos, (_, tc_name) in enumerate(pending_calls):
                    if tc_name == msg.name:
                        matched_idx = pos
                        break

            if matched_idx is None:
                raise HTTPException(status_code=400, detail="Tool message does not match any pending tool_call")

            matched_id, matched_name = pending_calls.pop(matched_idx)
            raw_content = (msg.content or "").strip()
            try:
                loaded = json.loads(raw_content) if raw_content else {}
                parsed_response = loaded if isinstance(loaded, dict) else {"result": loaded}
            except json.JSONDecodeError:
                parsed_response = {"result": raw_content}

            order_pos = call_order_index.get(matched_id, len(tool_buffer))
            tool_buffer.append(
                (
                    order_pos,
                    types.Part.from_function_response(
                        name=matched_name,
                        response=parsed_response,
                    ),
                )
            )
            continue

        flush_tool_buffer()
        pending_calls.clear()
        call_order_index.clear()

        if msg.role == "user":
            parts: list[types.Part] = []
            if msg.content:
                parts.append(types.Part.from_text(text=msg.content))
            if idx == last_user_idx and image_bytes is not None and image_mime is not None:
                parts.append(types.Part.from_bytes(data=image_bytes, mime_type=image_mime))
            if parts:
                contents.append(types.Content(role="user", parts=parts))

        elif msg.role == "assistant":
            parts = []
            if msg.content:
                parts.append(types.Part.from_text(text=msg.content))
            if msg.tool_calls:
                for order_pos, tc in enumerate(msg.tool_calls):
                    pending_calls.append((tc.id, tc.name))
                    call_order_index[tc.id] = order_pos
                    parts.append(
                        types.Part.from_function_call(
                            name=tc.name,
                            args=tc.arguments,
                        )
                    )
            if parts:
                contents.append(types.Content(role="model", parts=parts))

    flush_tool_buffer()
    return contents


def map_finish_reason(
    response: types.GenerateContentResponse,
    has_tool_calls: bool,
) -> Literal["stop", "tool_calls", "length", "blocked"]:
    if has_tool_calls:
        return "tool_calls"

    if response.prompt_feedback and response.prompt_feedback.block_reason:
        return "blocked"

    candidates = response.candidates or []
    if not candidates:
        return "blocked"

    reason = str(candidates[0].finish_reason or "").upper()
    if "MAX_TOKENS" in reason or "LENGTH" in reason:
        return "length"
    if any(flag in reason for flag in ("SAFETY", "BLOCK", "PROHIBITED", "RECITATION", "SPII")):
        return "blocked"
    return "stop"


def decode_and_validate_image(
    image: Optional[ImagePayload],
    max_image_bytes: int,
) -> tuple[Optional[bytes], Optional[str]]:
    if image is None:
        return None, None

    # Quick base64 length upper-bound guard before decoding
    if len(image.data_base64) > (max_image_bytes * 4) // 3 + 16:
        raise HTTPException(status_code=status.HTTP_413_CONTENT_TOO_LARGE, detail="image_too_large")

    try:
        decoded = base64.b64decode(image.data_base64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="invalid_image") from exc

    if len(decoded) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="empty_image")
    if len(decoded) > max_image_bytes:
        raise HTTPException(status_code=status.HTTP_413_CONTENT_TOO_LARGE, detail="image_too_large")

    return decoded, image.mime_type


settings = Settings()
rate_limiter = InMemoryRateLimiter(settings.rate_limit_per_minute)
genai_client: Optional[genai.Client] = None


@asynccontextmanager
async def lifespan(_: FastAPI):
    global genai_client
    settings.validate_required()
    genai_client = genai.Client(
        api_key=settings.gemini_api_key,
        http_options=types.HttpOptions(timeout=settings.request_timeout_seconds * 1000),
    )
    yield
    genai_client = None


# No CORSMiddleware: CORS stays closed because only native mobile clients consume this API.
app = FastAPI(title="App DTESSA AI Proxy", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)


@app.middleware("http")
async def request_audit_middleware(request: Request, call_next):
    started = time.monotonic()
    response = await call_next(request)
    duration_ms = int((time.monotonic() - started) * 1000)
    logger.info("%s %s -> %s (%d ms)", request.method, request.url.path, response.status_code, duration_ms)
    return response


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_: Request, __: RequestValidationError):
    return error_response(400, "bad_request", "Invalid request body.")


@app.exception_handler(HTTPException)
async def http_exception_handler(_: Request, exc: HTTPException):
    if exc.status_code == 413:
        return error_response(413, "payload_too_large", "Payload exceeds allowed size.")
    if exc.status_code == 401:
        return error_response(401, "unauthorized", "Unauthorized.")
    if exc.status_code == 429:
        return error_response(429, "rate_limited", "Rate limit exceeded.")
    return error_response(400, "bad_request", "Bad request.")


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.post("/v1/chat", response_model=ChatResponse)
async def chat_endpoint(request: Request):
    # 1. Constant-time Bearer token check
    auth_header = request.headers.get("authorization", "")
    scheme, _, token = auth_header.partition(" ")
    if scheme.lower() != "bearer" or not token or not hmac.compare_digest(token, settings.app_token):
        return error_response(401, "unauthorized", "Invalid or missing authorization token.")

    # 2. Reject oversized requests via Content-Length before reading or parsing body
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            declared_length = int(content_length)
        except ValueError:
            return error_response(400, "bad_request", "Invalid Content-Length header.")
        if declared_length < 0:
            return error_response(400, "bad_request", "Invalid Content-Length header.")
        if declared_length > settings.max_body_bytes:
            return error_response(413, "payload_too_large", "Request body too large.")

    # 3. Per-IP in-memory rate limiting
    client_ip = extract_client_ip(request)
    if not rate_limiter.allow(client_ip):
        return error_response(429, "rate_limited", "Too many requests. Please wait a moment.")

    # 4. Bounded streaming read before JSON parsing (guards chunked payloads too)
    chunks: list[bytes] = []
    total_bytes = 0
    async for chunk in request.stream():
        total_bytes += len(chunk)
        if total_bytes > settings.max_body_bytes:
            return error_response(413, "payload_too_large", "Request body too large.")
        chunks.append(chunk)
    raw_body = b"".join(chunks)

    # 5. Strict Pydantic validation
    try:
        payload_dict = json.loads(raw_body.decode("utf-8"))
        chat_req = ChatRequest.model_validate(payload_dict)
    except Exception:
        return error_response(400, "bad_request", "Invalid JSON payload.")

    image_bytes, image_mime = decode_and_validate_image(chat_req.image, settings.max_image_bytes)

    if genai_client is None:
        return error_response(502, "upstream_error", "AI client is not initialized.")

    # 5. Build provider payload (tools are never executed on the server)
    genai_tools = convert_tools_to_genai(chat_req.tools)
    genai_contents = convert_messages_to_genai(chat_req.messages, image_bytes, image_mime)
    if not genai_contents:
        return error_response(400, "bad_request", "At least one valid message is required.")

    language_hint = (
        "Active user language: English (en)."
        if chat_req.language == "en"
        else "Idioma activo del usuario: Español de España (es-ES)."
    )
    gen_config = types.GenerateContentConfig(
        system_instruction=f"{chat_req.system}\n\n{language_hint}",
        tools=genai_tools if genai_tools else None,
        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
        temperature=0.35,
        max_output_tokens=1024,
    )

    try:
        response = await asyncio.wait_for(
            asyncio.to_thread(
                genai_client.models.generate_content,
                model=settings.model_name,
                contents=genai_contents,
                config=gen_config,
            ),
            timeout=settings.request_timeout_seconds,
        )
    except asyncio.TimeoutError:
        return error_response(504, "timeout", "AI provider request timed out.")
    except Exception:
        return error_response(502, "upstream_error", "AI provider request failed.")

    # 6. Extract text & tool_calls cleanly
    text_parts: list[str] = []
    tool_calls: list[ToolCallPayload] = []

    candidates = response.candidates or []
    if candidates and candidates[0].content and candidates[0].content.parts:
        for part in candidates[0].content.parts:
            if getattr(part, "thought", False):
                continue
            if part.text:
                text_parts.append(part.text)
            if part.function_call and part.function_call.name:
                raw_args = part.function_call.args
                args_dict = dict(raw_args) if isinstance(raw_args, dict) else {}
                tool_calls.append(
                    ToolCallPayload(
                        id=f"tc_{uuid.uuid4().hex[:12]}",
                        name=part.function_call.name,
                        arguments=args_dict,
                    )
                )

    combined_text = "".join(text_parts).strip() or None
    finish_reason = map_finish_reason(response, has_tool_calls=len(tool_calls) > 0)

    return ChatResponse(
        text=combined_text,
        tool_calls=tool_calls,
        finish_reason=finish_reason,
    )


FALLBACK_CATALOG_SPECIES: list[dict[str, Any]] = [
    {
        "id": "api-esp-yarumo",
        "nombre_comun": "Yarumo Blanco",
        "nombre_cientifico": "Cecropia telealba",
        "estrato": "Dosel",
        "grupo_funcional": "Pionera",
        "servicios": ["Fijación de carbono", "Alimento para fauna", "Sombra inicial"],
        "altitud_min_msnm": 1200,
        "altitud_max_msnm": 2600,
        "ph_min": 4.8,
        "ph_max": 6.8,
        "precipitacion_min_mm": 1200,
        "precipitacion_max_mm": 3000,
        "descripcion": "Especie pionera de rápido crecimiento para restauración temprana de claros.",
    },
    {
        "id": "api-esp-sietecueros",
        "nombre_comun": "Sietecueros",
        "nombre_cientifico": "Andesanthus lepidotus",
        "estrato": "Sotobosque",
        "grupo_funcional": "Polinizadora",
        "servicios": ["Atractivo polinizadores", "Restauración de borde", "Ornamental nativo"],
        "altitud_min_msnm": 1500,
        "altitud_max_msnm": 2900,
        "ph_min": 4.5,
        "ph_max": 6.5,
        "precipitacion_min_mm": 1000,
        "precipitacion_max_mm": 2800,
        "descripcion": "Arbusto andino de floración púrpura muy resistente a suelos ácidos.",
    },
    {
        "id": "api-esp-sauce",
        "nombre_comun": "Sauce Criollo",
        "nombre_cientifico": "Salix humboldtiana",
        "estrato": "Dosel Medio",
        "grupo_funcional": "Riparia",
        "servicios": ["Protección hídrica", "Control de erosión", "Estabilización de taludes"],
        "altitud_min_msnm": 500,
        "altitud_max_msnm": 2500,
        "ph_min": 5.5,
        "ph_max": 7.5,
        "precipitacion_min_mm": 900,
        "precipitacion_max_mm": 2800,
        "descripcion": "Árbol ideal para franjas riparias y protección de riberas.",
    },
    {
        "id": "api-esp-chachafruto",
        "nombre_comun": "Chachafruto",
        "nombre_cientifico": "Erythrina edulis",
        "estrato": "Dosel Medio",
        "grupo_funcional": "Fijadora N2",
        "servicios": ["Fijación de nitrógeno", "Agroforestería", "Alimento para fauna"],
        "altitud_min_msnm": 1100,
        "altitud_max_msnm": 2400,
        "ph_min": 5.0,
        "ph_max": 7.0,
        "precipitacion_min_mm": 1000,
        "precipitacion_max_mm": 2600,
        "descripcion": "Leguminosa arbórea multipropósito fijadora de nitrógeno y sombra productiva.",
    },
    {
        "id": "api-esp-drago",
        "nombre_comun": "Sangre de Drago",
        "nombre_cientifico": "Croton magdalenensis",
        "estrato": "Dosel",
        "grupo_funcional": "Pionera",
        "servicios": ["Control de erosión", "Cobertura rápida", "Restauración de borde"],
        "altitud_min_msnm": 1300,
        "altitud_max_msnm": 2400,
        "ph_min": 5.0,
        "ph_max": 6.8,
        "precipitacion_min_mm": 1200,
        "precipitacion_max_mm": 2800,
        "descripcion": "Especie pionera vigorosa de rápida cobertura de dosel.",
    },
]


@app.post("/v1/species/catalog", response_model=SpeciesCatalogResponse)
async def species_catalog_endpoint(request: Request):
    auth_header = request.headers.get("authorization", "")
    scheme, _, token = auth_header.partition(" ")
    if scheme.lower() != "bearer" or not token or not hmac.compare_digest(token, settings.app_token):
        return error_response(401, "unauthorized", "Invalid or missing authorization token.")

    client_ip = extract_client_ip(request)
    if not rate_limiter.allow(client_ip):
        return error_response(429, "rate_limited", "Too many requests. Please wait a moment.")

    try:
        raw_body = await request.body()
        req = SpeciesCatalogRequest.model_validate(json.loads(raw_body.decode("utf-8")) if raw_body else {})
    except Exception:
        return error_response(400, "bad_request", "Invalid JSON payload.")

    existing = {name.strip().lower() for name in req.existing_names if name.strip()}
    candidates = [item for item in FALLBACK_CATALOG_SPECIES if item["nombre_comun"].lower() not in existing]

    if not candidates and genai_client is not None:
        prompt = (
            "Devuelve un JSON con clave 'species' (lista de 3 especies vegetales nativas neotropicales distintas a: "
            f"{', '.join(req.existing_names[:20])}), adaptadas a altitud {req.altitud_msnm} msnm, pH {req.ph}, "
            f"precipitación {req.precipitacion_mm} mm/año. Campos por objeto: "
            "nombre_comun, nombre_cientifico, estrato, grupo_funcional, servicios (lista de 2-3 strings), "
            "altitud_min_msnm, altitud_max_msnm, ph_min, ph_max, precipitacion_min_mm, precipitacion_max_mm, descripcion."
        )
        try:
            resp = await asyncio.wait_for(
                asyncio.to_thread(
                    genai_client.models.generate_content,
                    model=settings.model_name,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        temperature=0.4,
                        max_output_tokens=1024,
                    ),
                ),
                timeout=settings.request_timeout_seconds,
            )
            parsed = json.loads(resp.text or "{}")
            raw_list = parsed.get("species", []) if isinstance(parsed, dict) else []
            for idx, item in enumerate(raw_list):
                if isinstance(item, dict) and item.get("nombre_comun"):
                    candidates.append(
                        {
                            "id": f"api-ai-{uuid.uuid4().hex[:8]}-{idx}",
                            "nombre_comun": str(item.get("nombre_comun")),
                            "nombre_cientifico": str(item.get("nombre_cientifico", "")),
                            "estrato": str(item.get("estrato", "Dosel")),
                            "grupo_funcional": str(item.get("grupo_funcional", "Nativa")),
                            "servicios": [str(s) for s in (item.get("servicios") or [])][:4],
                            "altitud_min_msnm": item.get("altitud_min_msnm"),
                            "altitud_max_msnm": item.get("altitud_max_msnm"),
                            "ph_min": item.get("ph_min"),
                            "ph_max": item.get("ph_max"),
                            "precipitacion_min_mm": item.get("precipitacion_min_mm"),
                            "precipitacion_max_mm": item.get("precipitacion_max_mm"),
                            "descripcion": str(item.get("descripcion", "")),
                        }
                    )
        except Exception:
            pass

    return SpeciesCatalogResponse(
        species=[SpeciesCatalogItem.model_validate(item) for item in candidates]
    )
