import { Request } from 'express';
import passport from 'passport';
import passportJWT from 'passport-jwt';
import config from '../config';

const JWTStrategy = passportJWT.Strategy;
const secret = config.jwt_secret || 'secret';

export const tokenExtractor = (req: Request) => {
  let jwt: string | null = null;

  if (req && req.headers && req.headers.authorization) {
    const authHeader = req.headers.authorization;
    if (authHeader.startsWith('Bearer ')) {
      jwt = authHeader.substring(7).trim();
    } else {
      jwt = authHeader.trim();
    }
  }

  if (!jwt && req && req.cookies && req.cookies['accessToken']) {
    jwt = req.cookies['accessToken'];
  }

  return jwt;
};

passport.use(
  'jwt',
  new JWTStrategy(
    {
      jwtFromRequest: tokenExtractor,
      secretOrKey: secret,
    },
    (jwtPayload, done) => {
      if (!jwtPayload || !jwtPayload.userId) {
        return done(null, false);
      }
      if (jwtPayload.exp && Date.now() >= jwtPayload.exp * 1000) {
        return done(null, false);
      }
      return done(null, jwtPayload);
    },
  ),
);

export {};
