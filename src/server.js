import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { router } from './routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

// Necessário atrás de proxy (Vercel, Render) para o req.ip real chegar no rate limit.
app.set('trust proxy', 1);

/* CSP desligada porque o formulário carrega Tailwind, React, Babel,
   Font Awesome e Google Fonts por CDN. Se um dia o front virar build
   local, ligue a CSP de volta. */
app.use(helmet({ contentSecurityPolicy: false }));

app.use(cors({
  origin: process.env.CORS_ORIGIN?.split(',').map(s => s.trim()) || '*',
}));

/* O campo aberto não tem limite de caracteres, mas o corpo inteiro tem
   teto — é isso que impede alguém de despejar megabytes no banco. */
app.use(express.json({ limit: process.env.LIMITE_CORPO || '256kb' }));

// Máximo de envios por IP.
app.use('/api/respostas', rateLimit({
  windowMs: (Number(process.env.RATE_LIMIT_MINUTOS) || 15) * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_MAX) || 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method !== 'POST',
  message: { erro: 'Muitos envios. Tente novamente em alguns minutos.' },
}));

app.use('/api', router);

// Serve o formulário.
app.use(express.static(path.join(__dirname, '..', 'public')));

// Corpo maior que o teto cai aqui com um erro legível.
app.use((err, _req, res, next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ erro: 'Resposta muito longa. Reduza o texto e tente novamente.' });
  }
  if (err) {
    console.error('[erro]', err);
    return res.status(500).json({ erro: 'Erro interno.' });
  }
  next();
});

/* Na Vercel cada requisição roda numa função serverless: a plataforma
   importa este arquivo e usa o export default. Não existe porta para
   escutar, e chamar listen() ali causa erro no deploy. Localmente,
   VERCEL não existe e o servidor sobe normalmente. */
if (!process.env.VERCEL) {
  const PORTA = process.env.PORT || 3000;
  app.listen(PORTA, () => {
    console.log(`Formulário: http://localhost:${PORTA}`);
    console.log(`API:        http://localhost:${PORTA}/api`);
  });
}

export default app;