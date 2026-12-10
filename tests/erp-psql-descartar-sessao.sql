-- Só para os testes (tests/erp-psql-apoio.ts, argumentosDoPrefixo). Entre uma migration e a seguinte do prefixo, que
-- rodam na mesma chamada do psql, devolve a sessão ao estado de uma conexão nova: configurações, papel, tabelas
-- temporárias, comandos preparados e travas de sessão. Se a migration anterior deixou uma transação aberta, falha aqui
-- ("DISCARD ALL cannot run inside a transaction block"); a conferência em tests/erp-psql-apoio.test.ts aponta qual.
DISCARD ALL;
