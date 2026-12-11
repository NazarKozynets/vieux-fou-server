import type { DatabaseConnection } from '../../../infrastructure/database/database';
import { Sql } from '../../../infrastructure/database/sql';
import type { CatalogReader } from '../application/catalog-reader';
import type { Product } from '../domain/product';

export class DatabaseCatalogRepository implements CatalogReader {
  private readonly sql: Sql;
  constructor(database: DatabaseConnection) {
    this.sql = new Sql(database);
  }

  async seed(products: Product[]) {
    await this.sql.batch(
      products.map((product) => ({
        sql: 'INSERT INTO catalog (id,slug,payload) VALUES (?,?,?) ON CONFLICT DO NOTHING',
        values: [product.id, product.slug, JSON.stringify(product)],
      })),
    );
  }

  async list(): Promise<Product[]> {
    return (await this.sql.rows('SELECT payload FROM catalog WHERE active ORDER BY id')).map(
      (row) => JSON.parse(String(row.payload)) as Product,
    );
  }

  async findById(id: string) {
    return this.one('SELECT payload FROM catalog WHERE id = ? AND active', id);
  }

  async findBySlug(slug: string) {
    return this.one('SELECT payload FROM catalog WHERE slug = ? AND active', slug);
  }

  async listForAdmin(): Promise<(Product & { active: boolean })[]> {
    return (await this.sql.rows('SELECT payload, active FROM catalog ORDER BY id')).map((row) => ({
      ...(JSON.parse(String(row.payload)) as Product),
      active: row.active === true,
    }));
  }

  async createProduct(product: Product, active: boolean): Promise<boolean> {
    const [row] = await this.sql.rows(
      'INSERT INTO catalog (id, slug, payload, active) VALUES (?, ?, ?, ?) ON CONFLICT (slug) DO NOTHING RETURNING id',
      [product.id, product.slug, JSON.stringify(product), String(active)],
    );
    return row !== undefined;
  }

  async updateProduct(
    product: Product,
    active: boolean,
  ): Promise<'updated' | 'missing' | 'slug-conflict'> {
    try {
      const [row] = await this.sql.rows(
        'UPDATE catalog SET slug = ?, payload = ?, active = ? WHERE id = ? RETURNING id',
        [product.slug, JSON.stringify(product), String(active), product.id],
      );
      return row ? 'updated' : 'missing';
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === '23505' &&
        'constraint' in error &&
        error.constraint === 'catalog_slug_key'
      ) {
        return 'slug-conflict';
      }
      throw error;
    }
  }

  private async one(query: string, value: string): Promise<Product | undefined> {
    const [row] = await this.sql.rows(query, [value]);
    return row ? (JSON.parse(String(row.payload)) as Product) : undefined;
  }
}
