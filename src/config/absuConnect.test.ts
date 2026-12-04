import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ABSU_CONNECT_DOWNLOAD_PLACEHOLDER,
  ABSU_CONNECT_WEBSITE_PLACEHOLDER,
  getAbsuConnectLinks,
  resolveExternalActionUrl,
} from './absuConnect';

test('unconfigured placeholders and invalid links resolve safely as coming-soon', () => {
  assert.deepEqual(
    resolveExternalActionUrl(ABSU_CONNECT_WEBSITE_PLACEHOLDER, ABSU_CONNECT_WEBSITE_PLACEHOLDER),
    { configured: false, url: null }
  );
  assert.deepEqual(
    resolveExternalActionUrl(ABSU_CONNECT_DOWNLOAD_PLACEHOLDER, ABSU_CONNECT_DOWNLOAD_PLACEHOLDER),
    { configured: false, url: null }
  );
  assert.deepEqual(resolveExternalActionUrl('', ABSU_CONNECT_WEBSITE_PLACEHOLDER), {
    configured: false,
    url: null,
  });
  assert.deepEqual(resolveExternalActionUrl('javascript:alert(1)', ABSU_CONNECT_WEBSITE_PLACEHOLDER), {
    configured: false,
    url: null,
  });
  assert.deepEqual(resolveExternalActionUrl('not-a-valid-url', ABSU_CONNECT_DOWNLOAD_PLACEHOLDER), {
    configured: false,
    url: null,
  });
});

test('valid configured ABSU Connect URLs resolve cleanly for both website and Android download', () => {
  const links = getAbsuConnectLinks(
    'https://absuconnect.example.ng',
    'https://absuconnect.example.ng/downloads/absu-connect.apk'
  );
  assert.deepEqual(links.website, {
    configured: true,
    url: 'https://absuconnect.example.ng/',
  });
  assert.deepEqual(links.download, {
    configured: true,
    url: 'https://absuconnect.example.ng/downloads/absu-connect.apk',
  });
});
