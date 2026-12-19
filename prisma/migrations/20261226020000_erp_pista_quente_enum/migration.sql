-- ERP · "Pista quente" na validade por conservação (pedido de Rodolfo, 18/12/2026) — parte 1 de 2: o valor no enum.
--
-- Pista quente é onde o preparo fica quente para servir (banho-maria, estufa); como a pista fria, o prazo costuma ser em horas.
-- Entra como quinta conservação, no MESMO modelo das outras (ficha técnica e insumo: o pré-preparo copia a validade da ficha).
--
-- ADITIVA: só o valor novo. O valor novo de um enum só pode ser USADO depois do commit; por isso as colunas, os CHECKs e o
-- gatilho que citam 'PISTA_QUENTE' ficam na migration seguinte (20261226030000_erp_pista_quente), que roda em outra
-- transação. Nenhuma linha é lida, movida ou reescrita.

ALTER TYPE "Conservacao" ADD VALUE IF NOT EXISTS 'PISTA_QUENTE' AFTER 'PISTA_FRIA';
