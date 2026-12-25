-- Same rule as 0032: a content row with no content_type is a chapter. Picks up
-- rows written since then by paths that omitted the column (the bobbin-install
-- seed insert was one). Idempotent: re-running matches no rows.

UPDATE "entities"
SET "content_type" = 'chapter'
WHERE "collection_name" = 'content' AND "content_type" IS NULL;
