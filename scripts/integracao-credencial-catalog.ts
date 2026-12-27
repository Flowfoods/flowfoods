// Diagnóstico local, inclusive antes do cadastro do app. Sem banco, OAuth ou consulta à loja.
import { REFERENCIA_CATALOG } from '@/lib/integracoes/core/campos';
import { temSegredo } from '@/lib/integracoes/core/cofre';

if (process.argv.length !== 2 || process.env.SERVICO_DA_INTEGRACAO !== '1') {
  console.error('Execute sem argumentos no serviço da integração.');
  process.exitCode = 2;
} else {
  const presente = temSegredo(REFERENCIA_CATALOG);
  console.log(presente ? 'Catalog: presente' : 'Catalog: ausente');
  process.exitCode = presente ? 0 : 1;
}
