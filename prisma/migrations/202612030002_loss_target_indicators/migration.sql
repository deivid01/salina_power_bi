BEGIN;
INSERT INTO "Indicator" ("id","name","nameKey","unit","calculation","updatedAt")
VALUES
  ('loss_visible','Quebra visível sobre vendas','quebra visivel sobre vendas','percentage','solidus-visible-loss',CURRENT_TIMESTAMP),
  ('loss_invisible','Quebra invisível sobre vendas','quebra invisivel sobre vendas','percentage','solidus-invisible-loss',CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;
COMMIT;
