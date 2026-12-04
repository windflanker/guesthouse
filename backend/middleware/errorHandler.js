export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function fail(status, message) {
  throw new HttpError(status, message);
}

export function notFound(req, res) {
  res.status(404).json({ error: 'Not found' });
}

// Never leak internals: anything that is not a deliberate HttpError becomes a generic message.
export function errorHandler(err, req, res, next) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large.' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request.' });
  if (err?.message === 'CORS') return res.status(403).json({ error: 'Forbidden.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}
