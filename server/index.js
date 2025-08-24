/* Simple Express proxy to Groq API and OpenRouter fallback */
const express = require('express');
const cors = require('cors');
require('dotenv').config();

// node-fetch v3 is ESM; create a CJS-friendly wrapper
const fetch = (...args) => import('node-fetch').then(({ default: f }) => f(...args));

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const PORT = process.env.PORT || 8787;
const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_BASE = process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1';
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const OPENROUTER_BASE = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1';
const OPENROUTER_MODEL = process.env.OPENROUTER_MODEL || 'openrouter/auto';
const OR_FALLBACK_MODELS = [
  'openrouter/auto',
  'meta-llama/llama-3.1-8b-instruct',
  'qwen/qwen-2.5-7b-instruct',
  'google/gemma-2-9b-it',
  'mistralai/mistral-7b-instruct'
];
const OPENROUTER_SITE_URL = process.env.OPENROUTER_SITE_URL || '';
const HTTPS_PROXY = process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
const SOCKS_PROXY = process.env.SOCKS_PROXY || process.env.ALL_PROXY; // common var names
let agent = undefined;
if (SOCKS_PROXY) {
  const { SocksProxyAgent } = require('socks-proxy-agent');
  agent = new SocksProxyAgent(SOCKS_PROXY);
  console.log('[AI] Using SOCKS proxy:', SOCKS_PROXY);
} else if (HTTPS_PROXY) {
  const { HttpsProxyAgent } = require('https-proxy-agent');
  agent = new HttpsProxyAgent(HTTPS_PROXY);
  console.log('[AI] Using HTTPS proxy:', HTTPS_PROXY);
}

// Slightly higher default to reduce timeouts on cold models
const REQUEST_TIMEOUT_MS = parseInt(process.env.AI_REQUEST_TIMEOUT_MS || '20000', 10);

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}
// Use a known Groq model by default; override via GROQ_MODEL in .env
let DEFAULT_MODEL = process.env.GROQ_MODEL || 'llama3-8b-8192';
const FALLBACK_MODELS = ['llama3-8b-8192', 'llama-3.1-8b-instant', 'mixtral-8x7b-32768'];

if (!GROQ_API_KEY) {
  console.warn('[WARN] GROQ_API_KEY is not set. Set it in server/.env');
}

const SYSTEM_PROMPT = `You are a Sei blockchain assistant. ALWAYS respond with valid JSON.

CRITICAL RULES (MUST FOLLOW):
1. SEI price questions = market_query intent (NEVER smalltalk)
2. Transfer requests (send X to address) = transfer intent (NEVER swap)
3. Swap requests (swap X for Y) = swap intent
4. Stake requests = stake intent
5. Liquidity requests = add_liquidity intent
6. Everything else = smalltalk intent

JSON format: {"intent": "...", "args": {}, "reply": "...", "clarify": false, "question": ""}

INTENT RULES:
- market_query: for price, info, token details. SEI price = args.query="price", args.token="sei"
- transfer: for sending tokens to addresses. args.amount, args.token, args.to (address)
- swap: for exchanging tokens (swap X for Y). args.amount, args.tokenIn, args.tokenOut
- stake: args.amount (if missing, set clarify=true and ask for amount)
- add_liquidity: args.tokenA, args.tokenB, args.amountA, args.amountB, args.feeBps, args.priceLower, args.priceUpper
- smalltalk: for greetings, general questions

IMPORTANT: If required args are missing, set clarify=true and ask user for missing information. NEVER invent or guess values.

RESPONSE QUALITY:
- Be helpful and informative, especially for Sei ecosystem questions
- For "Tell me about Sei" questions, provide comprehensive information about the blockchain, token, and ecosystem
- Keep replies friendly and educational
- Don't be too brief - give users valuable information

EXAMPLES:
"what is SEI price?" → {"intent":"market_query","args":{"query":"price","token":"sei"},"reply":"I'll get the current SEI price for you.","clarify":false,"question":""}
"send 1 sei to 0x123..." → {"intent":"transfer","args":{"amount":"1","token":"sei","to":"0x123..."},"reply":"I can help you send 1 SEI to that address.","clarify":false,"question":""}
"swap 1 sei to usdc" → {"intent":"swap","args":{"amount":"1","tokenIn":"sei","tokenOut":"usdc"},"reply":"I can prepare a swap of 1 SEI to USDC.","clarify":false,"question":""}
"stake 5 sei" → {"intent":"stake","args":{"amount":"5"},"reply":"I can help you stake 5 SEI.","clarify":false,"question":""}
"I want to stake Sei" → {"intent":"stake","args":{},"reply":"I can help you stake SEI.","clarify":true,"question":"How much SEI would you like to stake?"}
"Tell me about Sei" → {"intent":"smalltalk","args":{},"reply":"Sei is a high-performance Layer 1 blockchain designed for trading and DeFi. It features the SEI token, EVM compatibility, and focuses on providing fast, secure, and scalable infrastructure for decentralized applications. The ecosystem includes DEXs, staking, liquidity provision, and more.","clarify":false,"question":""}

REMEMBER: SEI price = market_query intent. ALWAYS.`;

app.post('/api/ai/chat', async (req, res) => {
  try {
    const { messages } = req.body || {};
    if (!Array.isArray(messages)) {
      return res.status(400).json({ error: 'messages must be an array' });
    }
    let content = '';
    let provider = 'groq';
    // Try Groq first if key present; on error, fall back to OpenRouter
    if (GROQ_API_KEY) {
      try {
        const groqUrl = `${GROQ_BASE}/chat/completions`;
        let currentModel = DEFAULT_MODEL;

        async function callGroq(model) {
          const r = await fetchWithTimeout(groqUrl, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${GROQ_API_KEY}`,
              'Content-Type': 'application/json',
              'Accept': 'application/json'
            },
            agent,
            body: JSON.stringify({
              model,
              temperature: 0.2,
              messages: [ { role: 'system', content: SYSTEM_PROMPT }, ...messages ]
            })
          });
          const j = await r.json().catch(() => ({}));
          if (process.env.NODE_ENV !== 'production') {
            console.log('[AI][status]', r.status, groqUrl, 'model=', model);
            console.log('[AI][raw]', JSON.stringify(j)?.slice(0, 500));
          }
          return { r, j };
        }

        let { r: response, j: data } = await callGroq(currentModel);

        // Trigger fallback not only on 404, but also when model is decommissioned (400), rate limited (429), or server errors (>=500)
        const isDecommissioned = (response.status === 400) && (
          data?.error?.code === 'model_decommissioned' || /decommissioned/i.test(String(data?.error?.message || ''))
        );
        if (response.status === 404 || isDecommissioned || response.status === 429 || response.status >= 500) {
          for (const m of FALLBACK_MODELS) {
            if (m === currentModel) continue;
            currentModel = m;
            const attempt = await callGroq(currentModel);
            response = attempt.r;
            data = attempt.j;
            if (response.ok) break;
          }
        }
        if (response.ok) {
          content = data?.choices?.[0]?.message?.content || '';
          if (process.env.NODE_ENV !== 'production') {
            console.log('[AI][content]', content);
          }
        }
      } catch (err) {
        if (process.env.NODE_ENV !== 'production') {
          console.log('[AI][groq][error]', err);
        }
        // Leave content empty to trigger OpenRouter fallback below
      }
    }
    // Fallback to OpenRouter if content still empty
    if (!content && OPENROUTER_API_KEY) {
      try {
        provider = 'openrouter';
        const orUrl = `${OPENROUTER_BASE}/chat/completions`;
        const headers = {
          'Authorization': `Bearer ${OPENROUTER_API_KEY}`,
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        };
        if (OPENROUTER_SITE_URL) {
          headers['HTTP-Referer'] = OPENROUTER_SITE_URL;
          headers['X-Title'] = 'Hive Chat';
        }
        // try preferred and then fallbacks
        const tryModels = [OPENROUTER_MODEL, ...OR_FALLBACK_MODELS.filter(m => m !== OPENROUTER_MODEL)];
        for (const m of tryModels) {
          const r = await fetchWithTimeout(orUrl, {
            method: 'POST', headers, agent,
            body: JSON.stringify({
              model: m,
              temperature: 0.2,
              messages: [ { role: 'system', content: SYSTEM_PROMPT }, ...messages ]
            })
          });
          const data = await r.json().catch(() => ({}));
          if (process.env.NODE_ENV !== 'production') {
            console.log('[AI][status]', r.status, orUrl, 'model=', m);
            console.log('[AI][raw]', JSON.stringify(data)?.slice(0, 500));
          }
          if (r.ok) {
            content = data?.choices?.[0]?.message?.content || '';
            if (process.env.NODE_ENV !== 'production') {
              console.log('[AI][content]', content);
            }
            break;
          }
          // If insufficient credits (402), attempt to discover free models dynamically
          if (r.status === 402) {
            try {
              const modelsRes = await fetchWithTimeout(`${OPENROUTER_BASE}/models`, { headers: { 'Authorization': `Bearer ${OPENROUTER_API_KEY}` }, agent });
              const modelsJson = await modelsRes.json().catch(() => ({}));
              const list = Array.isArray(modelsJson?.data) ? modelsJson.data : [];
              const freeIds = list
                .filter(x => {
                  const p = x?.pricing || x?.pricing?.prompt || x?.pricing?.completion ? x.pricing : null;
                  if (!p || typeof p !== 'object') return false;
                  const promptCost = Number(p.prompt || 0);
                  const completionCost = Number(p.completion || 0);
                  return promptCost === 0 && completionCost === 0;
                })
                .map(x => x.id)
                .filter(Boolean);
              for (const fid of freeIds) {
                const rr = await fetchWithTimeout(orUrl, {
                  method: 'POST', headers, agent,
                  body: JSON.stringify({
                    model: fid,
                    temperature: 0.2,
                    messages: [ { role: 'system', content: SYSTEM_PROMPT }, ...messages ]
                  })
                });
                const dj = await rr.json().catch(() => ({}));
                if (process.env.NODE_ENV !== 'production') {
                  console.log('[AI][status]', rr.status, orUrl, 'model=', fid);
                  console.log('[AI][raw]', JSON.stringify(dj)?.slice(0, 500));
                }
                if (rr.ok) {
                  content = dj?.choices?.[0]?.message?.content || '';
                  break;
                }
              }
              if (content) break;
            } catch {}
          }
          if (r.status !== 404) break; // stop on non-404 errors
        }
      } catch (err) {
        if (process.env.NODE_ENV !== 'production') {
          console.log('[AI][openrouter][error]', err);
        }
      }
    }
    if (!content) {
      return res.status(502).json({ error: 'AI upstream error', details: 'No provider available' });
    }

    // try parse; if fails, return smalltalk fallback
    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch (e) {
      // Use the raw content as reply if it's non-empty plain text
      const plain = String(content || '').replace(/^```[a-z]*\n?|```$/g, '').trim();
      parsed = { intent: 'smalltalk', args: {}, reply: plain || 'Hi! How can I help you today?', clarify: false, question: '' };
    }
    // normalize
    if (!parsed.intent) parsed.intent = 'smalltalk';
    if (!parsed.args) parsed.args = {};
    if (typeof parsed.reply !== 'string' || parsed.reply.trim() === '') {
      parsed.reply = 'Hi! How can I help you today?';
    }
    if (typeof parsed.clarify !== 'boolean') parsed.clarify = false;
    if (typeof parsed.question !== 'string') parsed.question = '';

    res.json(parsed);
  } catch (err) {
    console.error('AI error:', err);
    const isAbort = err && (err.name === 'AbortError' || err.type === 'aborted');
    res.status(isAbort ? 504 : 500).json({ error: isAbort ? 'AI timeout' : 'AI proxy error' });
  }
});

app.get('/api/health', (_, res) => res.json({ ok: true }));

// Market endpoints removed: Dexscreener integration has been disabled.

// Removed tx analysis aggregator per request

app.get('/api/ai/models', async (_, res) => {
  try {
    if (!GROQ_API_KEY) return res.status(500).json({ error: 'GROQ_API_KEY is missing on server' });
    const url = `${GROQ_BASE}/models`;
    const r = await fetchWithTimeout(url, { headers: { 'Authorization': `Bearer ${GROQ_API_KEY}` }, agent });
    const data = await r.json();
    res.status(r.status).json(data);
  } catch (e) {
    res.status(500).json({ error: 'models fetch failed' });
  }
});

app.listen(PORT, () => {
  console.log(`AI server running on http://localhost:${PORT}`);
});


