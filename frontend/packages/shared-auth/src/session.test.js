import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

// Minimal browser globals: the session module reads window.location and localStorage.
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
};
globalThis.window = { location: { pathname: '/', href: '' } };

const { getSessionScope, isAgentPortalPath, isAuthenticated } = await import('./session.js');
const { redirectToPortal, getPortalLoginUrl } = await import('./redirect.js');

const AGENT_LIST = '/internal-user/vc/reports/operations/agent-list';
const at = (pathname) => { window.location.pathname = pathname; window.location.href = ''; };

describe('agent portal path matching', () => {
  beforeEach(() => store.clear());

  it('keeps the internal session on Reports > Operations > Agent List (B9)', () => {
    at(AGENT_LIST);
    assert.equal(getSessionScope(), 'internal');
  });

  it('uses the agent session on agent portal paths', () => {
    for (const path of ['/agent', '/agent/', '/agent/login', '/agent/sof', '/agent/port-cost', '/ops/agent/sof']) {
      at(path);
      assert.equal(getSessionScope(), 'agent', path);
      assert.equal(isAgentPortalPath(path), true, path);
    }
  });

  it('does not treat look-alike paths as agent paths', () => {
    for (const path of ['/agentx', '/internal-user/vc/ops/agency-letter', AGENT_LIST]) {
      assert.equal(isAgentPortalPath(path), false, path);
    }
  });

  it('sends an internal user on Agent List to the portal login, and an agent to /agent/login', () => {
    at(AGENT_LIST);
    redirectToPortal();
    assert.equal(window.location.href, getPortalLoginUrl());
    at('/agent/sof');
    redirectToPortal();
    assert.equal(window.location.href, '/agent/login');
  });

  it('does not let an agent-only session count as signed in on Agent List', () => {
    store.set('auth_token_agent', 'agent-token');
    store.set('auth_expires_at_agent', String(Date.now() + 60_000));
    at(AGENT_LIST);
    assert.equal(isAuthenticated(), false);
  });
});
