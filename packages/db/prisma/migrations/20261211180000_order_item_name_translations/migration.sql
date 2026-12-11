-- Order lines keep their name in every menu language ({ fr, ar?, en? }); "nameSnapshot" stays the French name.
ALTER TABLE "OrderItem" ADD COLUMN "nameTranslations" JSONB;
