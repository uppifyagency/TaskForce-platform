ALTER TABLE pages ADD COLUMN slot TEXT;
CREATE UNIQUE INDEX "pages_spaceId_userId_slot_key" ON pages ("spaceId", "userId", slot);
