import { createServer } from 'http';
import { readFile, stat } from 'fs/promises';
import { createReadStream } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = process.env.PORT || 3000;

function jsonResponse(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

const contentTypeByExt = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function randomId() {
  return crypto.randomBytes(8).toString('hex');
}

function hasOpenAI() {
  return Boolean(process.env.OPENAI_API_KEY && typeof fetch === 'function');
}

async function callOpenAI(messages, { responseFormat = 'json' } = {}) {
  if (!hasOpenAI()) {
    throw new Error('OpenAI not configured');
  }
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const resp = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      messages,
      response_format: responseFormat === 'json' ? { type: 'json_object' } : undefined
    })
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`OpenAI HTTP ${resp.status}: ${text}`);
  }
  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content ?? '';
  return content;
}

const questionBank = {
  'frontend': [
    { q: 'Explain the difference between SSR, SSG, and CSR. When would you choose each?', keywords: ['SSR', 'SSG', 'CSR', 'trade-offs', 'SEO', 'latency'] },
    { q: 'How does the browser rendering pipeline work from HTML/CSS/JS to pixels?', keywords: ['parse', 'layout', 'paint', 'composite', 'reflow', 'repaint'] },
    { q: 'What are common causes of memory leaks in React apps and how do you prevent them?', keywords: ['event listeners', 'closures', 'timers', 'refs', 'cleanup', 'useEffect'] },
    { q: 'Describe how to implement debouncing and throttling. When to use which?', keywords: ['debounce', 'throttle', 'rate limit', 'leading', 'trailing'] },
    { q: 'How would you design a component library API for accessibility and theming?', keywords: ['ARIA', 'keyboard', 'focus', 'tokens', 'CSS variables', 'composition'] }
  ],
  'backend': [
    { q: 'Explain the differences between horizontal and vertical scaling. What app changes are needed for each?', keywords: ['stateless', 'load balancer', 'shared nothing', 'threads', 'cpu', 'memory'] },
    { q: 'How does a relational join work under the hood? Compare nested loop, hash join, and merge join.', keywords: ['nested loop', 'hash join', 'merge join', 'indexes', 'cardinality'] },
    { q: 'Design a rate limiter for an API. Discuss algorithms and trade-offs.', keywords: ['token bucket', 'leaky bucket', 'sliding window', 'Redis', 'consistency'] },
    { q: 'Explain idempotency in APIs and how to implement it.', keywords: ['idempotency key', 'dedupe', 'retry', 'conflict', 'POST vs PUT'] },
    { q: 'Walk through how HTTPS works including TLS handshake.', keywords: ['handshake', 'certificates', 'symmetric', 'asymmetric', 'HMAC'] }
  ],
  'data-science': [
    { q: 'Bias-variance trade-off: explain and give examples of high bias and high variance models.', keywords: ['overfitting', 'underfitting', 'regularization', 'model complexity'] },
    { q: 'How does gradient boosting differ from random forests?', keywords: ['ensembles', 'boosting', 'bagging', 'residuals', 'trees'] },
    { q: 'Explain precision, recall, F1, and when to prioritize each.', keywords: ['confusion matrix', 'false positives', 'false negatives', 'threshold'] },
    { q: 'Describe cross-validation strategies and leakage pitfalls.', keywords: ['k-fold', 'stratified', 'time-series', 'leakage'] },
    { q: 'How do you handle class imbalance?', keywords: ['resampling', 'SMOTE', 'threshold', 'metrics'] }
  ],
  'product-manager': [
    { q: 'How do you prioritize a backlog with conflicting stakeholder demands?', keywords: ['RICE', 'impact', 'effort', 'OKRs', 'roadmap'] },
    { q: 'Design a metrics framework for a new feature launch.', keywords: ['North Star', 'leading', 'lagging', 'guardrail', 'activation'] },
    { q: 'Tell me about a time you handled a missed deadline. How did you communicate?', keywords: ['stakeholders', 'risk', 'mitigation', 'postmortem'] },
    { q: 'How would you evaluate product-market fit for an early product?', keywords: ['retention', 'cohorts', 'NPS', 'qualitative'] },
    { q: 'Write a PRD outline for improving onboarding.', keywords: ['scope', 'goals', 'success metrics', 'risks'] }
  ]
};

function pickQuestion(role) {
  const bank = questionBank[role] || questionBank['frontend'];
  return bank[Math.floor(Math.random() * bank.length)];
}

function keywordScore(answerText, keywords) {
  const hay = (answerText || '').toLowerCase();
  let hits = 0;
  for (const kw of keywords) {
    if (hay.includes(kw.toLowerCase())) hits += 1;
  }
  const ratio = keywords.length ? hits / keywords.length : 0;
  return Math.round(ratio * 10);
}

function sanitizeLevel(levelRaw) {
  const level = String(levelRaw || '').toLowerCase();
  if (['junior', 'mid', 'senior'].includes(level)) return level;
  return 'mid';
}

function sanitizeRole(roleRaw) {
  const role = String(roleRaw || '').toLowerCase();
  if (questionBank[role]) return role;
  return 'frontend';
}

function ensureJson(text) {
  try {
    return JSON.parse(text);
  } catch (_) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end !== -1) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch (_) {
        return null;
      }
    }
    return null;
  }
}

async function generateQuestionWithAI({ role, level, conversation }) {
  if (!hasOpenAI()) {
    const picked = pickQuestion(role);
    return { question: picked.q, topic: role, rubricKeywords: picked.keywords };
  }
  const system = {
    role: 'system',
    content: `You are a rigorous ${role} interviewer. Level: ${level}. Ask one challenging interview question at a time. Return strict JSON with keys: question (string), topic (string), rubricKeywords (string[]).`
  };
  const user = { role: 'user', content: 'Generate the next interview question now.' };
  const content = await callOpenAI([system, ...(conversation || []), user], { responseFormat: 'json' });
  const json = ensureJson(content);
  if (!json || !json.question) {
    const picked = pickQuestion(role);
    return { question: picked.q, topic: role, rubricKeywords: picked.keywords };
  }
  return json;
}

async function evaluateAnswerWithAI({ role, level, question, answer, rubricKeywords }) {
  if (!hasOpenAI()) {
    const score = keywordScore(answer, rubricKeywords || []);
    return {
      score,
      strengths: score > 6 ? ['Covered many key points'] : ['Some relevant points mentioned'],
      improvements: score < 9 ? ['Add more depth and specific examples'] : [],
      modelAnswer: 'Provide a structured explanation touching on the rubric keywords.',
    };
  }
  const system = {
    role: 'system',
    content: `You are evaluating a ${role} candidate. Level: ${level}. Score from 0-10. Return strict JSON with keys: score (0-10), strengths (string[]), improvements (string[]), modelAnswer (string).`
  };
  const user = {
    role: 'user',
    content: `Question: ${question}\nRubric keywords: ${(rubricKeywords || []).join(', ')}\nCandidate answer: ${answer}`
  };
  const content = await callOpenAI([system, user], { responseFormat: 'json' });
  const json = ensureJson(content);
  if (!json || typeof json.score !== 'number') {
    const score = keywordScore(answer, rubricKeywords || []);
    return {
      score,
      strengths: ['Mentioned some relevant ideas'],
      improvements: ['Explain trade-offs and give concrete examples'],
      modelAnswer: 'A concise, structured explanation addressing the rubric.',
    };
  }
  return json;
}

async function handleStart(req, res, body) {
  const role = sanitizeRole(body?.role);
  const level = sanitizeLevel(body?.level);
  const conversation = Array.isArray(body?.conversation) ? body.conversation : [];
  const startQuestion = await generateQuestionWithAI({ role, level, conversation });
  const sessionId = randomId();
  jsonResponse(res, 200, { sessionId, role, level, question: startQuestion });
}

async function handleAnswer(req, res, body) {
  const role = sanitizeRole(body?.role);
  const level = sanitizeLevel(body?.level);
  const question = body?.question?.question || body?.question;
  const rubricKeywords = body?.question?.rubricKeywords || [];
  const answer = String(body?.answer || '');
  const conversation = Array.isArray(body?.conversation) ? body.conversation : [];

  const evaluation = await evaluateAnswerWithAI({ role, level, question, answer, rubricKeywords });

  // Extend conversation summary for next question generation
  const augmentedConversation = [
    ...conversation,
    { role: 'assistant', content: `Interviewer asked: ${question}` },
    { role: 'user', content: `Candidate answered: ${answer}` },
    { role: 'assistant', content: `Feedback score: ${evaluation.score}/10. Strengths: ${(evaluation.strengths||[]).join('; ')}. Improvements: ${(evaluation.improvements||[]).join('; ')}.` }
  ];

  const next = await generateQuestionWithAI({ role, level, conversation: augmentedConversation });

  jsonResponse(res, 200, { evaluation, nextQuestion: next });
}

async function serveStatic(req, res, urlPath) {
  let resolvedPath = urlPath;
  if (resolvedPath === '/' || resolvedPath === '') {
    resolvedPath = '/index.html';
  }
  const filePath = path.normalize(path.join(PUBLIC_DIR, resolvedPath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  try {
    const st = await stat(filePath);
    if (st.isDirectory()) {
      return serveStatic(req, res, path.join(resolvedPath, 'index.html'));
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = contentTypeByExt[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': st.size });
    createReadStream(filePath).pipe(res);
  } catch (err) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > 1e6) {
        reject(new Error('Body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

const server = createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host}`);
    const urlPath = urlObj.pathname;

    if (req.method === 'POST' && urlPath === '/api/start') {
      const body = await parseJsonBody(req);
      return handleStart(req, res, body);
    }
    if (req.method === 'POST' && urlPath === '/api/answer') {
      const body = await parseJsonBody(req);
      return handleAnswer(req, res, body);
    }

    if (req.method === 'GET') {
      return serveStatic(req, res, urlPath);
    }

    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
  } catch (err) {
    console.error('Server error', err);
    jsonResponse(res, 500, { error: 'Internal Server Error', detail: String(err?.message || err) });
  }
});

server.listen(PORT, () => {
  console.log(`Mock Interview server listening on http://localhost:${PORT}`);
  if (!hasOpenAI()) {
    console.log('OpenAI not configured. Running in offline heuristic mode. Set OPENAI_API_KEY to enable AI.');
  }
});