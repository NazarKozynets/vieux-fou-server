import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Pool } from 'pg';
import { expect, it } from 'vitest';
import { testDatabase } from '../../../../scripts/lib/test-database.mjs';
import { openDatabase } from '../../../infrastructure/database/database';
import { DatabaseCatalogRepository } from '../../catalog/infrastructure/database-catalog.repository';
import { products } from '../../catalog/infrastructure/products';
import { AdminCatalog, type AdminProductInput } from './admin-catalog';

const input: AdminProductInput = {
  slug: 'catalog-fixture',
  name: 'Catalog fixture',
  category: 'knit',
  price: 1100,
  color: 'Blue',
  colorHex: '#201234',
  image: '/images/catalog/fixture.webp',
  images: ['/images/catalog/fixture.webp'],
  description: 'Synthetic description',
  composition: 'Synthetic composition',
  fit: 'Synthetic fit',
  sizes: ['M'],
  tag: 'Fixture',
  active: false,
};

it('keeps slug conflicts atomic and a hidden product hidden after reseeding', async () => {
  const target = await testDatabase();
  try {
    const database = await openDatabase({ url: target.url, poolSize: 4 });
    try {
      const repository = new DatabaseCatalogRepository(database);
      const admin = new AdminCatalog(repository, randomUUID);

      const outcomes = await Promise.allSettled([admin.create(input), admin.create(input)]);
      expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
      expect(outcomes.find((outcome) => outcome.status === 'rejected')).toMatchObject({
        reason: { code: 'conflict' },
      });
      const {
        items: [hidden],
        models,
      } = await admin.list();
      expect(models.map((model) => model.id)).toEqual([hidden.modelId]);
      const other = await admin.create({ ...input, slug: 'catalog-fixture-other', active: true });
      await expect(
        admin.update(other.id, { ...input, modelId: hidden.modelId }),
      ).rejects.toMatchObject({ code: 'conflict' });
      await expect(admin.update('unknown-id', input)).rejects.toMatchObject({ code: 'not_found' });
      expect((await admin.list()).items.find(({ id }) => id === other.id)?.modelId).toBe(
        other.modelId,
      );

      const retried = await admin.update(other.id, {
        ...input,
        active: true,
        slug: 'catalog-fixture-retried',
        modelId: hidden.modelId,
      });
      expect(retried).toMatchObject({ id: other.id, modelId: hidden.modelId });
      expect(await repository.findForStorefrontBySlug(other.slug)).toBeUndefined();

      const { active, ...seeded } = input;
      expect(hidden.active).toBe(active);
      await repository.seed([{ ...seeded, id: hidden.id }]);
      expect(await repository.findById(hidden.id)).toBeUndefined();
      expect(await repository.findForStorefrontBySlug(input.slug)).toBeUndefined();
      expect((await repository.listForStorefront()).map((product) => product.id)).toEqual([
        other.id,
      ]);

      const { images, tag, ...required } = input;
      expect(images).toHaveLength(1);
      expect(tag).toBe('Fixture');
      const published = await admin.update(hidden.id, {
        ...required,
        slug: 'catalog-fixture-published',
        active: true,
      });
      const publicProduct = await repository.findForStorefrontBySlug(published.slug);
      expect(publicProduct).toMatchObject({
        id: hidden.id,
        slug: published.slug,
        modelId: hidden.modelId,
      });
      expect(publicProduct).not.toHaveProperty('active');
      expect(publicProduct).not.toHaveProperty('images');
      expect(publicProduct).not.toHaveProperty('tag');
      expect(await repository.findForStorefrontBySlug(input.slug)).toBeUndefined();
    } finally {
      await database.close();
    }
  } finally {
    await target.close();
  }
});

it('shares measurements on a fresh catalog and keeps unconfigured and zero sizes visible', async () => {
  const target = await testDatabase();
  try {
    const database = await openDatabase({ url: target.url, poolSize: 4 });
    try {
      const repository = new DatabaseCatalogRepository(database);
      const admin = new AdminCatalog(repository, randomUUID);
      await repository.seed(products);
      await repository.seed(products);

      const [black, white] = products;
      const initial = await repository.findForStorefrontBySlug(black.slug);
      expect(initial).toMatchObject({ id: black.id, slug: black.slug, sizes: black.sizes });
      expect(initial?.availability).toEqual(
        black.sizes.map((size) => ({ size, available: false })),
      );
      const model = (await admin.listModels()).find(({ id }) => id === initial?.modelId)!;
      expect(await admin.listModels()).toHaveLength(3);
      expect(model.measurements).toEqual([]);

      const measurements = [{ size: 'M', widthCm: 51.5, lengthCm: 70 }] as const;
      expect(
        await admin.updateModel(model.id, { name: 'Fixture tee', measurements: [...measurements] }),
      ).toEqual({
        id: model.id,
        name: 'Fixture tee',
        measurements,
      });
      await database.pool.query(
        `INSERT INTO inventory_positions (product_id, size, physical, reserved)
         VALUES ($1, 'M', NULL, 1), ($1, 'L', 0, 0), ($1, 'XL', 2, 2), ($2, 'M', 2, 1)`,
        [black.id, white.id],
      );
      const [updatedBlack, updatedWhite] = await Promise.all([
        repository.findForStorefrontBySlug(black.slug),
        repository.findForStorefrontBySlug(white.slug),
      ]);
      for (const [variant, original] of [
        [updatedBlack, black],
        [updatedWhite, white],
      ] as const) {
        expect(variant).toMatchObject({
          id: original.id,
          slug: original.slug,
          images: original.images,
          sizes: original.sizes,
          modelId: model.id,
          modelName: 'Fixture tee',
          measurements,
        });
      }
      expect(updatedBlack?.availability).toEqual(
        black.sizes.map((size) => ({ size, available: false })),
      );
      expect(updatedWhite?.availability).toEqual(
        white.sizes.map((size) => ({ size, available: size === 'M' })),
      );

      await expect(admin.create({ ...input, modelId: 'unknown-id' })).rejects.toMatchObject({
        code: 'not_found',
      });
      expect(await admin.create({ ...input, modelId: model.id })).toMatchObject({
        modelId: model.id,
        measurements,
      });
      await expect(
        admin.updateModel('unknown-id', { name: model.name, measurements: [] }),
      ).rejects.toMatchObject({ code: 'not_found' });
      expect(await admin.listModels()).toHaveLength(3);
    } finally {
      await database.close();
    }
  } finally {
    await target.close();
  }
});

it('backfills existing products and preserves the exact stored payload and publication', async () => {
  const target = await testDatabase();
  const fixtures = products.map((product, index) => ({
    id: product.id,
    slug: `${product.slug}-legacy`,
    payload: JSON.stringify(
      {
        ...product,
        slug: `${product.slug}-legacy`,
        custom: { fixture: index === 2 ? 'Legacy text with \0' : true },
      },
      null,
      2,
    ),
    active: index !== 0,
  }));
  try {
    const legacy = new Pool({ connectionString: target.url, max: 1 });
    try {
      const directory = 'src/infrastructure/database/migrations/postgres';
      await legacy.query(
        'CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL)',
      );
      const versions = (await readdir(directory)).filter((file) => /^00[1-6]_/.test(file)).sort();
      for (const version of versions) {
        await legacy.query(await readFile(join(directory, version), 'utf8'));
        await legacy.query('INSERT INTO schema_migrations VALUES ($1, now())', [version]);
      }
      for (const { id, slug, payload, active } of fixtures) {
        await legacy.query(
          'INSERT INTO catalog (id, slug, payload, active) VALUES ($1, $2, $3, $4)',
          [id, slug, payload, active],
        );
      }
    } finally {
      await legacy.end();
    }
    const database = await openDatabase({ url: target.url, poolSize: 4 });
    try {
      const repository = new DatabaseCatalogRepository(database);
      await repository.seed(products);
      const { rows } = await database.pool.query(
        'SELECT id, slug, payload, active FROM catalog ORDER BY id',
      );
      expect(rows).toEqual([...fixtures].sort((a, b) => a.id.localeCompare(b.id)));
      const snapshot = await repository.listForAdmin();
      const [black, white, legacyText] = fixtures;
      const migrated = snapshot.items.find(({ id }) => id === white.id);
      expect(snapshot.models).toHaveLength(3);
      expect(snapshot.items.find(({ id }) => id === black.id)).toMatchObject({
        active: false,
        modelId: migrated?.modelId,
      });
      expect(snapshot.items.find(({ id }) => id === legacyText.id)).toMatchObject({
        modelName: legacyText.slug,
        custom: { fixture: 'Legacy text with \0' },
      });
      expect(await repository.findForStorefrontBySlug(black.slug)).toBeUndefined();
      expect(await repository.findForStorefrontBySlug(white.slug)).toMatchObject({
        id: white.id,
        slug: white.slug,
        modelId: migrated?.modelId,
      });
    } finally {
      await database.close();
    }
  } finally {
    await target.close();
  }
});
