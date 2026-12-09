import { compileSanitizer } from '@url-sanitize/core';
import { describe, expect, it } from 'vite-plus/test';

import { adguardToCatalog } from '../src/index.js';

const metadata = {
  version: 'test',
  hash: 'hash',
  fetchedAt: '2026-01-01T00:00:00.000Z',
  upstream: 'https://example.com/adguard.txt',
  license: 'LGPL-3.0-only'
};

describe('adguardToCatalog', () => {
  it('adapts generic, domain-scoped, denyallow, and value-sensitive removeparam rules', () => {
    const catalog = adguardToCatalog(
      {
        text: [
          '$removeparam=utm_source',
          '$removeparam=/^token=[A-Z]{3}/',
          '$removeparam=cid,domain=example.com|~keep.example',
          '$denyallow=excluded.example,removeparam=clickid'
        ].join('\n')
      },
      metadata
    );
    const sanitize = compileSanitizer(catalog);

    expect(sanitize('https://any.example/?utm_source=x&keep=1')).toMatchObject({
      kind: 'cleaned',
      url: 'https://any.example/?keep=1'
    });
    expect(sanitize('https://any.example/?token=AB').kind).toBe('unchanged');
    expect(sanitize('https://any.example/?token=ABC')).toMatchObject({ kind: 'cleaned' });
    expect(sanitize('https://example.com/?cid=1')).toMatchObject({ kind: 'cleaned' });
    expect(sanitize('https://keep.example/?cid=1').kind).toBe('unchanged');
    expect(sanitize('https://excluded.example/?clickid=1').kind).toBe('unchanged');
  });

  it('turns @@ allowlist lines into keep-param rules', () => {
    const catalog = adguardToCatalog(
      {
        text: [
          '$removeparam=utm_source',
          '$removeparam=utm_medium',
          '$removeparam=analytics_trace_id',
          '@@||archive.*^$removeparam',
          '@@||shop.example/authentication/$removeparam=analytics_trace_id',
          '@@$removeparam=utm_medium,domain=games.example',
          '@@||app.example^$app=~some.exe,removeparam=utm_source'
        ].join('\n')
      },
      metadata
    );
    expect(catalog.rules.filter((rule) => rule.kind === 'keep-param')).toHaveLength(4);
    const sanitize = compileSanitizer(catalog);

    // Bare `$removeparam`: every param kept, on any TLD of `archive.*`.
    expect(sanitize('https://web.archive.org/x?utm_source=a&utm_medium=b').kind).toBe('unchanged');
    expect(sanitize('https://archive.ph/x?utm_source=a').kind).toBe('unchanged');
    // `||host/path`: kept under the path only.
    expect(sanitize('https://shop.example/authentication/login?analytics_trace_id=1').kind).toBe(
      'unchanged'
    );
    expect(sanitize('https://shop.example/cart?analytics_trace_id=1')).toMatchObject({
      url: 'https://shop.example/cart'
    });
    // `domain=` scope keeps only the named param.
    expect(sanitize('https://games.example/?utm_medium=a&utm_source=b')).toMatchObject({
      url: 'https://games.example/?utm_medium=a'
    });
    // Modifiers before removeparam (`$app=~…,removeparam=`) are still parsed.
    expect(sanitize('https://app.example/?utm_source=a').kind).toBe('unchanged');
    // Elsewhere nothing is kept.
    expect(sanitize('https://other.example/?utm_source=a&utm_medium=b')).toMatchObject({
      url: 'https://other.example/'
    });
  });

  it('drops keep rules that never apply to a plain link', () => {
    // A keep rule wins over every strip rule, so one AdGuard limits to an app
    // or to XHRs must not keep its params on every link.
    const catalog = adguardToCatalog(
      {
        text: [
          '$removeparam=ocid',
          '@@||msn.example^$app=msedgewebview2.exe,removeparam=ocid',
          '@@||api.example/poi$removeparam=ocid,xmlhttprequest',
          '@@||shop.example/points$removeparam=ocid,app=com.shop.android'
        ].join('\n')
      },
      metadata
    );
    expect(catalog.rules.filter((rule) => rule.kind === 'keep-param')).toHaveLength(0);
    const sanitize = compileSanitizer(catalog);
    expect(sanitize('https://www.msn.example/news?ocid=x')).toMatchObject({
      url: 'https://www.msn.example/news'
    });
    expect(sanitize('https://api.example/poi?ocid=x')).toMatchObject({
      url: 'https://api.example/poi'
    });
  });

  it('scopes a keep rule to both its pattern and its domain= list', () => {
    const sanitize = compileSanitizer(
      adguardToCatalog(
        {
          text: [
            '$removeparam=utm_source',
            '$removeparam=elq',
            '@@/embed/comments^$removeparam,~third-party,domain=news.example|blog.example',
            '@@/e/er?$removeparam=elq,domain=mail.example',
            '@@||example.org/app$removeparam=utm_source,domain=m.example.org',
            '@@||rpc.example.net/api$removeparam,domain=web.example.net',
            '@@||go.example.link^$removeparam=utm_source,domain=go.example.link'
          ].join('\n')
        },
        metadata
      )
    );

    // Comment embeds on the listed sites keep every param, nothing else does.
    expect(sanitize('https://news.example/embed/comments/1?utm_source=a').kind).toBe('unchanged');
    expect(sanitize('https://www.blog.example/x/embed/comments?utm_source=a').kind).toBe(
      'unchanged'
    );
    expect(sanitize('https://news.example/article?utm_source=a')).toMatchObject({
      url: 'https://news.example/article'
    });
    expect(sanitize('https://other.example/embed/comments?utm_source=a')).toMatchObject({
      url: 'https://other.example/embed/comments'
    });
    // A plain pattern: on the listed host, only under the path.
    expect(sanitize('https://mail.example/e/er?elq=1').kind).toBe('unchanged');
    expect(sanitize('https://mail.example/page?elq=1')).toMatchObject({
      url: 'https://mail.example/page'
    });
    // `||host/path` + domain=: the narrower host, under the path.
    expect(sanitize('https://m.example.org/app/x?utm_source=a').kind).toBe('unchanged');
    expect(sanitize('https://example.org/app/x?utm_source=a')).toMatchObject({
      url: 'https://example.org/app/x'
    });
    expect(sanitize('https://m.example.org/other?utm_source=a')).toMatchObject({
      url: 'https://m.example.org/other'
    });
    // Disjoint hosts: the rule never applies to a link, on either host.
    expect(sanitize('https://web.example.net/?utm_source=a')).toMatchObject({
      url: 'https://web.example.net/'
    });
    expect(sanitize('https://rpc.example.net/api?utm_source=a')).toMatchObject({
      url: 'https://rpc.example.net/api'
    });
    // Same host on both sides: unchanged scope.
    expect(sanitize('https://go.example.link/x?utm_source=a').kind).toBe('unchanged');
  });

  it('leaves strip rules on the old host patterns until they are reviewed', () => {
    // `example.*` strip rules and `||host/dir/` rules with a longer path have
    // never matched. Reviving them unreviewed changed defaults (Amazon
    // affiliate tags got stripped), so only keep rules get the fix for now.
    const sanitize = compileSanitizer(
      adguardToCatalog(
        {
          text: ['||shop.example/auth/$removeparam=source', '||amazon.*^$removeparam=tag'].join(
            '\n'
          )
        },
        metadata
      )
    );
    expect(sanitize('https://shop.example/auth/login?source=x').kind).toBe('unchanged');
    expect(sanitize('https://www.amazon.com/dp/B0?tag=affiliate-20').kind).toBe('unchanged');
  });
});
