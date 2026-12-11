import type { Pool, PoolClient } from 'pg';
import type { DatabaseConnection } from '../../../infrastructure/database/database';
import { recordChange } from '../../../infrastructure/database/record-change';
import { BusinessError } from '../../../shared/domain/business-error';
import type {
  AdminCatalogSnapshot,
  AdminProduct,
  AdminProductInput,
  CatalogEditor,
  CatalogModelInput,
} from '../../admin-catalog/application/admin-catalog';
import type { CatalogReader, StorefrontCatalogReader } from '../application/catalog-reader';
import type { CatalogModel, Product, Size, SizeMeasurement } from '../domain/product';

interface ModelRow {
  model_id: string;
  model_name: string;
  measurements: SizeMeasurement[];
}

interface AdminRow extends ModelRow {
  payload: string | null;
  active: boolean | null;
}

interface PublicRow extends ModelRow {
  payload: string;
  stock: Partial<Record<Size, boolean>>;
}

const modelColumns = 'm.id AS model_id, m.name AS model_name, m.measurements';
const productsWithModels = 'FROM catalog c JOIN catalog_models m ON m.id = c.model_id';
const publicCatalog = `SELECT c.payload, ${modelColumns},
  COALESCE((SELECT jsonb_object_agg(s.size, s.available)
            FROM stock_availability s WHERE s.product_id = c.id), '{}'::jsonb) AS stock
  ${productsWithModels}`;

function catalogModel(row: ModelRow): CatalogModel {
  return { id: row.model_id, name: row.model_name, measurements: row.measurements };
}

function productWithModel(payload: string, row: ModelRow): Product {
  const product = JSON.parse(payload) as Product;
  const { id: modelId, name: modelName, measurements } = catalogModel(row);
  return { ...product, modelId, modelName, measurements };
}

function publicProduct(row: PublicRow): Product {
  const product = productWithModel(row.payload, row);
  return {
    ...product,
    availability: (product.sizes ?? []).map((size) => ({
      size,
      available: row.stock[size] === true,
    })),
  };
}

export class DatabaseCatalogRepository
  implements CatalogReader, StorefrontCatalogReader, CatalogEditor
{
  private readonly pool: Pool;

  constructor(database: DatabaseConnection) {
    this.pool = database.pool;
  }

  async seed(products: Product[]): Promise<void> {
    await this.change(async (client) => {
      let inserted = false;
      for (const product of products) {
        const { rowCount } = await client.query(
          'INSERT INTO catalog (id, slug, payload) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
          [product.id, product.slug, JSON.stringify(product)],
        );
        inserted ||= rowCount === 1;
      }
      return inserted ? true : undefined;
    });
  }

  async list(): Promise<Product[]> {
    const { rows } = await this.pool.query<{ payload: string }>(
      'SELECT payload FROM catalog WHERE active ORDER BY id',
    );
    return rows.map(({ payload }) => JSON.parse(payload) as Product);
  }

  async listForStorefront(): Promise<Product[]> {
    const { rows } = await this.pool.query<PublicRow>(
      `${publicCatalog} WHERE c.active ORDER BY c.id`,
    );
    return rows.map(publicProduct);
  }

  findById(id: string): Promise<Product | undefined> {
    return this.findVisible('SELECT payload FROM catalog WHERE id = $1 AND active', id);
  }

  findBySlug(slug: string): Promise<Product | undefined> {
    return this.findVisible('SELECT payload FROM catalog WHERE slug = $1 AND active', slug);
  }

  async findForStorefrontBySlug(slug: string): Promise<Product | undefined> {
    const {
      rows: [row],
    } = await this.pool.query<PublicRow>(`${publicCatalog} WHERE c.slug = $1 AND c.active`, [slug]);
    return row && publicProduct(row);
  }

  async listForAdmin(): Promise<AdminCatalogSnapshot> {
    const { rows } = await this.pool.query<AdminRow>(
      `SELECT c.payload, c.active, ${modelColumns}
       FROM catalog_models m LEFT JOIN catalog c ON c.model_id = m.id ORDER BY c.id, m.id`,
    );
    const items: AdminProduct[] = [];
    const models = new Map<string, CatalogModel>();
    for (const row of rows) {
      models.set(row.model_id, catalogModel(row));
      if (row.payload !== null) {
        items.push({ ...productWithModel(row.payload, row), active: row.active === true });
      }
    }
    return { items, models: [...models.values()] };
  }

  async listModels(): Promise<CatalogModel[]> {
    const { rows } = await this.pool.query<ModelRow>(
      `SELECT ${modelColumns} FROM catalog_models m ORDER BY m.id`,
    );
    return rows.map(catalogModel);
  }

  createProduct({ active, modelId, ...product }: AdminProductInput & { id: string }) {
    return this.change(async (client) => {
      await client.query(
        'INSERT INTO catalog (id, slug, payload, active, model_id) VALUES ($1, $2, $3, $4, $5)',
        [product.id, product.slug, JSON.stringify(product), active, modelId ?? null],
      );
      return this.savedProduct(client, product.id);
    });
  }

  updateProduct({ active, modelId, ...product }: AdminProductInput & { id: string }) {
    return this.change(async (client) => {
      const { rowCount } = await client.query(
        `UPDATE catalog SET slug = $1, payload = $2, active = $3, model_id = COALESCE($4, model_id)
         WHERE id = $5`,
        [product.slug, JSON.stringify(product), active, modelId ?? null, product.id],
      );
      if (rowCount) {
        return this.savedProduct(client, product.id);
      }
    });
  }

  updateModel(id: string, { name, measurements }: CatalogModelInput) {
    return this.change(async (client) => {
      const {
        rows: [row],
      } = await client.query<ModelRow>(
        `UPDATE catalog_models m SET name = $2, measurements = $3 WHERE m.id = $1
         RETURNING ${modelColumns}`,
        [id, name, JSON.stringify(measurements)],
      );
      return row && catalogModel(row);
    });
  }

  private async findVisible(query: string, value: string): Promise<Product | undefined> {
    const {
      rows: [row],
    } = await this.pool.query<{ payload: string }>(query, [value]);
    return row && (JSON.parse(row.payload) as Product);
  }

  private async savedProduct(client: PoolClient, id: string): Promise<AdminProduct> {
    const {
      rows: [row],
    } = await client.query<AdminRow & { payload: string }>(
      `SELECT c.payload, c.active, ${modelColumns} ${productsWithModels} WHERE c.id = $1`,
      [id],
    );
    return { ...productWithModel(row.payload, row), active: row.active === true };
  }

  private async change<T>(write: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await write(client);
      if (result !== undefined) {
        await recordChange(client, { type: 'catalog.changed' });
      }
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      if (error instanceof Error && 'constraint' in error && 'code' in error) {
        if (error.code === '23505' && error.constraint === 'catalog_slug_key') {
          throw new BusinessError('conflict', 'A product with this slug already exists');
        }
        if (error.code === '23503' && error.constraint === 'catalog_model_id_fkey') {
          throw new BusinessError('not_found', 'Catalog model not found');
        }
      }
      throw error;
    } finally {
      client.release();
    }
  }
}
