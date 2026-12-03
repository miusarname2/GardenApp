# Servidor Proxy IA para App DTESSA

Servidor FastAPI **sin estado** que mantiene `GEMINI_API_KEY` fuera de la aplicación móvil y expone `GET /health` y `POST /v1/chat`.

## Requisitos

- Python 3.11+
- Clave de API de [Google AI Studio](https://aistudio.google.com/apikey)

## 1. Configuración local

```bash
cd server
python -m venv .venv

# Windows (PowerShell):
.venv\Scripts\Activate.ps1
# Linux / macOS:
# source .venv/bin/activate

pip install -r requirements.txt
```

Genera un `APP_TOKEN` seguro:

```bash
# Opción 1 (OpenSSL)
openssl rand -hex 32

# Opción 2 (Python)
python -c "import secrets; print(secrets.token_hex(32))"
```

Crea el archivo `.env` a partir de `.env.example` y rellena `GEMINI_API_KEY`, `APP_TOKEN` y `MODEL_NAME`:

```bash
cp .env.example .env
```

Variables de entorno:
- `GEMINI_API_KEY`: clave generada en Google AI Studio.
- `APP_TOKEN`: token Bearer compartido entre la app y este servidor (sin él, el servidor no arranca).
- `MODEL_NAME`: identificador del modelo Gemini (definido únicamente en `.env.example` / variables de entorno, nunca en el código). **Importante:** antes de desplegar, comprueba en [ai.google.dev](https://ai.google.dev/) qué nombre de modelo está vigente para evitar errores por modelos retirados.
- `RATE_LIMIT_PER_MINUTE`: peticiones por IP por minuto (defecto `20`). Para evitar suplantación de cabeceras, el servidor toma **únicamente la IP añadida por el proxy del hosting** (última entrada de `X-Forwarded-For`, nunca la primera que puede falsificar el cliente) o bien `request.client.host` resuelto mediante `--proxy-headers` en `uvicorn`.
- `MAX_BODY_BYTES`: tope de cuerpo JSON en bytes (defecto `4194304`). Se rechaza con `413` por `Content-Length` (y por lectura acotada) antes de parsear el JSON.
- `MAX_IMAGE_BYTES`: tope de imagen decodificada en bytes (defecto `2097152`).
- `REQUEST_TIMEOUT_SECONDS`: timeout hacia Google GenAI en segundos (defecto `20`).

## 2. Arranque en local y pruebas con `curl`

```bash
uvicorn main:app --host 0.0.0.0 --port 8000 --proxy-headers --forwarded-allow-ips='*'
```

Prueba `/health` (200 sin token):

```bash
curl -i http://localhost:8000/health
```

Prueba `/v1/chat` **sin token** (debe devolver **401**):

```bash
curl -i -X POST http://localhost:8000/v1/chat \
  -H "Content-Type: application/json" \
  -d '{"language":"es","system":"Eres asistente de riego","messages":[{"role":"user","content":"Hola"}],"tools":[]}'
```

Prueba `/v1/chat` **con token** (sustituye `<TU_APP_TOKEN>`):

```bash
curl -i -X POST http://localhost:8000/v1/chat \
  -H "Authorization: Bearer <TU_APP_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"language":"es","system":"Eres asistente de riego de App DTESSA","messages":[{"role":"user","content":"¿Para qué sirve este sistema?"}],"tools":[]}'
```

## 3. Despliegue con Docker y HTTPS (ejemplo en Render / Cloud Run)

### Opción A — Render (Docker Web Service)
1. Sube el repositorio a GitHub/GitLab (asegúrate de que `server/.env` esté ignorado por `.gitignore`).
2. En Render crea un **Web Service** apuntando al repositorio con **Root Directory** = `server` y **Runtime** = `Docker` (usará `server/Dockerfile`).
3. En **Environment Variables** del servicio añade: `GEMINI_API_KEY`, `APP_TOKEN`, `MODEL_NAME`, `RATE_LIMIT_PER_MINUTE`, `MAX_BODY_BYTES`, `MAX_IMAGE_BYTES`, `REQUEST_TIMEOUT_SECONDS`.
4. Render expone automáticamente una URL pública con **HTTPS** (`https://<tu-servicio>.onrender.com`).

### Opción B — Google Cloud Run
```bash
cd server
gcloud run deploy dtessa-ai-proxy \
  --source . \
  --region europe-west1 \
  --allow-unauthenticated \
  --set-env-vars MODEL_NAME=<MODELO_VIGENTE_DE_AI_GOOGLE_DEV>,RATE_LIMIT_PER_MINUTE=20,MAX_BODY_BYTES=4194304,MAX_IMAGE_BYTES=2097152,REQUEST_TIMEOUT_SECONDS=20 \
  --set-secrets GEMINI_API_KEY=GEMINI_API_KEY:latest,APP_TOKEN=APP_TOKEN:latest
```

## Advertencias importantes

1. **HTTPS obligatorio**: Android bloquea peticiones `http://` en texto plano en builds *release*. Usa siempre la URL `https://` de tu hosting.
2. **Tope de gasto**: configura un presupuesto/alerta de facturación y límites de cuota en tu cuenta de Google Cloud / AI Studio.
3. **Cold start en planes gratuitos**: en tiers gratuitos (p. ej. Render Free), la primera petición tras inactividad puede tardar unos segundos mientras el contenedor "despierta"; el cliente móvil aplica un timeout de 15 s y vuelve al modo no disponible si excede ese tiempo.
