-- averra:compat составной внешний ключ статей опирается на уникальность пары, уже гарантированную первичным ключом id
ALTER TABLE "learn_courses" ADD CONSTRAINT "learn_courses_site_id_unique" UNIQUE("site_id","id");
