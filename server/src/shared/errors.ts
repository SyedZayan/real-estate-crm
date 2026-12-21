import {ZodError} from 'zod';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code: string = 'APP_ERROR',
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required.') {
    super(401, message, 'UNAUTHORIZED');
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have permission to perform this action.') {
    super(403, message, 'FORBIDDEN');
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found.') {
    super(404, message, 'NOT_FOUND');
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource conflict.') {
    super(409, message, 'CONFLICT');
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'Invalid request.') {
    super(400, message, 'BAD_REQUEST');
  }
}

export function errorHandler(error: FastifyError, req: FastifyRequest, reply: FastifyReply) {
  if(error instanceof ZodError)return reply.status(400).send({error:'Invalid input.'});
  if (hasZodFastifySchemaValidationErrors(error)) {
    return reply.status(400).send({
      error: error.validation[0]?.message ?? 'Validation failed.',
      code: 'VALIDATION_ERROR',
      requestId: req.id,
      details: error.validation.map((issue) => ({
        path: issue.instancePath,
        message: issue.message,
      })),
    });
  }

  if (error instanceof AppError) {
    return reply.status(error.statusCode).send({
      error: error.message,
      code: error.code,
      requestId: req.id,
    });
  }

  const statusCode = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
  if (statusCode >= 500) {
    req.log.error({failure:error.name,code:error.code,route:req.routeOptions.url},'Request failed');
  }
  return reply.status(statusCode).send({
    error: statusCode >= 500 ? 'Internal server error.' : error.message,
    code: 'INTERNAL_ERROR',
    requestId: req.id,
  });
}
