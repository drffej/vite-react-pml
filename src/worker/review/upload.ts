import { Hono } from 'hono';
import { PMLRuntime } from '../../shared/pml-engine';

export const reviewUpload = new Hono();

reviewUpload.post('/', async (c) => {
  const contentType = c.req.header('content-type') || '';
  if (!contentType.includes('multipart/form-data')) {
    return c.text('Invalid request: must be multipart/form-data', 400);
  }

  const formData = await c.req.formData();
  const file = formData.get('file') as File | null;
  const reviewer = formData.get('reviewer') as string | null;

  if (!file || !reviewer) {
    return c.text('Missing file or reviewer', 400);
  }

  const buffer = await file.arrayBuffer();
  const runtime = new PMLRuntime('ReviewUpload');
  runtime.injectInput('uploads', { reviewer, name: file.name, size: buffer.byteLength });

  runtime.settle();

  return c.json({
    status: 'ok',
    reviewer,
    fileName: file.name,
    fileSize: buffer.byteLength,
    runtime: runtime.getState(),
  });
});
