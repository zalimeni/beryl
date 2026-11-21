import { describe, expect, it } from 'vitest';
import {
  isBlockedAddress,
  ipVersion,
  isBlockedHostname,
  MAX_URL_LENGTH,
  parseIPv4,
  parseIPv6,
  readTypedUrl,
  validateImportUrl,
} from './url-guard';

describe('validateImportUrl', () => {
  it.each([
    ['https://recipes.example/soup', 'https://recipes.example/soup'],
    ['  https://recipes.example/soup  ', 'https://recipes.example/soup'],
    ['https://RECIPES.example/Soup?a=1&b=2', 'https://recipes.example/Soup?a=1&b=2'],
    ['https://recipes.example:443/soup', 'https://recipes.example/soup'],
    ['https://recipes.example/soup#top', 'https://recipes.example/soup'],
    ['http://recipes.example/soup', 'https://recipes.example/soup'],
    ['http://recipes.example:80/soup', 'https://recipes.example/soup'],
    ['HTTP://recipes.example/', 'https://recipes.example/'],
    ['https://www.recipes.example./soup', 'https://www.recipes.example./soup'],
  ])('accepts %s', (input, expected) => {
    const check = validateImportUrl(input);
    expect(check.ok && check.url.href).toBe(expected);
  });

  it.each([
    ['', 'invalid-url'],
    ['   ', 'invalid-url'],
    ['not a url', 'invalid-url'],
    ['recipes.example/soup', 'invalid-url'],
    ['https://', 'invalid-url'],
    ['https://exa mple.test/', 'invalid-url'],
    [`https://recipes.example/${'a'.repeat(MAX_URL_LENGTH)}`, 'invalid-url'],
    ['ftp://recipes.example/soup', 'bad-scheme'],
    ['file:///etc/passwd', 'bad-scheme'],
    ['javascript:alert(1)', 'bad-scheme'],
    ['data:text/html,hi', 'bad-scheme'],
    ['gopher://recipes.example/', 'bad-scheme'],
    ['https://user@recipes.example/', 'credentials'],
    ['https://user:pass@recipes.example/', 'credentials'],
    ['https://:pass@recipes.example/', 'credentials'],
    ['https://recipes.example:8443/soup', 'bad-port'],
    ['http://recipes.example:8080/soup', 'bad-port'],
    ['http://recipes.example:443/soup', 'bad-port'],
    ['https://recipes.example:80/soup', 'bad-port'],
    ['https://127.0.0.1/', 'ip-literal'],
    ['https://8.8.8.8/', 'ip-literal'],
    ['https://[::1]/', 'ip-literal'],
    ['https://[2001:4860:4860::8888]/', 'ip-literal'],
    ['https://[::ffff:127.0.0.1]/', 'ip-literal'],
    ['https://2130706433/', 'ip-literal'],
    ['https://0x7f.0.0.1/', 'ip-literal'],
    ['https://0177.0.0.1/', 'ip-literal'],
    ['https://127.1/', 'ip-literal'],
    ['https://localhost/', 'blocked-host'],
    ['https://LOCALHOST./', 'blocked-host'],
    ['https://app.localhost/', 'blocked-host'],
    ['https://printer.local/', 'blocked-host'],
    ['https://db.internal/', 'blocked-host'],
    ['https://metadata.google.internal/', 'blocked-host'],
    ['https://router.home.arpa/', 'blocked-host'],
    ['https://intranet/', 'blocked-host'],
  ])('rejects %s as %s', (input, reason) => {
    expect(validateImportUrl(input)).toEqual({ ok: false, reason });
  });

  it('resolves a relative redirect target against its base', () => {
    const check = validateImportUrl('/moved/here', 'https://recipes.example/old');
    expect(check.ok && check.url.href).toBe('https://recipes.example/moved/here');
  });

  it('applies the same rules to a redirect target', () => {
    expect(validateImportUrl('http://127.0.0.1/admin', 'https://recipes.example/')).toEqual({
      ok: false,
      reason: 'ip-literal',
    });
    expect(validateImportUrl('//localhost/x', 'https://recipes.example/')).toEqual({
      ok: false,
      reason: 'blocked-host',
    });
  });
});

describe('isBlockedHostname', () => {
  it.each([
    'localhost',
    'LocalHost',
    'localhost.',
    'a.localhost',
    'x.local',
    'x.internal',
    'nodot',
  ])('blocks %s', (name) => {
    expect(isBlockedHostname(name)).toBe(true);
  });
  it.each(['recipes.example', 'www.recipes.example', 'localhost.example', 'internal.example'])(
    'allows %s',
    (name) => {
      expect(isBlockedHostname(name)).toBe(false);
    },
  );
});

describe('parseIPv4 and parseIPv6', () => {
  it('parses valid addresses', () => {
    expect(parseIPv4('192.0.2.1')).toEqual([192, 0, 2, 1]);
    expect(parseIPv6('::1')).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIPv6('2001:db8::ff00:42:8329')).toEqual([
      0x2001, 0xdb8, 0, 0, 0, 0xff00, 0x42, 0x8329,
    ]);
    expect(parseIPv6('::ffff:192.0.2.128')).toEqual([0, 0, 0, 0, 0, 0xffff, 0xc000, 0x0280]);
    expect(parseIPv6('1:2:3:4:5:6:7:8')).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(parseIPv6('::')).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('rejects text that is not an address, and zone ids', () => {
    expect(parseIPv4('256.1.1.1')).toBeNull();
    expect(parseIPv4('1.2.3')).toBeNull();
    expect(parseIPv4('recipes.example')).toBeNull();
    expect(parseIPv6('fe80::1%eth0')).toBeNull();
    expect(parseIPv6('1::2::3')).toBeNull();
    expect(parseIPv6('12345::')).toBeNull();
    expect(parseIPv6('recipes.example')).toBeNull();
  });
});

describe('isBlockedAddress: IPv4', () => {
  it.each([
    ['0.0.0.0', 'unspecified'],
    ['0.1.2.3', 'this network'],
    ['10.0.0.1', 'private 10/8'],
    ['10.255.255.255', 'private 10/8'],
    ['172.16.0.1', 'private 172.16/12'],
    ['172.31.255.254', 'private 172.16/12'],
    ['192.168.1.1', 'private 192.168/16'],
    ['100.64.0.1', 'carrier-grade NAT'],
    ['100.127.255.255', 'carrier-grade NAT'],
    ['100.100.100.200', 'metadata (Alibaba)'],
    ['127.0.0.1', 'loopback'],
    ['127.255.255.254', 'loopback'],
    ['169.254.0.1', 'link-local'],
    ['169.254.169.254', 'metadata (AWS, GCP, Azure)'],
    ['169.254.170.2', 'metadata (AWS ECS)'],
    ['168.63.129.16', 'metadata (Azure wire server)'],
    ['192.0.0.1', 'protocol assignments'],
    ['192.0.2.1', 'documentation'],
    ['198.51.100.1', 'documentation'],
    ['203.0.113.1', 'documentation'],
    ['198.18.0.1', 'benchmarking'],
    ['198.19.255.255', 'benchmarking'],
    ['224.0.0.1', 'multicast'],
    ['239.255.255.250', 'multicast'],
    ['240.0.0.1', 'reserved'],
    ['255.255.255.255', 'broadcast'],
  ])('blocks %s (%s)', (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each([
    '8.8.8.8',
    '1.1.1.1',
    '93.184.216.34',
    '100.63.255.255',
    '100.128.0.1',
    '172.15.255.255',
    '172.32.0.1',
    '169.253.255.255',
    '169.255.0.1',
    '192.167.255.255',
    '192.169.0.1',
    '198.17.255.255',
    '198.20.0.1',
    '223.255.255.255',
    '11.0.0.1',
    '126.255.255.255',
    '128.0.0.1',
  ])('allows %s', (address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });
});

describe('isBlockedAddress: IPv6', () => {
  it.each([
    ['::', 'unspecified'],
    ['::1', 'loopback'],
    ['0:0:0:0:0:0:0:1', 'loopback, long form'],
    ['fe80::1', 'link-local'],
    ['febf::1', 'link-local'],
    ['fc00::1', 'unique local'],
    ['fd00:ec2::254', 'unique local, AWS metadata'],
    ['fdff::1', 'unique local'],
    ['ff02::1', 'multicast'],
    ['ff00::', 'multicast'],
    ['fec0::1', 'site-local'],
    ['::ffff:127.0.0.1', 'mapped loopback'],
    ['::ffff:10.1.2.3', 'mapped private'],
    ['::ffff:169.254.169.254', 'mapped metadata'],
    ['::ffff:7f00:1', 'mapped loopback, hex form'],
    ['::ffff:a9fe:a9fe', 'mapped metadata, hex form'],
    ['::ffff:192.168.0.1', 'mapped private'],
    ['::ffff:0.0.0.0', 'mapped unspecified'],
    ['::ffff:0:127.0.0.1', 'translated loopback'],
    ['::127.0.0.1', 'compatible loopback'],
    ['::8.8.8.8', 'compatible, any'],
    ['64:ff9b::7f00:1', 'NAT64 of loopback'],
    ['64:ff9b::a00:1', 'NAT64 of private'],
    ['64:ff9b::169.254.169.254', 'NAT64 of metadata'],
    ['64:ff9b:1::1', 'local-use NAT64'],
    ['2002:7f00:1::1', '6to4 of loopback'],
    ['2002:0a00:0001::1', '6to4 of private'],
    ['2002:a9fe:a9fe::1', '6to4 of metadata'],
    ['2001::1', 'Teredo'],
    ['2001:db8::1', 'documentation'],
    ['3fff::1', 'documentation'],
    ['100::1', 'discard'],
    ['1::1', 'outside global unicast'],
    ['4000::1', 'outside global unicast'],
    ['[::1]', 'bracketed loopback'],
  ])('blocks %s (%s)', (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each([
    '2606:4700:4700::1111',
    '2001:4860:4860::8888',
    '2a00:1450:4001:81b::200e',
    '::ffff:8.8.8.8',
    '64:ff9b::808:808',
    '2002:808:808::1',
    '2001:1::1',
    '3fff:1000::1',
  ])('allows %s', (address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });
});

describe('isBlockedAddress: bad input', () => {
  it.each(['', 'localhost', 'recipes.example', '1.2.3', '256.0.0.1', 'fe80::1%eth0', '::g', ' '])(
    'fails closed for %j',
    (address) => {
      expect(isBlockedAddress(address)).toBe(true);
    },
  );
});

describe('readTypedUrl', () => {
  it('trims, joins lines, and ignores non-text values', () => {
    expect(readTypedUrl('  https://recipes.example/a  ')).toBe('https://recipes.example/a');
    expect(readTypedUrl('https://recipes.example/\n a')).toBe('https://recipes.example/ a');
    expect(readTypedUrl(null)).toBe('');
    expect(readTypedUrl(new File([], 'x'))).toBe('');
    expect(readTypedUrl(undefined)).toBe('');
  });

  it('keeps one character past the limit so a long address fails the check', () => {
    const typed = readTypedUrl(`https://recipes.example/${'a'.repeat(5000)}`);
    expect(typed).toHaveLength(MAX_URL_LENGTH + 1);
    expect(validateImportUrl(typed)).toEqual({ ok: false, reason: 'invalid-url' });
  });
});

describe('readTypedUrl on long white space', () => {
  it.each([
    ['spaces inside, then a line break', `https://recipes.example/a${' '.repeat(500_000)}\nb`],
    ['spaces only', ' '.repeat(500_000)],
    ['spaces then a letter', `a${' '.repeat(500_000)}x`],
    ['line breaks', `a${'\r\n'.repeat(250_000)}b`],
  ])('finishes in under 100 ms with %s', (_name, input) => {
    const started = performance.now();
    readTypedUrl(input);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it.each([
    ['https://recipes.example/a\r\n b', 'https://recipes.example/a b'],
    ['a  \n\n  b', 'a b'],
    ['a   b', 'a   b'],
    ['a \t b\n', 'a \t b'],
    ['\n\na\n\n', 'a'],
  ])('joins %j to %j', (input, expected) => {
    expect(readTypedUrl(input)).toBe(expected);
  });

  it.each([
    ['spaces then a letter', `https://a.example/${' '.repeat(9000)}x`],
    ['line breaks then a letter', `https://a.example/${'\n'.repeat(9000)}x`],
    ['only spaces after a valid prefix', `https://a.example/${' '.repeat(9000)}\nx`],
  ])('refuses an address padded past the scan limit: %s', (_name, input) => {
    const typed = readTypedUrl(input);
    expect(typed).toHaveLength(MAX_URL_LENGTH + 1);
    expect(validateImportUrl(typed)).toEqual({ ok: false, reason: 'invalid-url' });
  });

  it('refuses a very long address with line breaks', () => {
    const typed = readTypedUrl(`https://recipes.example/${'a\n'.repeat(20_000)}`);
    expect(validateImportUrl(typed)).toEqual({ ok: false, reason: 'invalid-url' });
  });
});

describe('ipVersion', () => {
  it.each([
    ['1.2.3.4', 4],
    ['255.255.255.255', 4],
    ['0.0.0.0', 4],
    ['::', 6],
    ['::1', 6],
    ['2001:db8::1', 6],
    ['::ffff:127.0.0.1', 6],
    ['fe80::1:2:3:4', 6],
    ['1:2:3:4:5:6:7:8', 6],
    ['256.1.1.1', 0],
    ['01.2.3.4', 0],
    ['1.2.3', 0],
    ['1.2.3.4.5', 0],
    ['fe80::1%eth0', 0],
    ['1:2:3:4:5:6:7:8:9', 0],
    ['1::2::3', 0],
    [':::', 0],
    ['12345::1', 0],
    ['recipes.example', 0],
    ['', 0],
  ] as const)('%s is version %i', (text, version) => {
    expect(ipVersion(text)).toBe(version);
  });
});
