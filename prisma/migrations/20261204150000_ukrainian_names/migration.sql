-- Ukrainian names for products and warehouses, shown when the UI is in Ukrainian.
ALTER TABLE "Product" ADD COLUMN "nameUk" TEXT;
ALTER TABLE "Warehouse" ADD COLUMN "nameUk" TEXT, ADD COLUMN "cityUk" TEXT;
