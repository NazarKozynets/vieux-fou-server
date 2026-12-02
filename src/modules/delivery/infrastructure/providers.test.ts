import { describe, expect, it } from 'vitest';
import { NovaPoshtaProvider } from './nova-poshta.provider';
import { UkrposhtaProvider } from './ukrposhta.provider';
import { ProviderDeliveryDirectory } from './provider-delivery-directory';
import { BoundedCache } from './bounded-cache';
import { JsonTransport } from './json-transport';

const cityRef = '11111111-1111-4111-8111-111111111111';
const branchRef = '22222222-2222-4222-8222-222222222222';
const novaCity = { Ref: cityRef, Description: 'Тестове місто', AreaDescription: 'Тестова' };
const novaBranch = {
  Ref: branchRef,
  CityRef: cityRef,
  Description: 'Тестове відділення №1',
  ShortAddress: 'вул. Тестова, 1',
  WarehouseStatus: 'Working',
  CategoryOfWarehouse: 'Branch',
};
const ukrCity = { REGION_ID: '123', CITY_ID: '456', CITY_UA: 'Тестове', REGION_UA: 'Тестова' };
const ukrBranch = {
  ID: '789',
  POSTINDEX: '01234',
  REGION_ID: '123',
  CITY_ID: '456',
  CITY_UA: 'Тестове',
  PO_LONG: 'Тестове відділення',
  ADDRESS: 'вул. Тестова, 1',
  LOCK_CODE: '0',
  IS_SECURITY: '0',
};

function transport(reply: (url: URL, body: Record<string, unknown>) => unknown) {
  const requests: URL[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    requests.push(url);
    return Response.json(
      reply(url, init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}),
    );
  };
  return { http: new JsonTransport(fetcher), requests };
}

describe('delivery provider contracts (synthetic transport fixtures)', () => {
  it('caps public page sizes even when a carrier ignores its requested limit', async () => {
    const { http } = transport((_url, body) => ({
      success: true,
      data: Array.from({ length: 35 }, () =>
        body.calledMethod === 'getCities' ? novaCity : novaBranch,
      ),
    }));
    const provider = new NovaPoshtaProvider('key', http);
    expect(await provider.cities('Тест', 1)).toMatchObject({ hasMore: true });
    expect((await provider.cities('Тест', 1)).items).toHaveLength(20);
    expect((await provider.branches(cityRef, '', 1)).items).toHaveLength(30);
  });

  it('does not authorize checkout from a previously cached active branch', async () => {
    let active = true;
    const { http } = transport((_url, body) => ({
      success: true,
      data: [
        body.calledMethod === 'getCities'
          ? novaCity
          : { ...novaBranch, WarehouseStatus: active ? 'Working' : 'Closed' },
      ],
    }));
    const directory = new ProviderDeliveryDirectory([new NovaPoshtaProvider('key', http)]);
    expect(
      (await directory.branches({ carrier: 'nova_poshta', cityId: cityRef, q: '', page: 1 })).items,
    ).toHaveLength(1);
    active = false;
    await expect(
      directory.resolve({
        country: 'UA',
        carrier: 'nova_poshta',
        cityId: cityRef,
        branchId: branchRef,
      }),
    ).rejects.toMatchObject({ code: 'validation' });
  });

  it('distinguishes explicit empty Ukrposhta results from malformed envelopes', async () => {
    const empty = transport(() => ({ Entries: null }));
    expect(await new UkrposhtaProvider('key', empty.http).cities('Тест', 1)).toEqual({
      items: [],
      hasMore: false,
    });
    for (const response of [
      { Entries: { unexpected: [] } },
      { Entries: [] },
      { error: 'not authorized' },
    ]) {
      const { http } = transport(() => response);
      await expect(new UkrposhtaProvider('key', http).cities('Тест', 1)).rejects.toMatchObject({
        code: 'unavailable',
      });
    }
  });

  it('keeps unconfigured carriers unavailable without making network calls', async () => {
    const { http, requests } = transport(() => {
      throw new Error('Must not request');
    });
    const directory = new ProviderDeliveryDirectory([
      new NovaPoshtaProvider('', http),
      new UkrposhtaProvider('', http),
    ]);
    expect(directory.options()).toEqual({
      country: 'UA',
      carriers: [
        { id: 'nova_poshta', available: false },
        { id: 'ukrposhta', available: false },
      ],
    });
    await expect(
      directory.cities({ carrier: 'nova_poshta', q: 'Тест', page: 1 }),
    ).rejects.toMatchObject({ code: 'unavailable' });
    expect(requests).toHaveLength(0);
  });

  it('uses Nova Poshta filtered server paging and authoritative city/branch fields', async () => {
    const { http } = transport((_url, body) => {
      expect(body.apiKey).toBe('server-secret');
      expect(body.modelName).toBe('Address');
      const props = body.methodProperties as Record<string, string>;
      if (body.calledMethod === 'getCities') {
        expect(props).toMatchObject(
          props.Ref ? { Ref: cityRef } : { FindByString: 'Тест', Page: '2', Limit: '20' },
        );
        return { success: true, data: [novaCity], info: { totalCount: 21 } };
      }
      expect(props).toMatchObject({ Ref: branchRef, CityRef: cityRef });
      return { success: true, data: [novaBranch], info: { totalCount: 1 } };
    });
    const provider = new NovaPoshtaProvider('server-secret', http);
    expect(await provider.cities('Тест', 2)).toEqual({
      items: [{ id: cityRef, name: 'Тестове місто', region: 'Тестова' }],
      hasMore: false,
    });
    expect(
      await provider.resolve({
        country: 'UA',
        carrier: 'nova_poshta',
        cityId: cityRef,
        branchId: branchRef,
      }),
    ).toEqual({
      country: 'UA',
      carrier: 'nova_poshta',
      cityId: cityRef,
      branchId: branchRef,
      cityName: 'Тестове місто',
      branchName: 'Тестове відділення №1',
      address: 'вул. Тестова, 1',
    });
  });

  it('rejects inactive or foreign-city Nova Poshta branches even with matching IDs', async () => {
    for (const branch of [
      { ...novaBranch, WarehouseStatus: 'Closed' },
      { ...novaBranch, CityRef: branchRef },
    ]) {
      const { http } = transport((_url, body) => ({
        success: true,
        data: [body.calledMethod === 'getCities' ? novaCity : branch],
      }));
      await expect(
        new NovaPoshtaProvider('key', http).resolve({
          country: 'UA',
          carrier: 'nova_poshta',
          cityId: cityRef,
          branchId: branchRef,
        }),
      ).rejects.toMatchObject({ code: 'validation' });
    }
  });

  it('paginates name-filtered Ukrposhta results locally without invented provider paging', async () => {
    const { http, requests } = transport((url) => {
      expect(url.pathname).toBe(
        '/address-classifier-ws/get_city_by_region_id_and_district_id_and_city_ua',
      );
      expect(url.searchParams.get('city_ua')).toBe('Тест&?');
      expect(url.searchParams.has('page')).toBe(false);
      return {
        Entries: {
          Entry: Array.from({ length: 21 }, (_, i) => ({ ...ukrCity, CITY_ID: String(456 + i) })),
        },
      };
    });
    const provider = new UkrposhtaProvider('server-bearer', http);
    expect((await provider.cities('Тест&?', 1)).items).toHaveLength(20);
    expect(await provider.cities('Тест&?', 2)).toEqual({
      items: [{ id: '123:476', name: 'Тестове', region: 'Тестова' }],
      hasMore: false,
    });
    expect(requests).toHaveLength(1);
  });

  it('uses required Ukrposhta city/region filters and revalidates by postcode at checkout', async () => {
    const { http, requests } = transport((url) => {
      expect(url.pathname).toBe('/address-classifier-ws/get_postoffices_by_city_id');
      if (!url.searchParams.has('postindex')) {
        expect(url.searchParams.get('region_id')).toBe('123');
        expect(url.searchParams.get('city_id')).toBe('456');
      }
      return { Entries: { Entry: ukrBranch } };
    });
    const provider = new UkrposhtaProvider('bearer', http);
    expect(await provider.branches('123:456', '', 1)).toEqual({
      items: [
        {
          id: '01234:789',
          name: 'Тестове відділення',
          address: 'вул. Тестова, 1',
          postcode: '01234',
          kind: 'branch',
        },
      ],
      hasMore: false,
    });
    expect(
      await provider.resolve({
        country: 'UA',
        carrier: 'ukrposhta',
        cityId: '123:456',
        branchId: '01234:789',
      }),
    ).toMatchObject({ cityName: 'Тестове', postcode: '01234' });
    expect(requests.at(-1)?.searchParams.get('postindex')).toBe('01234');
  });

  it('excludes blocked and restricted Ukrposhta offices and rejects city substitution', async () => {
    for (const branch of [
      { ...ukrBranch, LOCK_CODE: '1' },
      { ...ukrBranch, IS_SECURITY: '1' },
      { ...ukrBranch, CITY_ID: '999' },
    ]) {
      const { http } = transport(() => ({ Entries: { Entry: [branch] } }));
      const provider = new UkrposhtaProvider('bearer', http);
      expect((await provider.branches('123:456', '', 1)).items).toEqual([]);
      await expect(
        provider.resolve({
          country: 'UA',
          carrier: 'ukrposhta',
          cityId: '123:456',
          branchId: '01234:789',
        }),
      ).rejects.toMatchObject({ code: 'validation' });
    }
  });

  it('never turns provider HTTP, credential, or malformed-response failures into empty success', async () => {
    const fetchers: Array<typeof fetch> = [
      async () => new Response('', { status: 401 }),
      async () => Response.json({ success: false, errors: ['secret provider detail'] }),
      async () => Response.json({ unexpected: [] }),
      async () => {
        throw new Error('network secret');
      },
    ];
    for (const fetcher of fetchers) {
      await expect(
        new NovaPoshtaProvider('key', new JsonTransport(fetcher)).cities('Тест', 1),
      ).rejects.toMatchObject({
        code: 'unavailable',
        message: 'Delivery service is temporarily unavailable',
      });
    }
  });
});

describe('bounded directory resources', () => {
  it('coalesces identical calls, expires entries, and evicts old cache keys', async () => {
    let now = 0;
    let count = 0;
    const cache = new BoundedCache<number>(2, 2, () => now);
    const load = async () => ++count;
    expect(await Promise.all([cache.get('a', load, 100), cache.get('a', load, 100)])).toEqual([
      1, 1,
    ]);
    await cache.get('b', load, 100);
    await cache.get('c', load, 100);
    expect(await cache.get('a', load, 100)).toBe(4);
    now = 101;
    expect(await cache.get('a', load, 100)).toBe(5);
  });

  it('caps distinct in-flight keys while allowing coalescing', async () => {
    const cache = new BoundedCache<number>(2, 1);
    let finish!: (value: number) => void;
    const pending = cache.get(
      'a',
      () =>
        new Promise<number>((resolve) => {
          finish = resolve;
        }),
      100,
    );
    await expect(cache.get('b', async () => 2, 100)).rejects.toMatchObject({ code: 'unavailable' });
    finish(1);
    expect(await pending).toBe(1);
  });

  it('bounds response bytes and aborts slow network requests', async () => {
    const large = new JsonTransport(async () => new Response('x'.repeat(300)), 100, 100);
    await expect(large.request(new URL('https://example.com'))).rejects.toMatchObject({
      code: 'unavailable',
    });
    const slow = new JsonTransport(
      async (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
      10,
      100,
    );
    await expect(slow.request(new URL('https://example.com'))).rejects.toMatchObject({
      code: 'unavailable',
    });
  });
});
