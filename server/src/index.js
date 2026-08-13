import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { conversationsRouter } from './routes/conversations.js';

const app = express();
const PORT = process.env.PORT || 8787;

app.use(cors({ origin: process.env.CORS_ORIGIN || '*' }));
app.use(express.json());

app.get('/health', (_req, res) => res.json({ ok: true }));
app.use('/api/conversations', conversationsRouter);

// Centralized fallback error handler (e.g. malformed JSON bodies).
app.use((err, _req, res, _next) => {
  console.error('[unhandled]', err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Support AI backend listening on http://localhost:${PORT}`);
});
