import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import multer from 'multer';
import { appContext, runAsRequestUser } from './config.js';
import { ticketUpload } from './utils/ticketAttachments.js';

const envUserId = process.env.USER_ID || '1';

/** Express app shaped like routes/api.js: the auth step sets the signed-in user from a header. */
async function withApp(routes, fn) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => runAsRequestUser(req.headers['x-test-user'], next));
  routes(app);
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const fieldsOnlyForm = () => {
  const form = new FormData();
  form.append('payload', '{}');
  return form;
};

describe('appContext.userId follows the signed-in user of the request', () => {
  it('outside a request it is the env USER_ID, as before', () => {
    assert.equal(appContext.userId, envUserId);
  });

  it('inside a request it is that user, also after an await', async () => {
    await runAsRequestUser(126, async () => {
      assert.equal(appContext.userId, '126');
      await new Promise((resolve) => setTimeout(resolve, 5));
      assert.equal(appContext.userId, '126');
    });
    assert.equal(appContext.userId, envUserId);
  });

  it('two requests running at the same time each keep their own user', async () => {
    await withApp((app) => {
      app.post('/slow', async (req, res) => {
        await new Promise((resolve) => setTimeout(resolve, Number(req.body.wait)));
        res.json({ userId: appContext.userId });
      });
    }, async (base) => {
      const post = (user, wait) => fetch(`${base}/slow`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-user': user },
        body: JSON.stringify({ wait }),
      }).then((r) => r.json());
      const [a, b] = await Promise.all([post('126', 40), post('128', 5)]);
      assert.deepEqual([a.userId, b.userId], ['126', '128']);
    });
  });

  it('an upload route (multer) still sees the signed-in user', async () => {
    await withApp((app) => {
      app.post('/upload', ticketUpload, (_req, res) => res.json({ userId: appContext.userId }));
    }, async (base) => {
      const res = await fetch(`${base}/upload`, { method: 'POST', headers: { 'x-test-user': '126' }, body: fieldsOnlyForm() });
      assert.equal((await res.json()).userId, '126');
    });
  });

  it('without keepRequestUser, multer would lose the user (why the upload middlewares are wrapped)', async () => {
    const bare = multer({ storage: multer.memoryStorage() }).array('mul_file', 10);
    await withApp((app) => {
      app.post('/bare', bare, (_req, res) => res.json({ userId: appContext.userId }));
    }, async (base) => {
      const res = await fetch(`${base}/bare`, { method: 'POST', headers: { 'x-test-user': '126' }, body: fieldsOnlyForm() });
      assert.equal((await res.json()).userId, envUserId);
    });
  });
});
