-- A new column instead of a wider CHECK on legal_basis, which SQLite can only change by rebuilding
-- the table. Read it as COALESCE(basis, legal_basis): rows approved before this keep the old one.
ALTER TABLE projects ADD COLUMN basis TEXT CHECK (basis IN ('original','open_licensed','authorized','community'));
-- Set only when the maintainer removed the project, who may then bring it back. Null when an admin delisted it.
ALTER TABLE projects ADD COLUMN removed_at INTEGER;
