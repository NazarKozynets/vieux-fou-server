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
        sql: 'INSERT INTO catalog (id,slug,payload) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING',
        values: [product.id, product.slug, JSON.stringify(product)],
      })),
    );
  }

  async list(): Promise<Product[]> {
    return (await this.sql.rows('SELECT payload FROM catalog ORDER BY id')).map(
      (row) => JSON.parse(String(row.payload)) as Product,
    );
  }

  async findById(id: string) {
    return this.one('SELECT payload FROM catalog WHERE id = ?', id);
  }

  async findBySlug(slug: string) {
    return this.one('SELECT payload FROM catalog WHERE slug = ?', slug);
  }

  private async one(query: string, value: string): Promise<Product | undefined> {
    const [row] = await this.sql.rows(query, [value]);
    return row ? (JSON.parse(String(row.payload)) as Product) : undefined;
  }
}
