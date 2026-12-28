import { test, expect } from '@playwright/test';

test('C server checks the host and POST media type', async ({ request }) => {
  const foreign = await request.get('/api/health', { headers: { Host: 'localhost.example' } });
  expect(foreign.status()).toBe(400);
  const text = await request.post('/api/simulate', {
    data: '{}', headers: { 'Content-Type': 'text/plain' },
  });
  expect(text.status()).toBe(415);
  expect(text.headers()['access-control-allow-origin']).toBeUndefined();
  const json = await request.post('/api/simulate', {
    data: { as_of: '2027-01-05', manufacturing: true },
    headers: { 'Content-Type': 'Application/JSON; charset=utf-8' },
  });
  expect(json.status()).toBe(200);
});
