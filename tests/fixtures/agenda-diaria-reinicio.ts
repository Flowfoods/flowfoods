/** Segundo processo do teste C8. Sem credenciais, e-mail ou transporte. */
import { strict as assert } from 'node:assert';
import { abrirAgendaDiariaLocal } from '../../src/lib/erp/agenda-diaria-local';
import { resolverAlcance } from '../../src/lib/erp/permissoes';
import type { DestinoDiario } from '../../src/lib/erp/cardapio-diario';

async function retomar() {
  assert.equal(process.env.NODE_ENV, 'test');
  globalThis.fetch = async () => { throw new Error('Conexão não permitida no ensaio.'); };
  const agenda = abrirAgendaDiariaLocal(process.argv[2]);
  const destino: DestinoDiario = {
    parceiroId: 'teste', pessoaId: 'gerente', papel: 'GERENTE', ativo: true, habilitado: true, lojas: ['loja-a'],
    alcance: resolverAlcance({
      perfilBase: 'GERENTE', perfilProprio: null, redeInteira: false, lojaIds: ['loja-a'],
      permissoesExtras: ['integracao.ver'], permissoesRemovidas: [],
    }),
  };
  const { configuracao, previas } = await agenda.ler(destino);
  assert.deepEqual(configuracao, { ativa: true, horario: '23:00' });
  assert.equal(previas.length, 1);
  const { chave, historico } = previas[0];
  assert.equal((await agenda.caixaDeTeste(destino)).length, 0);
  const tentativa = { recibo: 'sintetico-2', tentativa: 2 };
  if (process.argv[3] === 'aceitar') {
    assert.equal(historico.at(-1)?.estado, 'FALHA');
    await agenda.registrar(destino, chave, { ...tentativa, estado: 'ACEITO', em: '2026-12-30T02:05:00Z' });
    assert.equal((await agenda.caixaDeTeste(destino)).length, 0);
  } else {
    assert.equal(process.argv[3], 'entregar');
    assert.equal(historico.at(-1)?.estado, 'ACEITO');
    const evento = { ...tentativa, estado: 'ENTREGUE' as const, em: '2026-12-30T02:06:00Z' };
    await agenda.registrar(destino, chave, evento);
    await agenda.registrar(destino, chave, evento);
    assert.equal((await agenda.caixaDeTeste(destino)).length, 1);
  }
}

retomar().catch(erro => { console.error(erro); process.exitCode = 1; });
