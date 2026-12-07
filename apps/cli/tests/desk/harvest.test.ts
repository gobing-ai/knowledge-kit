import { describe, expect, it } from 'bun:test';
import {
    assertPublicUrl,
    DESK_HARVEST_MAX_BYTES,
    harvestPublicUrl,
    htmlToText,
    resolvePublicHostAddresses,
} from '../../src/desk/harvest';

describe('kk-desk SSRF guard (R12)', () => {
    it('rejects loopback, private, link-local and non-HTTP targets', async () => {
        for (const url of [
            'http://127.0.0.1/x',
            'http://localhost/x',
            'http://10.0.0.1/x',
            'http://192.168.1.1/x',
            'http://172.16.0.1/x',
            'http://169.254.169.254/latest/meta-data',
            'http://[::1]/x',
            'file:///etc/passwd',
            'ftp://example.com/x',
            'not a url',
        ]) {
            await expect(assertPublicUrl(url)).rejects.toThrow(/kk\.desk\.url\.blocked/);
        }
    });

    it('rejects a public hostname whose DNS answer is private', async () => {
        const resolveDns = async () => ['93.184.216.34', '10.1.2.3'];
        await expect(assertPublicUrl('https://rebind.example.com/x', resolveDns)).rejects.toThrow(/private IP/);
    });

    it('accepts a public URL and returns it normalized', async () => {
        expect(await assertPublicUrl('https://example.com/a b')).toBe('https://example.com/a%20b');
    });

    it('re-validates every redirect hop instead of trusting the first URL', async () => {
        const fetchImpl = async () =>
            new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } });
        await expect(harvestPublicUrl('https://example.com/x', { fetchImpl })).rejects.toThrow(
            /kk\.desk\.url\.blocked/,
        );
    });

    it('fails on a redirect without a Location header and on too many hops', async () => {
        const noLocation = async () => new Response(null, { status: 302 });
        await expect(harvestPublicUrl('https://example.com/x', { fetchImpl: noLocation })).rejects.toThrow(
            /no Location/,
        );

        let hops = 0;
        const always = async () => {
            hops += 1;
            return new Response(null, { status: 302, headers: { location: 'https://example.com/next' } });
        };
        await expect(harvestPublicUrl('https://example.com/x', { fetchImpl: always })).rejects.toThrow(
            /more than 3 hops/,
        );
        expect(hops).toBe(4);
    });

    it('reports a non-OK response as a refusal', async () => {
        const fetchImpl = async () => new Response('nope', { status: 404 });
        await expect(harvestPublicUrl('https://example.com/x', { fetchImpl })).rejects.toThrow(/answered 404/);
    });

    it('follows a public redirect and reduces HTML to text', async () => {
        const fetchImpl = async (input: string) =>
            input.endsWith('/start')
                ? new Response(null, { status: 301, headers: { location: '/final' } })
                : new Response(
                      '<html><head><style>p{}</style></head><body><h1>Title</h1><p>Body &amp; more</p></body></html>',
                      {
                          status: 200,
                          headers: { 'content-type': 'text/html; charset=utf-8' },
                      },
                  );
        const result = await harvestPublicUrl('https://example.com/start', { fetchImpl });
        expect(result.url).toBe('https://example.com/final');
        expect(result.text).toContain('Title');
        expect(result.text).toContain('Body & more');
        expect(result.text).not.toContain('p{}');
        expect(result.truncated).toBe(false);
    });

    it('caps the harvested body and flags the truncation', async () => {
        const chunk = new Uint8Array(DESK_HARVEST_MAX_BYTES).fill(97);
        const fetchImpl = async () =>
            new Response(
                new ReadableStream({
                    start(controller) {
                        controller.enqueue(chunk);
                        controller.enqueue(chunk);
                        controller.close();
                    },
                }),
                { status: 200, headers: { 'content-type': 'text/plain' } },
            );
        const result = await harvestPublicUrl('https://example.com/big', { fetchImpl });
        expect(result.bytes).toBe(DESK_HARVEST_MAX_BYTES);
        expect(result.truncated).toBe(true);
    });

    it('handles a body-less response and an unknown charset label', async () => {
        const empty = async () => new Response(null, { status: 200, headers: { 'content-type': 'text/plain' } });
        expect((await harvestPublicUrl('https://example.com/e', { fetchImpl: empty })).text).toBe('');

        const weird = async () =>
            new Response('ok', { status: 200, headers: { 'content-type': 'text/plain; charset=x-bogus' } });
        expect((await harvestPublicUrl('https://example.com/w', { fetchImpl: weird })).text).toBe('ok');
    });
});

describe('htmlToText', () => {
    it('drops scripts, comments and tags, and decodes the common entities', () => {
        const text = htmlToText(
            '<div><script>evil()</script><!-- note --><p>a &lt;b&gt; &quot;c&quot; &#39;d&#39;&nbsp;e</p><br/><p>f</p></div>',
        );
        expect(text).toBe('a <b> "c" \'d\' e\n\nf');
    });

    it('resolves localhost addresses via resolvePublicHostAddresses', async () => {
        const addresses = await resolvePublicHostAddresses('localhost');
        expect(addresses.length).toBeGreaterThan(0);
        expect(addresses.some((addr) => addr === '127.0.0.1' || addr === '::1')).toBe(true);
    });
});
