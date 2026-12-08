-- 0004_storage.sql
-- Studio logo storage bucket with size limits, safe raster MIME types, and admin-only upload policies.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'studio-assets',
  'studio-assets',
  true,
  2097152, -- 2 MB
  ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS studio_assets_public_read ON storage.objects;
CREATE POLICY studio_assets_public_read
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'studio-assets');

DROP POLICY IF EXISTS studio_assets_admin_insert ON storage.objects;
CREATE POLICY studio_assets_admin_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'studio-assets' AND public.is_active_admin());

DROP POLICY IF EXISTS studio_assets_admin_update ON storage.objects;
CREATE POLICY studio_assets_admin_update
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'studio-assets' AND public.is_active_admin())
  WITH CHECK (bucket_id = 'studio-assets' AND public.is_active_admin());

DROP POLICY IF EXISTS studio_assets_admin_delete ON storage.objects;
CREATE POLICY studio_assets_admin_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'studio-assets' AND public.is_active_admin());
