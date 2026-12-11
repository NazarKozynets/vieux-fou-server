import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { testDatabase } from '../../../../scripts/lib/test-database.mjs';
import { openDatabase } from '../../../infrastructure/database/database';
import { DatabaseCatalogRepository } from '../../catalog/infrastructure/database-catalog.repository';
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
      const [hidden] = await admin.list();
      const other = await admin.create({ ...input, slug: 'catalog-fixture-other', active: true });
      await expect(admin.update(other.id, input)).rejects.toMatchObject({ code: 'conflict' });
      await expect(admin.update('unknown-id', input)).rejects.toMatchObject({ code: 'not_found' });

      const { active, ...seeded } = hidden;
      expect(active).toBe(false);
      await repository.seed([seeded]);
      expect(await repository.findById(hidden.id)).toBeUndefined();
      expect(await repository.findBySlug(input.slug)).toBeUndefined();
      expect((await repository.list()).map((product) => product.id)).toEqual([other.id]);

      const { images, tag, ...required } = input;
      expect(images).toHaveLength(1);
      expect(tag).toBe('Fixture');
      const published = await admin.update(hidden.id, {
        ...required,
        slug: 'catalog-fixture-published',
        active: true,
      });
      const publicProduct = await repository.findBySlug(published.slug);
      expect(publicProduct).toMatchObject({ id: hidden.id, slug: published.slug });
      expect(publicProduct).not.toHaveProperty('active');
      expect(publicProduct).not.toHaveProperty('images');
      expect(publicProduct).not.toHaveProperty('tag');
      expect(await repository.findBySlug(input.slug)).toBeUndefined();
    } finally {
      await database.close();
    }
  } finally {
    await target.close();
  }
});
