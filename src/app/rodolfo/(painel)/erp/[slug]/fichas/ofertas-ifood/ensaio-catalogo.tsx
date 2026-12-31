import { revalidatePath } from 'next/cache';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { consultarCicloCatalogo, solicitarCicloCatalogo } from '@/lib/integracoes/core/ciclo-catalogo-test';
import { Painel } from '@/components/erp/ui/superficies';
import { AtualizarAndamento } from './atualizar-andamento';

async function solicitar(slug: string, ofertaId: string, plano: string, dados: FormData) {
  'use server';
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'fichas.ver');
  exigirPermissao(ctx, 'fichas.editar');
  exigirPermissao(ctx, 'precos.editar');
  exigirPermissao(ctx, 'integracao.ver');
  if (dados.getAll('liberacao').length !== 1 || dados.get('liberacao') !== 'TEST_LIBERADA') return;
  try {
    await solicitarCicloCatalogo(ctx, ofertaId, plano);
  } finally {
    revalidatePath('/rodolfo/erp/' + encodeURIComponent(slug) + '/fichas/ofertas-ifood');
  }
}

const resultados: Record<string, string> = {
  PENDENTE: 'Na fila. Aguarde a conferência da origem.',
  EXECUTANDO: 'Em andamento. Aguarde a leitura de retorno.',
  CONFIRMADO: 'Ciclo dos três itens e do complemento concluído. Estado original conferido.',
  RESTAURADO: 'Estado original restaurado. O ciclo ficou incompleto.',
  INCERTO: 'Retorno sem confirmação. Preserve a reserva e confira o histórico antes de intervir.',
  BLOQUEADO: 'Nenhuma alteração enviada. A conferência inicial impediu o ensaio.',
};
export async function EnsaioDoCatalogo({ ctx, ofertaId, loja, final }: {
  ctx: ContextoDoParceiro; ofertaId: string; loja: string; final: string;
}) {
  const r = await consultarCicloCatalogo(ctx, ofertaId);
  if (!r) return null;
  const u = r.anterior;
  return <Painel titulo="Pausa e reativação · uso único" subtitulo={loja + ' · TEST · final ' + final}>
    {u ? <div className="space-y-2 text-sm" role="status">
      <p>{resultados[u.estado] ?? 'Consulte a reserva da equipe.'}</p>
      {u.motivo === 'estado-inicial' && <p>Os quatro alvos precisam começar no mesmo estado. A situação anterior foi preservada.</p>}
      <p>Solicitado em {u.solicitadoEm.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} (Brasília).</p>
      {Array.isArray(u.passos) && <ol className="list-decimal pl-6">{u.passos.map((p,i) => {
        if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
        if (p.tipo === 'LEITURA') return <li key={i}>{p.indice === 0 ? 'Queijo' : 'Item ' + String(p.indice)} ·
          {p.http ? ' HTTP ' + String(p.http) : ' Sem resposta'} · {p.mudou ? 'mudança conferida' : 'mudança não confirmada'}</li>;
        if (p.tipo === 'INTENCAO') return <li key={i}>{p.status === 'AVAILABLE' ? 'Reativação' : 'Pausa'} ·
          {p.indice === 0 ? ' Queijo' : ' Item ' + String(p.indice)}</li>;
        return null;
      })}</ol>}
      <AtualizarAndamento />
    </div> : r.plano && <form action={solicitar.bind(null,ctx.parceiro.slug,ofertaId,r.plano)} className="space-y-3 text-sm">
      <p>O ensaio verifica os dois itens da categoria de teste, o Produto Teste Especial e o complemento Queijo do primeiro roteiro.
        Se os quatro estiverem ativos, pausa e reativa. Se estiverem pausados, reativa e volta a pausar.
        Estados mistos interrompem o ensaio sem alteração. O Tomate deve permanecer como estava.</p>
      <label className="flex gap-2"><input type="checkbox" name="liberacao" value="TEST_LIBERADA" required />
        Confirmo a liberação exclusiva da loja pela equipe de Integrações e a autorização para este ciclo.</label>
      <button type="submit" className="rounded-lg bg-texto px-4 py-3 font-semibold text-fundo">Executar uma vez na TEST</button>
    </form>}
  </Painel>;
}
