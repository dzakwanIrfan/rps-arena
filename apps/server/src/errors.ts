import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { AgsError } from './ags/agsError.js';

// A refusal the API answers on purpose (403 not a member, 409 already moved), with a stable code for the client.
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export function handleError(error: FastifyError | HttpError | AgsError | Error, request: FastifyRequest, reply: FastifyReply) {
  if (error instanceof HttpError) return reply.code(error.statusCode).send({ error: error.code, message: error.message });
  if (error instanceof AgsError) {
    // SECURITY: log the AGS error code and endpoint only; never headers or bodies.
    request.log.warn({ status: error.status, errorCode: error.errorCode, endpoint: error.endpoint }, 'AGS call failed');
    const forbidden = error.status === 403;
    return reply.code(502).send({
      error: forbidden ? 'ags_forbidden' : 'ags_unavailable',
      message: forbidden ? 'The backend lacks an AGS permission; see docs/admin-portal-checklist.md.' : 'An AGS call failed; try again.',
    });
  }
  return reply.send(error);
}
