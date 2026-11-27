// backend/api/assistant.js
// Serverless AI proxy for App DTESSA (based on Bases/Agrobot-Ai-main/api/diagnostico.js).
// Keeps GEMINI_API_KEY exclusively on the server; supports tool declarations & multimodal turns.

const MODELS = ['gemini-3.1-flash-lite'];

const modelUrl = (model) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function callModel(model, body) {
  const response = await fetch(modelUrl(model), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': process.env.GEMINI_API_KEY,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    let detail = '';
    try {
      detail = await response.text();
    } catch (_) {}
    const err = new Error(`Gemini (${model}) ${response.status}: ${detail.slice(0, 200)}`);
    err.status = response.status;
    throw err;
  }
  return response.json();
}

async function withFallback(body) {
  let lastError;
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await callModel(model, body);
      } catch (err) {
        lastError = err;
        if (err.status === 404) break;
        const transient = [429, 500, 503, 504].includes(err.status);
        if (!transient) throw err;
        await sleep(900 * (attempt + 1));
      }
    }
  }
  throw lastError || new Error('No models available');
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  if (!process.env.GEMINI_API_KEY) {
    return res.status(500).json({ error: 'Missing GEMINI_API_KEY environment variable' });
  }

  try {
    let body = req.body;
    if (typeof body === 'string') body = JSON.parse(body);
    body = body || {};

    if (!Array.isArray(body.contents) || body.contents.length === 0) {
      return res.status(400).json({ error: 'Invalid contents payload' });
    }

    const payload = {
      contents: body.contents,
      generationConfig: body.generationConfig || {
        temperature: 0.35,
        maxOutputTokens: 1024,
      },
    };

    if (body.systemInstruction) {
      payload.systemInstruction = body.systemInstruction;
    }
    if (Array.isArray(body.tools) && body.tools.length > 0) {
      payload.tools = body.tools;
    }

    const data = await withFallback(payload);
    return res.status(200).json(data);
  } catch (err) {
    console.error('Error in assistant proxy:', err);
    const saturated = [429, 500, 503, 504].includes(err.status);
    return res.status(saturated ? 503 : 500).json({
      error: saturated
        ? 'Service temporarily overloaded. Please retry in a few seconds.'
        : err.message || 'Assistant request failed',
    });
  }
};
