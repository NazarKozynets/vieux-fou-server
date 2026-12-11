CREATE TABLE catalog_models (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  measurements JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(measurements) = 'array')
);

ALTER TABLE catalog ADD COLUMN model_id TEXT REFERENCES catalog_models(id);

CREATE FUNCTION catalog_default_model_id(product_id TEXT) RETURNS TEXT
LANGUAGE SQL IMMUTABLE STRICT AS $$
  SELECT CASE WHEN product_id IN ('vf-tee-01', 'vf-tee-02') THEN 'vf-tee'
              ELSE 'product:' || product_id END;
$$;

CREATE FUNCTION catalog_default_model_name(model_id TEXT, payload TEXT, slug TEXT) RETURNS TEXT
LANGUAGE SQL STABLE STRICT AS $$
  SELECT CASE WHEN model_id = 'vf-tee' THEN 'Футболка Le Fou'
              -- Some legacy JSON escapes can be stored as text but have no JSONB representation.
              ELSE COALESCE(NULLIF(btrim(
                (CASE WHEN pg_input_is_valid(payload, 'jsonb') THEN payload ELSE '{}' END)::jsonb ->> 'name'
              ), ''), slug) END;
$$;

INSERT INTO catalog_models (id, name)
SELECT DISTINCT catalog_default_model_id(id),
       catalog_default_model_name(catalog_default_model_id(id), payload, slug)
FROM catalog;

UPDATE catalog SET model_id = catalog_default_model_id(id);
CREATE INDEX catalog_model_id_idx ON catalog (model_id);

-- Legacy inserts and startup seeding can still use the original catalog columns.
-- AFTER INSERT runs only for the winning row when an insert uses ON CONFLICT.
CREATE FUNCTION catalog_attach_default_model() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  default_id TEXT := catalog_default_model_id(NEW.id);
BEGIN
  INSERT INTO catalog_models (id, name)
  VALUES (default_id, catalog_default_model_name(default_id, NEW.payload, NEW.slug))
  ON CONFLICT (id) DO NOTHING;

  UPDATE catalog SET model_id = default_id WHERE id = NEW.id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER catalog_attach_default_model
AFTER INSERT ON catalog FOR EACH ROW WHEN (NEW.model_id IS NULL)
EXECUTE FUNCTION catalog_attach_default_model();
