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

const refused = (status: number) => Response.json({ error: 'Not allowed' }, { status });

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
  if (type.startsWith('multipart/form-data')) {
    return Response.json(await addPaprikaPhotoAction(await request.formData()));
  }
  if (!type.startsWith('application/json')) return refused(415);
  const step = (await request.json().catch(() => null)) as Step | null;
  const answer =
    typeof step === 'object' && step !== null ? await runStep(step, viewer.userId) : null;
  return answer === null ? refused(400) : Response.json(answer);
}
