import { getViewer } from '../../../../lib/auth/session';
import { isRunId } from '../../../../lib/import-log/ids';
import { pendingLinks, startRun, stopRun } from '../../../../lib/import-log/progress-db';
import type { Step } from '../../../../lib/import-log/step-client';
import { canManageRecipes } from '../../../../lib/recipes/access';
import { idleImportForm, type ImportFormState } from '../../../../lib/recipes/import/state';
import { importRecipeAction } from '../actions';
import { importInstagramPostsAction } from '../instagram-actions';
import { addPaprikaPhotoAction, importPaprikaBatchAction } from '../paprika-actions';

// The steps of a background import (see lib/import-log/step-client.ts). Only
// admin and editor members, and only from this site: an Instagram or link step
// fetches pages on the server. Each importer checks the role and its input
// again, and row-level security decides what may be written.

// One Instagram step stops starting new fetches after 45 seconds. Seconds.
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

/** No step is larger: a photo is at most 900 kB, and a batch of recipes far less. */
const MAX_BODY_BYTES = 1_200_000;

const answer = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const refused = (status: number) => answer({ error: 'Not allowed' }, status);

/** The body, or null when it is larger than a step may be. */
async function readBody(request: Request): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return null;
  // The header may be missing or wrong, so count what arrives too.
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (;;) {
    const read = await reader?.read();
    if (read === undefined || read.done) break;
    size += read.value.length;
    if (size > MAX_BODY_BYTES) {
      await reader?.cancel();
      return null;
    }
    chunks.push(read.value);
  }
  return new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer());
}

/** A browser sends `Origin` with every POST. Another site's is refused. */
function fromThisSite(request: Request): boolean {
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  try {
    return origin !== null && new URL(origin).host === host;
  } catch {
    return false;
  }
}

async function runStep(step: Step, userId: string): Promise<unknown> {
  switch (step.op) {
    case 'start':
      return isRunId(step.runId) ? { ok: await startRun(step) } : { ok: false };
    case 'stop':
      if (isRunId(step.runId)) await stopRun(step.runId);
      return { ok: true };
    case 'links':
      return { links: isRunId(step.runId) ? await pendingLinks(step.runId, userId) : null };
    case 'instagram':
      return importInstagramPostsAction(step.input);
    case 'paprika':
      return importPaprikaBatchAction(step.input);
    case 'link': {
      const form = new FormData();
      form.set('url', String(step.url));
      // Only the attempt number of the last answer is read.
      const previous = {
        status: 'ready',
        attempt: Number(step.attempt) || 0,
      } as unknown as ImportFormState;
      return importRecipeAction(step.attempt ? previous : idleImportForm, form);
    }
    default:
      return null;
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return refused(403);
  const viewer = await getViewer();
  if (viewer.kind !== 'member' || !canManageRecipes(viewer.role)) {
    return refused(viewer.kind === 'signed-out' ? 401 : 403);
  }

  const type = request.headers.get('content-type') ?? '';
  const photo = type.startsWith('multipart/form-data');
  if (!photo && !type.startsWith('application/json')) return refused(415);
  const body = await readBody(request);
  if (body === null) return refused(413);

  if (photo) {
    const form = await new Response(body, { headers: { 'content-type': type } })
      .formData()
      .catch(() => null);
    return form === null ? refused(400) : answer(await addPaprikaPhotoAction(form));
  }
  let step: Step | null = null;
  try {
    step = JSON.parse(new TextDecoder().decode(body)) as Step;
  } catch {
    return refused(400);
  }
  const result =
    typeof step === 'object' && step !== null ? await runStep(step, viewer.userId) : null;
  return result === null ? refused(400) : answer(result);
}
