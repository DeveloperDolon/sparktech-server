import httpStatus from 'http-status';
import { NextFunction, Request, Response } from 'express';
import AppError from '../errors/AppError';
import { jwtHelpers } from '../helpers/jwtHelpers';
import config from '../config';
import { Secret } from 'jsonwebtoken';
import { tokenExtractor } from '../utiils/passport';
import { User } from '../modules/User/user.model';

export interface AuthRequestUser {
  userId: string;
  email: string;
}

const auth = () => {
  return async (
    req: Request & { user?: unknown },
    _res: Response,
    next: NextFunction,
  ) => {
    try {
      const token = tokenExtractor(req);

      if (!token) {
        throw new AppError(
          httpStatus.UNAUTHORIZED,
          'Authentication token is missing',
        );
      }

      const verifiedUser = jwtHelpers.verifyToken(
        token,
        config.jwt_secret as Secret,
      ) as AuthRequestUser;

      const userExists = await User.exists({ id: verifiedUser.userId });
      if (!userExists) {
        throw new AppError(httpStatus.UNAUTHORIZED, 'User no longer exists');
      }

      req.user = verifiedUser;

      next();
    } catch (error) {
      next(error);
    }
  };
};

export default auth;
