ALTER TABLE stacks ADD COLUMN parent_id TEXT REFERENCES stacks(id) ON DELETE RESTRICT;
CREATE INDEX studio_parent ON stacks(parent_id);
CREATE INDEX studio_members ON stack_assets(asset_id);
CREATE TABLE studio_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO studio_meta VALUES('revision','0');
CREATE TABLE studio_batches(id TEXT PRIMARY KEY, created INTEGER NOT NULL, source TEXT NOT NULL, changes TEXT NOT NULL, undone INTEGER NOT NULL DEFAULT 0);
-- An exact tag filter and a keyword search should see a write in the same transaction.
CREATE TRIGGER studio_tag_fts AFTER UPDATE OF user_tags ON assets
WHEN new.user_tags IS NOT old.user_tags BEGIN
  UPDATE assets_fts SET user_tags=new.user_tags WHERE id=new.id;
END;
CREATE TABLE studio_seed(path TEXT PRIMARY KEY, collection_id TEXT REFERENCES stacks(id) ON DELETE CASCADE);
CREATE TRIGGER studio_demo_members AFTER INSERT ON assets WHEN EXISTS(SELECT 1 FROM studio_seed WHERE path=new.path)
BEGIN
  INSERT OR IGNORE INTO stack_assets(stack_id,asset_id,position,added_at)
  SELECT collection_id,new.id,new.rowid,0 FROM studio_seed WHERE path=new.path;
  DELETE FROM studio_seed WHERE path=new.path;
  UPDATE studio_meta SET value=value+1 WHERE key='revision';
END;
