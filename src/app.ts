import './polyfills';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Application, Request, Response } from 'express';
import globalErrorHandler from './app/middleware/globalErrorHandler';
import notFound from './app/middleware/notFound';
import passport from 'passport';
import './app/utiils/passport';
import { rateLimit } from 'express-rate-limit';
import router from './app/routes';
import config from './app/config';

const app: Application = express();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use(passport.initialize());

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || config.cors_origins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
    exposedHeaders: ['set-cookie'],
  }),
);

app.use(limiter);

app.get('/', (_req: Request, res: Response) => {
  res.json({
    success: true,
    message: 'ChatFlow API Server is running',
  });
});

app.get('/health', (_req: Request, res: Response) => {
  res.json({
    success: true,
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

app.get(
  '/protected',
  passport.authenticate('jwt', { session: false }),
  (_req, res) => {
    res.json({
      message: 'welcome to the protected route!',
    });
  },
);

app.use('/', router);

app.use(globalErrorHandler);

app.use(notFound);

export default app;
