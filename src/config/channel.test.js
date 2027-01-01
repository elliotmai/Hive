import test from 'node:test';
import assert from 'node:assert/strict';
import { channelOf, resolveApp, isPreviewOriginOf, APP_SITES, APP_PREVIEWS } from './channel.js';

test('the channel comes from the address', () => {
  assert.equal(channelOf('hive.flyingdoublemranch.com'), 'prod');
  assert.equal(channelOf('fridge-board-7u23.netlify.app'), 'prod');
  assert.equal(channelOf('localhost'), 'prod');
  assert.equal(channelOf('dev--fridge-board-7u23.netlify.app'), 'dev');
  assert.equal(channelOf('sandbox--fridge-board-7u23.netlify.app'), 'sandbox');
  assert.equal(channelOf('dev--fridge-board-7u23.netlify.app.evil.com'), 'prod');
  assert.equal(channelOf('dev--other.netlify.app'), 'prod');
});

test('apps open their branch deploy on a dev Hive, and stay put on the real one', () => {
  assert.deepEqual(resolveApp('learnleaf', 'https://learnleaf.flyingdoublemranch.com', 'prod'), { url: 'https://learnleaf.flyingdoublemranch.com', version: 'prod' });
  assert.deepEqual(resolveApp('learnleaf', 'https://learnleaf.flyingdoublemranch.com', 'dev'), { url: 'https://dev--learnleaf-organizer.netlify.app', version: 'dev' });
  assert.deepEqual(resolveApp('letseat', 'https://kitchen.flyingdoublemranch.com/events', 'sandbox'), { url: 'https://sandbox--mykitchenhub.netlify.app/events', version: 'sandbox' });
  assert.deepEqual(resolveApp('feedback', 'https://tickets.flyingdoublemranch.com/', 'dev'), { url: 'https://dev--ticketbooth.netlify.app', version: 'dev' });
});

test('an app hosted elsewhere opens its own development address on a preview Hive', () => {
  assert.deepEqual(resolveApp('canvas', 'https://live-canvas-eta.vercel.app', 'prod'), { url: 'https://live-canvas-eta.vercel.app', version: 'prod' });
  for (const c of ['dev', 'sandbox']) assert.deepEqual(resolveApp('canvas', 'https://live-canvas-eta.vercel.app', c), { url: APP_PREVIEWS.canvas, version: 'dev' });
});

test('an app with no branch deploy keeps its production address', () => {
  assert.deepEqual(resolveApp('aerologger', 'https://aero-logger.com', 'dev'), { url: 'https://aero-logger.com', version: 'prod' });
  assert.deepEqual(resolveApp('stimultrack', 'https://stimul.flyingdoublemranch.com', 'dev'), { url: 'https://stimul.flyingdoublemranch.com', version: 'prod' });
});

test('only an app’s own branch deploys count as its preview origins', () => {
  assert.ok(isPreviewOriginOf('learnleaf', 'https://dev--learnleaf-organizer.netlify.app'));
  assert.ok(isPreviewOriginOf('learnleaf', 'https://sandbox--learnleaf-organizer.netlify.app'));
  assert.ok(!isPreviewOriginOf('learnleaf', 'https://dev--mykitchenhub.netlify.app'));
  assert.ok(!isPreviewOriginOf('aerologger', 'https://dev--aero-logger.netlify.app'));
  assert.ok(Object.keys(APP_SITES).length >= 15);
});

test('every Hive app in its own repo opens its dev copy on the preview Hives', async () => {
  const { CATALOG } = await import('./catalog.js');
  for (const [id, a] of Object.entries(CATALOG)) {
    if (!/^https:\/\/hive-[a-z]+(-[a-z]+)?\.vercel\.app$/.test(a.url || '')) continue;
    assert.match(APP_PREVIEWS[id] || '', /^https:\/\/hive-[a-z]+-git-dev-/, id);
    assert.equal(resolveApp(id, a.url, 'prod').url, a.url);
  }
});
