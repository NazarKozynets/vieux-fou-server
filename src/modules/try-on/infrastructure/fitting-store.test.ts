import { testDatabase, type TestDatabase } from '../../../../scripts/lib/test-database.mjs';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type DatabaseConnection } from '../../../infrastructure/database/database';
import { FittingStore } from './fitting-store';
import { DatabaseCatalogRepository } from '../../catalog/infrastructure/database-catalog.repository';
import { products } from '../../catalog/infrastructure/products';
import type { FittingJob } from '../domain/try-on';

const targets: TestDatabase[] = [];
const databases: DatabaseConnection[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) {
    await db.close();
  }
  for (const target of targets.splice(0)) {
    await target.close();
  }
});
async function setup() {
  const target = await testDatabase();
  targets.push(target);
  const db = await openDatabase({ url: target.url, poolSize: 4 });
  databases.push(db);
  return { db, store: new FittingStore(db) };
}
function job(fingerprint = 'revision1'): FittingJob {
  return {
    id: fingerprint + '-job',
    fingerprint,
    productId: products[0].id,
    slug: products[0].slug,
    profile: {
      id: '178-40',
      height: 178,
      chest: 100,
      waist: 88,
      hips: 102,
      avatarFile: 'avatar.avt',
      measurementFile: 'measures.csv',
      verified: true,
    },
    variant: {
      size: 'M',
      project: 'shirt.zprj',
      material: 'cotton',
      colors: [{ id: 'black', label: 'Чёрный', index: 0 }],
    },
    directory: 'source',
    createdAt: new Date().toISOString(),
  };
}

describe('durable prepared fitting queue', () => {
  it('preserves an imported catalog slug even when its ID differs from the seed', async () => {
    const { db } = await setup();
    const catalog = new DatabaseCatalogRepository(db);
    const imported = { ...products[0], id: 'imported-id' };
    await catalog.seed([imported]);
    await catalog.seed(products);
    expect(await catalog.findBySlug(imported.slug)).toEqual(imported);
    expect(await catalog.list()).toHaveLength(products.length);
  });
  it('seeds existing catalog without overwriting an imported change', async () => {
    const { db, store } = await setup();
    const catalog = new DatabaseCatalogRepository(db);
    await catalog.seed(products);
    await store.importOnce('revision1', { ...products[0], name: 'Обновлённая футболка' }, [job()]);
    await catalog.seed(products);
    expect(await catalog.list()).toHaveLength(4);
    expect((await catalog.findById(products[0].id))?.name).toBe('Обновлённая футболка');
  });
  it('deduplicates imports and survives a new repository instance', async () => {
    const { db, store } = await setup();
    await store.importOnce('revision1', products[0], [job()]);
    await store.importOnce('revision1', { ...products[0], name: 'Must not replace' }, [job()]);
    expect(await new FittingStore(db).jobs()).toHaveLength(1);
    expect((await new DatabaseCatalogRepository(db).findById(products[0].id))?.name).toBe(
      products[0].name,
    );
  });
  it('leases only one job and rejects late results after recovery', async () => {
    const { store } = await setup();
    await store.importOnce('revision1', products[0], [job()]);
    const first = await store.claim('one', 1000, 2000);
    expect(first?.job.id).toBe('revision1-job');
    expect(await store.claim('two', 1500, 2500)).toBeUndefined();
    const recovered = await store.claim('two', 2001, 3000);
    expect(recovered?.attempts).toBe(2);
    expect(await store.complete('revision1-job', 'one', [])).toBe(false);
    expect(await store.fail('revision1-job', 'one', 'late')).toBe(false);
  });
  it('pauses dispatch, retries failures and publishes only a complete set', async () => {
    const { store } = await setup();
    await store.importOnce('revision1', products[0], [job()]);
    await store.pause(true);
    expect(await store.claim('one', 1000, 2000)).toBeUndefined();
    await store.pause(false);
    await store.claim('one', 1000, 2000);
    await store.fail('revision1-job', 'one', 'CLO stopped');
    expect((await store.jobs())[0].status).toBe('failed');
    await store.retryFailed();
    await store.claim('two', 3000, 4000);
    await expect(
      store.complete('revision1-job', 'two', [
        { color: 'black', label: 'Чёрный', angles: [{ angle: 0, url: '/one.webp' }] },
      ]),
    ).rejects.toThrow('eight');
    expect(await store.previews(products[0].id, 'M')).toEqual([]);
    const angles = Array.from({ length: 8 }, (_, i) => ({
      angle: i * 45,
      url: `/api/try-on/media/revision1/${i}.webp`,
    }));
    expect(
      await store.complete('revision1-job', 'two', [{ color: 'black', label: 'Чёрный', angles }]),
    ).toBe(true);
    expect(await store.previews(products[0].id, 'M')).toHaveLength(1);
  });
  it('keeps a ready revision while its replacement is queued and ignores older completion', async () => {
    const { store } = await setup();
    await store.importOnce('revision1', products[0], [job()]);
    await store.claim('one', 0, 1000);
    const views = [
      {
        color: 'black',
        label: 'Чёрный',
        angles: Array.from({ length: 8 }, (_, i) => ({ angle: i * 45, url: `/v1/${i}.webp` })),
      },
    ];
    await store.complete('revision1-job', 'one', views);
    await store.importOnce('revision2', products[0], [job('revision2')]);
    expect((await store.previews(products[0].id, 'M'))[0].revision).toBe('revision1');
  });
});
