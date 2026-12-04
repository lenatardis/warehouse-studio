-- Ukrainian names for suppliers and users, shown when the UI is in Ukrainian.
ALTER TABLE "Supplier" ADD COLUMN "nameUk" TEXT;
ALTER TABLE "User" ADD COLUMN "nameUk" TEXT;
