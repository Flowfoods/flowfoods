import type { lerPedidosOutsideTest } from '@/lib/integracoes/core/pedido-outside-test';

export type PainelOutside = NonNullable<Awaited<ReturnType<typeof lerPedidosOutsideTest>>>;
export type CenarioOutside = PainelOutside['cenarios'][number];

export const RESERVA_COTACAO_MS = 15_000;

function anteriorEncerrado(p: PainelOutside, cenario: string) {
  if (cenario === 'A') return true;
  const concluido = p.cenarios.some(c => c.cenario === 'A' && c.situacao === 'RECEBIDO' && c.evento === 'CONCLUDED');
  if (!concluido || cenario === 'B') return concluido;
  return p.cenarios.some(c => c.cenario === 'B' && c.situacao === 'RECEBIDO' && c.evento === 'CANCELLED');
}

export function freteConferido(c: CenarioOutside) {
  return c.http === 200 && c.distanciaMetros !== null && c.distanciaMetros > 0 &&
    c.liquidoCentavos !== null && c.liquidoCentavos >= 0 && c.minSegundos !== null &&
    c.minSegundos >= 0 && c.maxSegundos !== null && c.maxSegundos >= c.minSegundos;
}

// Tanto a página quanto a ação conferem a etapa que o serviço oferece. A reserva atômica é do serviço.
export function acaoVisivel(p: PainelOutside, c: CenarioOutside): 'COTAR' | 'CRIAR' | null {
  if (!['A', 'B', 'C'].includes(c.cenario) || !p.destino.trim() || !c.anterior || !anteriorEncerrado(p, c.cenario) ||
      p.cenarios.some(item => ['COTANDO', 'SOLICITADO', 'ENVIANDO', 'INCERTO'].includes(item.situacao) ||
        (item.situacao === 'RECEBIDO' && !item.evento))) return null;
  if (c.acao === 'COTAR' && c.situacao === 'NOVO') return 'COTAR';
  if (c.acao === 'CRIAR' && c.situacao === 'COTADO' && p.janelaAberta && freteConferido(c) &&
      c.expiraEm && c.expiraEm.getTime() > p.agora.getTime() + RESERVA_COTACAO_MS && !c.pedidoFinal && !c.evento) return 'CRIAR';
  return null;
}
